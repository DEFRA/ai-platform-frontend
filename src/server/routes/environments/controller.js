import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient } from '../../common/helpers/api-client.js'
import {
  defaultTeamEnvironment,
  environmentFromSlug,
  environmentJourneyUrl,
  environmentPageUrl,
  teamEnvironmentsUrl
} from '../../common/helpers/environment-names.js'
import {
  setEnvironmentsTeam,
  takeAccountNotification
} from '../../common/helpers/session.js'
import {
  statusFragmentResponse,
  statusFragmentUnavailable,
  statusFragmentUrl,
  wantsStatusFragment
} from '../../common/helpers/status-fragment.js'
import { isDeployLocked, lockContext } from '../../common/helpers/team-lock.js'
import { loadTeamForView, isNotFound, teamTabs } from '../teams/team-view.js'
import {
  buildCards,
  buildEnvironmentPage,
  buildRecent,
  deployUrl,
  isDisabled
} from './environment-view.js'
import {
  isUnavailable,
  readTeamEnvironment,
  readTeamEnvironments,
  readTeamOperations,
  readTeamStatusChanges
} from './environments-api.js'
import { environmentNotFound, teamNotFound } from './error-views.js'
import { connectUrl } from './federation-urls.js'
import { environmentHasRoom } from './federation-view.js'
import { buildOperationItem } from './operation-view.js'
import {
  RECENT_CHANGES,
  buildStatusChangeRows,
  mergeRecent
} from './recent-changes.js'

const OVERVIEW_TITLE = 'Environments'
const OVERVIEW_STATUS = 'environments/partials/overview-status'
const ENVIRONMENT_STATUS = 'environments/partials/environment-status'
// The most open changes one read returns (the backend's own limit).
const MOST_OPEN_CHANGES = 50
const NO_LOCK = { teamDisabled: false, disabledEnvironments: [] }

function unavailable (h, { what, backHref }) {
  return h
    .view('error/index', {
      pageTitle: 'Environments are not available just now',
      heading: 'Environments are not available just now',
      message: `We could not read ${what} just now. Try again in a moment.`,
      actionHref: backHref,
      actionText: 'Try again'
    })
    .code(statusCodes.serviceUnavailable)
}

// The backend says why: an environment this instance does not offer, or a team
// that is not the person's, which reads the same as one that does not exist.
function environmentOrTeamNotFound (h, error) {
  return error.code === 'environment-not-available'
    ? environmentNotFound(h)
    : teamNotFound(h)
}

// A read's outcome, however it went, so one that fails does not stop another.
function settled (read) {
  return Promise.allSettled([read]).then(([outcome]) => outcome)
}

function warnOnFailure (request, outcomes, message) {
  for (const outcome of outcomes) {
    if (outcome.status === 'rejected') {
      request.logger.warn({ err: outcome.reason }, message)
    }
  }
}

function modelNamesOf (catalogue) {
  return Object.fromEntries(
    (catalogue.value?.items ?? []).map((model) => [
      model.slug,
      model.displayName
    ])
  )
}

function modelsBySlug (catalogue) {
  return Object.fromEntries(
    (catalogue.value?.items ?? []).map((model) => [model.slug, model])
  )
}

function itemsOf (outcome) {
  return outcome.status === 'fulfilled' ? outcome.value.items : null
}

/**
 * The page or the status of a page for a read that was refused or failed, or
 * undefined when it went through. The refusal is the same whether the team
 * does not exist or the person is not a member (404, nothing about the team).
 * @param {unknown} error
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {{notFound: Function, what: string, backHref: string}} options
 */
function refusal (error, request, h, { notFound, what, backHref }) {
  if (isNotFound(error)) {
    return wantsStatusFragment(request)
      ? h.response().code(statusCodes.notFound)
      : notFound(h)
  }

  if (isUnavailable(error)) {
    request.logger.warn({ err: error }, `Could not read ${what}`)

    return wantsStatusFragment(request)
      ? statusFragmentUnavailable(h)
      : unavailable(h, { what, backHref })
  }

  throw error
}

async function loadOverview (request) {
  const { slug } = request.params
  const environments = await readTeamEnvironments(request, slug)
  const { team } = environments
  const client = apiClient(request)
  const [open, recent, statusChanges, catalogue, loaded] = await Promise.all([
    settled(
      readTeamOperations(request, slug, {
        status: 'open',
        limit: MOST_OPEN_CHANGES
      })
    ),
    settled(
      readTeamOperations(request, slug, {
        status: 'recent',
        limit: RECENT_CHANGES
      })
    ),
    settled(readTeamStatusChanges(request, slug, { limit: RECENT_CHANGES })),
    settled(client.get('/v1/models?includeIneligible=true')),
    settled(loadTeamForView(request, slug))
  ])

  warnOnFailure(
    request,
    [open, recent, statusChanges, catalogue, loaded],
    'Could not read part of the environments overview'
  )

  const modelNames = modelNamesOf(catalogue)
  const openItems = itemsOf(open)
  const changesUnavailable =
    openItems === null ||
    itemsOf(recent) === null ||
    itemsOf(statusChanges) === null
  // A team whose lock could not be read is shown as it was before the lock:
  // the backend refuses a locked change whatever the page offered.
  const lock = loaded.status === 'fulfilled' ? loaded.value.lock : NO_LOCK
  const withLink = (item) => ({
    ...item,
    href: environmentPageUrl(team.slug, item.environment)
  })

  return {
    team,
    ...lockContext(lock),
    ...federateOffer(team, environments.environments, lock),
    deployLocked: isDeployLocked(
      lock,
      defaultTeamEnvironment(),
      environments.environments.find(
        ({ environment }) => environment === defaultTeamEnvironment()
      )
    ),
    cards: buildCards({
      team,
      summaries: environments.environments,
      modelNames,
      lock
    }),
    changes: (openItems ?? []).map((operation) =>
      withLink(buildOperationItem(operation, { modelNames }))
    ),
    recent: mergeRecent(
      buildRecent(itemsOf(recent) ?? [], { modelNames }),
      buildStatusChangeRows(itemsOf(statusChanges) ?? []),
      RECENT_CHANGES
    ),
    changesUnavailable,
    inProgress:
      (openItems?.length ?? 0) > 0 ||
      environments.environments.some(({ inProgress }) => inProgress)
  }
}

// "Connect an application" on the overview: a link while some
// environment with room is not disabled, a greyed button when every one with
// room is, and nothing when none has room.
function federateOffer (team, summaries, lock) {
  const withRoom = summaries.filter(environmentHasRoom)
  const open = withRoom.filter(
    (summary) =>
      !isDisabled(lock, summary.environment, summary) &&
      !summary.credentialsDisabled
  )

  return {
    connectUrl:
      open.length > 0 ? connectUrl(team.slug, open[0].environment) : null,
    connectLocked: withRoom.length > 0 && open.length === 0
  }
}

async function loadEnvironment (request, environment) {
  const { slug } = request.params
  const detail = await readTeamEnvironment(
    request,
    slug,
    environment.environment
  )
  const client = apiClient(request)
  const filters = { environment: environment.environment }
  // The detail has been answered, so the person is a member: the rest is read
  // together. The team is needed to know whether they are an admin.
  const [loaded, open, recent, statusChanges, catalogue] = await Promise.all([
    loadTeamForView(request, slug),
    settled(
      readTeamOperations(request, slug, {
        ...filters,
        status: 'open',
        limit: MOST_OPEN_CHANGES
      })
    ),
    settled(
      readTeamOperations(request, slug, {
        ...filters,
        status: 'recent',
        limit: RECENT_CHANGES
      })
    ),
    settled(
      readTeamStatusChanges(request, slug, {
        ...filters,
        limit: RECENT_CHANGES
      })
    ),
    settled(client.get('/v1/models?includeIneligible=true'))
  ])

  warnOnFailure(
    request,
    [open, recent, statusChanges, catalogue],
    'Could not read part of an environment page'
  )

  const { team, isAdmin, lock } = loaded
  const changesUnavailable =
    itemsOf(open) === null ||
    itemsOf(recent) === null ||
    itemsOf(statusChanges) === null
  const page = buildEnvironmentPage({
    team,
    isAdmin,
    environment,
    detail,
    operations: { open: itemsOf(open) ?? [], recent: itemsOf(recent) ?? [] },
    modelNames: modelNamesOf(catalogue),
    catalogue: modelsBySlug(catalogue),
    lock
  })

  return {
    ...page,
    recent: mergeRecent(
      page.recent,
      buildStatusChangeRows(itemsOf(statusChanges) ?? []),
      RECENT_CHANGES
    ),
    team,
    changesUnavailable
  }
}

/**
 * A team's environments: the list and one environment of it, both under the
 * team's own address. Every read is for that team alone, as its members; the
 * backend answers 404 to anyone else.
 */
const environmentsController = {
  overview: {
    async handler (request, h) {
      const { slug } = request.params
      let view

      try {
        view = await loadOverview(request)
      } catch (error) {
        return refusal(error, request, h, {
          notFound: teamNotFound,
          what: 'this team’s environments',
          backHref: teamEnvironmentsUrl(slug)
        })
      }

      const pageUrl = teamEnvironmentsUrl(view.team.slug)
      const context = { ...view, pageUrl, showEnvironment: true }

      if (wantsStatusFragment(request)) {
        return statusFragmentResponse(request, h, OVERVIEW_STATUS, context)
      }

      setEnvironmentsTeam(request, view.team.slug)

      return h.view('environments/overview', {
        ...context,
        pageTitle: OVERVIEW_TITLE,
        heading: OVERVIEW_TITLE,
        teamMenu: teamTabs(view.team, 'environments'),
        notification: takeAccountNotification(request),
        deployUrl: deployUrl(view.team),
        statusUrl: statusFragmentUrl(request.path)
      })
    }
  },

  environment: {
    async handler (request, h) {
      const { slug } = request.params
      const environment = environmentFromSlug(request.params.environment)

      if (!environment) {
        return environmentNotFound(h)
      }

      let view

      try {
        view = await loadEnvironment(request, environment)
      } catch (error) {
        return refusal(error, request, h, {
          notFound: (toolkit) => environmentOrTeamNotFound(toolkit, error),
          what: 'this environment',
          backHref: environmentPageUrl(slug, environment.environment)
        })
      }

      const pageUrl = environmentPageUrl(
        view.team.slug,
        environment.environment
      )
      const context = { ...view, pageUrl, showEnvironment: false }

      if (wantsStatusFragment(request)) {
        return statusFragmentResponse(request, h, ENVIRONMENT_STATUS, context)
      }

      const { team } = view
      const usageUrl =
        `${environmentJourneyUrl(team.slug, environment.environment)}/usage`

      return h.view('environments/environment', {
        ...context,
        pageTitle: view.heading,
        usageUrl,
        teamMenu: teamTabs(team, 'environments', { within: true }),
        notification: takeAccountNotification(request),
        statusUrl: statusFragmentUrl(request.path)
      })
    }
  }
}

export {
  environmentsController
}
