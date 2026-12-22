import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient } from '../../common/helpers/api-client.js'
import {
  environmentFromSlug,
  environmentPageUrl,
  teamEnvironmentsUrl
} from '../../common/helpers/environment-names.js'
import {
  setEnvironmentsTeam,
  takeAccountNotification
} from '../../common/helpers/session.js'
import { lockContext } from '../../common/helpers/team-lock.js'
import {
  isNotFound,
  loadTeamForView,
  teamNotFoundView,
  teamTabs
} from '../teams/team-view.js'
import { buildEnvironmentPage } from './environment-view.js'
import {
  isUnavailable,
  readTeamEnvironment,
  readTeamEnvironments,
  readTeamOperations
} from './environments-api.js'
import { buildEnvironmentsTable } from './environments-table.js'
import { environmentNotFound } from './error-views.js'

const OVERVIEW_TITLE = 'Environments'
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
 * The page for a read that was refused or failed, or undefined when it went
 * through. The refusal is the same whether the team does not exist or the
 * person is not a member (404, nothing about the team): Page not found.
 * @param {unknown} error
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {{what: string, backHref: string}} options
 */
function refusal (error, request, h, { what, backHref }) {
  if (isNotFound(error)) {
    return teamNotFoundView(h)
  }

  if (isUnavailable(error)) {
    request.logger.warn({ err: error }, `Could not read ${what}`)

    return unavailable(h, { what, backHref })
  }

  throw error
}

async function loadOverview (request) {
  const { slug } = request.params
  const environments = await readTeamEnvironments(request, slug)
  const { team } = environments
  const [catalogue, loaded] = await Promise.all([
    settled(apiClient(request).get('/v1/models?includeIneligible=true')),
    settled(loadTeamForView(request, slug))
  ])

  warnOnFailure(
    request,
    [catalogue, loaded],
    'Could not read part of the environments list'
  )

  // A team whose lock could not be read is shown as it was before the lock:
  // the backend refuses a locked change whatever the page offered.
  const lock = loaded.status === 'fulfilled' ? loaded.value.lock : NO_LOCK

  return {
    team,
    ...lockContext(lock),
    ...buildEnvironmentsTable({
      team,
      summaries: environments.environments,
      modelNames: modelNamesOf(catalogue)
    })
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
  // The detail has been answered, so the person is a member: the rest is read
  // together. The team is needed to know whether they are an admin.
  const [loaded, open, catalogue] = await Promise.all([
    loadTeamForView(request, slug),
    settled(
      readTeamOperations(request, slug, {
        environment: environment.environment,
        status: 'open',
        limit: MOST_OPEN_CHANGES
      })
    ),
    settled(client.get('/v1/models?includeIneligible=true'))
  ])

  warnOnFailure(
    request,
    [open, catalogue],
    'Could not read part of an environment page'
  )

  const { team, isAdmin, lock } = loaded
  const page = buildEnvironmentPage({
    team,
    isAdmin,
    environment,
    detail,
    operations: { open: itemsOf(open) ?? [] },
    modelNames: modelNamesOf(catalogue),
    catalogue: modelsBySlug(catalogue),
    lock
  })

  return {
    ...page,
    team,
    changesUnavailable: itemsOf(open) === null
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
          what: 'this team’s environments',
          backHref: teamEnvironmentsUrl(slug)
        })
      }

      setEnvironmentsTeam(request, view.team.slug)

      return h.view('environments/overview', {
        ...view,
        pageTitle: OVERVIEW_TITLE,
        heading: OVERVIEW_TITLE,
        teamMenu: teamTabs(view.team, 'environments'),
        notification: takeAccountNotification(request)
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
          what: 'this environment',
          backHref: environmentPageUrl(slug, environment.environment)
        })
      }

      return h.view('environments/environment', {
        ...view,
        pageUrl: environmentPageUrl(view.team.slug, environment.environment),
        pageTitle: view.heading,
        teamMenu: teamTabs(view.team, 'environments', { within: true }),
        notification: takeAccountNotification(request)
      })
    }
  }
}

export {
  environmentsController
}
