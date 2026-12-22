import Joi from 'joi'

import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient } from '../../common/helpers/api-client.js'
import {
  DEPLOYMENT_REMOVED_STATUS,
  DEPLOYMENT_REMOVING_STATUS
} from '../../common/helpers/deployment-status.js'
import {
  environmentFromSlug,
  environmentName,
  environmentPageUrl,
  environmentSlug
} from '../../common/helpers/environment-names.js'
import { seeOther } from '../../common/helpers/redirects.js'
import {
  getRequestedDeployments,
  getSessionUser,
  setRequestedDeployments,
  takeAccountNotification
} from '../../common/helpers/session.js'
import {
  statusFragmentResponse,
  statusFragmentUrl,
  wantsStatusFragment
} from '../../common/helpers/status-fragment.js'
import { environmentNotFound } from '../environments/error-views.js'
import { connectUrl } from '../environments/federation-urls.js'
import { KEYS_URL } from '../keys/key-urls.js'
import {
  TEAM_AVAILABILITY,
  teamAvailability
} from '../models/model-availability.js'
import { isNotYours, loadTeamForView } from '../teams/team-view.js'
import { addModelProgressUrl, addModelUrl } from './add-model-urls.js'
import { joinNames } from './team-model-choices.js'
import {
  FAILURE_STATUSES,
  QUEUED_STATUS,
  buildPipelineLinks,
  buildStepItems,
  supportReference
} from './team-request-view.js'

const ACTIVE_STATUS = 'active'
const STATUS_PARTIAL = 'connect/team/partials/status'

// The request a page tells the end of, named in its address: the ready and
// failed pages come from the page that follows the request. Anything else in
// the address is left alone.
const endQuerySchema = Joi.object({
  deployment: Joi.string()
    .pattern(/^[A-Za-z0-9_-]+$/)
    .optional()
}).unknown(true)

function redirectToStart (h) {
  return h.redirect('/start').takeover()
}

function notFoundView (h) {
  return h
    .view('error/index', {
      pageTitle: 'Request not found',
      heading: 'Request not found',
      message:
        'This request does not exist, or you are not a member of this team.',
      actionHref: KEYS_URL,
      actionText: 'Go to your keys'
    })
    .code(statusCodes.notFound)
}

// The page follows every deployment its request made, which the session
// remembers; without that it follows just the one in its address.
function requestedIds (request, team, id) {
  const requested = getRequestedDeployments(request)

  return requested?.teamSlug === team && requested.ids.includes(id)
    ? requested.ids
    : [id]
}

// The request the session remembers for the team, for the ready and failed
// pages opened without naming one.
function rememberedId (request, team) {
  const requested = getRequestedDeployments(request)

  return requested?.teamSlug === team ? requested.ids[0] : undefined
}

// What the request's own follow-up said (the CDP services asked for with it),
// shown once, and only on the page of the request it belongs to.
function takeFollowUp (request, team, id) {
  const requested = getRequestedDeployments(request)

  if (
    !requested?.followUp ||
    requested.teamSlug !== team ||
    !requested.ids.includes(id)
  ) {
    return undefined
  }

  const { followUp, ...rest } = requested

  setRequestedDeployments(request, rest)

  return followUp
}

// The team and its deployments, or null when the team is not the person's to
// see (a team they do not belong to is the same answer as one that does not
// exist).
async function loadTeamAndDeployments (request, team) {
  try {
    const result = await loadTeamForView(request, team)
    const { items } = await apiClient(request).get(
      `/v1/teams/${encodeURIComponent(team)}/deployments`
    )

    return { ...result, deployments: items }
  } catch (error) {
    if (isNotYours(error)) {
      return null
    }

    throw error
  }
}

// The catalogue by slug: names for the headings, and what a failed model was
// offered as.
async function loadCatalogue (request) {
  const { items } = await apiClient(request).get(
    '/v1/models?includeIneligible=true'
  )

  return Object.fromEntries(items.map((model) => [model.slug, model]))
}

function modelName (catalogue, deployment) {
  return catalogue[deployment.modelSlug]?.displayName ?? deployment.modelSlug
}

/**
 * What every page of a request needs: the team of the address, the models it
 * asked for that are still there, and how far they have got; or the `page` to
 * show instead (the team or environment is not the person's to see, the
 * request is not found, or the address names another environment than the
 * request's own, which goes to the right one). `where` gives the address of
 * the page in an environment.
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {{id?: string, where: (team: string, environment: string) =>
 *   string}} options
 */
async function loadRequest (request, h, { id, where }) {
  if (!getSessionUser(request)) {
    return { page: redirectToStart(h) }
  }

  if (!environmentFromSlug(request.params.environment)) {
    return { page: environmentNotFound(h) }
  }

  const loaded = await loadTeamAndDeployments(request, request.params.slug)

  if (!loaded) {
    return { page: notFoundView(h) }
  }

  const { team, deployments } = loaded
  const wanted = id ?? rememberedId(request, team.slug)

  if (!wanted) {
    return {
      page: seeOther(
        h,
        environmentPageUrl(team.slug, request.params.environment)
      )
    }
  }

  // The session remembers the team by its slug, which the address may not use
  // (progress links elsewhere carry the team's id).
  const asked = requestedIds(request, team.slug, wanted)
    .map((deploymentId) => deployments.find(({ _id }) => _id === deploymentId))
    .filter(Boolean)
  const requested = asked.find(({ _id }) => _id === wanted)

  if (!requested) {
    return { page: notFoundView(h) }
  }

  if (environmentSlug(requested.environment) !== request.params.environment) {
    // Only an explicit deployment id (the address itself, or a legacy
    // progress link) is corrected to its own environment. An address naming
    // none only remembers the team's last request, never its environment, so
    // that is not an answer for this one: it stays here, as if nothing was
    // remembered, rather than following a different environment's request.
    return {
      page: id
        ? seeOther(h, where(team.slug, requested.environment, wanted))
        : seeOther(
          h,
          environmentPageUrl(team.slug, request.params.environment)
        )
    }
  }

  // A model being removed, or already gone, is the environment page's to show.
  const live = asked.filter(
    ({ status }) =>
      status !== DEPLOYMENT_REMOVING_STATUS &&
      status !== DEPLOYMENT_REMOVED_STATUS
  )

  if (live.length === 0) {
    return {
      page: seeOther(h, environmentPageUrl(team.slug, requested.environment))
    }
  }

  const failed = live.filter(({ status }) => FAILURE_STATUSES.includes(status))
  const ready = live.filter(({ status }) => status === ACTIVE_STATUS)

  return {
    team,
    id: wanted,
    environment: requested.environment,
    deployments,
    live,
    failed,
    ready,
    finished: failed.length + ready.length === live.length
  }
}

// What the status part shows, for the page and for `?fragment=status`: each
// model's steps and the way to check again. Once the request has finished,
// the same link takes the person to the page that says how it went.
function statusView (request, { live, catalogue, finished }) {
  const multiple = live.length > 1

  return {
    inProgress: !finished,
    finished,
    pageUrl: request.path,
    requests: live.map((deployment) => ({
      title: multiple ? modelName(catalogue, deployment) : null,
      // A request waiting for another change has not started: the page says
      // so in its heading and line, and shows no step as in progress.
      steps:
        deployment.status === QUEUED_STATUS
          ? []
          : buildStepItems(deployment.progressSteps)
    }))
  }
}

// "Setting up your models" for more than one, or "Setting up GPT-4o" for one,
// unless the request is still queued behind another change.
function waitHeading (team, queued, names) {
  if (queued) {
    return `Waiting for another change to ${team.name} to finish`
  }

  return names.length > 1 ? 'Setting up your models' : `Setting up ${names[0]}`
}

function waitView (request, h, { team, live, catalogue, followUp }) {
  const queued = live.every(({ status }) => status === QUEUED_STATUS)
  const names = live.map((deployment) => modelName(catalogue, deployment))
  const heading = waitHeading(team, queued, names)

  return h.view('connect/team/request', {
    pageTitle: heading,
    heading,
    team,
    caption: environmentName(live[0].environment),
    notification: followUp ?? takeAccountNotification(request),
    lead: queued
      ? 'Your request starts when the one before it finishes. You can ' +
        'leave this page and come back.'
      : 'This usually takes about 2 minutes. You can leave this page and ' +
        'come back.',
    statusUrl: statusFragmentUrl(request.path),
    ...statusView(request, { live, catalogue, finished: false })
  })
}

function readyView (request, h, { team, ready, catalogue, followUp }) {
  const names = ready.map((deployment) => modelName(catalogue, deployment))
  const { environment } = ready[0]
  const heading = `${joinNames(names)} ${names.length > 1 ? 'are' : 'is'} ready`

  return h.view('connect/team/ready', {
    pageTitle: heading,
    heading,
    team,
    notification: followUp ?? takeAccountNotification(request),
    panelText: `in ${environmentName(environment)}`,
    connectUrl: connectUrl(team.slug, environment),
    environmentUrl: environmentPageUrl(team.slug, environment),
    environmentLabel: environmentName(environment)
  })
}

// Why a model could not be set up, in plain words. The one reason people can
// act on is a model that should not have been offered; anything else is the
// platform team's to look at, in the technical details.
function failureSentence (model, deployment, team) {
  const name = model?.displayName ?? deployment.modelSlug

  if (deployment.verificationFailure) {
    return (
      `${name} was created for ${team.name}, but we could not confirm ` +
      'it is working.'
    )
  }

  if (model && teamAvailability(model) !== TEAM_AVAILABILITY.inRegions) {
    return (
      `${name} is not available to teams in the UK or EU yet, so it ` +
      'could not be set up. It should not have been offered to you.'
    )
  }

  return `${name} could not be set up for ${team.name}.`
}

// The models the team has that this failure did not touch: those of the
// request that are ready, and any it had already.
function unaffectedNames (allDeployments, failed, catalogue) {
  const failedSlugs = new Set(failed.map(({ modelSlug }) => modelSlug))
  const environments = new Set(failed.map(({ environment }) => environment))
  const slugs = [
    ...new Set(
      allDeployments
        .filter(
          ({ status, modelSlug, environment }) =>
            status === ACTIVE_STATUS &&
            environments.has(environment) &&
            !failedSlugs.has(modelSlug)
        )
        .map(({ modelSlug }) => modelSlug)
    )
  ]

  return slugs.map((slug) => catalogue[slug]?.displayName ?? slug)
}

function failedView (
  request,
  h,
  { team, failed, allDeployments, catalogue, followUp }
) {
  const names = failed.map((deployment) => modelName(catalogue, deployment))
  const others = unaffectedNames(allDeployments, failed, catalogue)
  const heading = `${joinNames(names)} could not be set up`
  const reasons = failed.map((deployment) =>
    failureSentence(catalogue[deployment.modelSlug], deployment, team)
  )
  const verb = others.length > 1 ? 'are' : 'is'
  const notAffected = others.length
    ? ` ${joinNames(others)} ${verb} not affected.`
    : ''
  const references = failed.map(({ operationId }) =>
    supportReference(operationId)
  )

  failed.forEach((deployment, index) => {
    request.logger.warn(
      {
        supportReference: references[index],
        operationId: deployment.operationId,
        deploymentId: deployment._id,
        teamId: team._id,
        environment: deployment.environment,
        modelSlug: deployment.modelSlug,
        status: deployment.status
      },
      `Showed the failed setup page, support reference ${references[index]}`
    )
  })

  return h.view('connect/team/failed', {
    pageTitle: heading,
    heading,
    team,
    caption: environmentName(failed[0].environment),
    notification: followUp,
    reason: `${reasons.join(' ')}${notAffected}`,
    references: references.filter(Boolean).join(', '),
    technical: failed.map((deployment, index) => ({
      title: failed.length > 1 ? names[index] : null,
      reference: references[index],
      failureReason: deployment.failureReason ?? null,
      links: buildPipelineLinks(deployment.links)
    }))
  })
}

// The page of a request that has not got as far as the one asked for goes to
// the one it has: the wait, the failure or the result.
function whereItIs (loaded) {
  const { team, environment, id, finished, failed } = loaded

  if (!finished) {
    return addModelProgressUrl(team.slug, environment, id)
  }

  const step = failed.length > 0 ? 'failed' : 'ready'

  return addModelUrl(team.slug, environment, step, { deployment: id })
}

/**
 * The pages that follow a team request to its end: the wait while the models
 * are set up (and, once it has finished, the way on), then the ready page, or
 * why a model could not be set up. The backend gives the team its client
 * secret when a model turns active; nobody is shown one from here (D15).
 */
const teamRequestController = {
  progress: {
    get: {
      async handler (request, h) {
        const loaded = await loadRequest(request, h, {
          id: request.params.id,
          where: (teamSlug, environment, id) =>
            `${addModelProgressUrl(teamSlug, environment, id)}` +
            request.url.search
        })

        if (loaded.page) {
          return loaded.page
        }

        const { team, live, finished } = loaded

        // Finished, the person goes on to how it went. Asking for the status
        // alone says it is finished, and the script stops.
        if (finished && !wantsStatusFragment(request)) {
          return seeOther(h, whereItIs(loaded))
        }

        const catalogue = await loadCatalogue(request)

        if (wantsStatusFragment(request)) {
          return statusFragmentResponse(
            request,
            h,
            STATUS_PARTIAL,
            statusView(request, { live, catalogue, finished })
          )
        }

        // Anything still on its way (and any state this page does not know)
        // keeps the page waiting, and checking again.
        return waitView(request, h, {
          team,
          live,
          catalogue,
          followUp: takeFollowUp(request, team.slug, loaded.id)
        })
      }
    }
  },

  ready: {
    get: {
      options: { validate: { query: endQuerySchema } },
      async handler (request, h) {
        const loaded = await loadRequest(request, h, {
          id: request.query.deployment,
          where: (team, environment, id) =>
            addModelUrl(team, environment, 'ready', { deployment: id })
        })

        if (loaded.page) {
          return loaded.page
        }

        // Still on its way, or failed: that page tells it.
        if (!loaded.finished || loaded.failed.length > 0) {
          return seeOther(h, whereItIs(loaded))
        }

        return readyView(request, h, {
          team: loaded.team,
          ready: loaded.ready,
          catalogue: await loadCatalogue(request),
          followUp: takeFollowUp(request, loaded.team.slug, loaded.id)
        })
      }
    }
  },

  failed: {
    get: {
      options: { validate: { query: endQuerySchema } },
      async handler (request, h) {
        const loaded = await loadRequest(request, h, {
          id: request.query.deployment,
          where: (team, environment, id) =>
            addModelUrl(team, environment, 'failed', { deployment: id })
        })

        if (loaded.page) {
          return loaded.page
        }

        if (!loaded.finished || loaded.failed.length === 0) {
          return seeOther(h, whereItIs(loaded))
        }

        return failedView(request, h, {
          team: loaded.team,
          failed: loaded.failed,
          allDeployments: loaded.deployments,
          catalogue: await loadCatalogue(request),
          followUp: takeFollowUp(request, loaded.team.slug, loaded.id)
        })
      }
    }
  }
}

export {
  teamRequestController
}
