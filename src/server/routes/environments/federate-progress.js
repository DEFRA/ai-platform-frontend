import Joi from 'joi'

import { statusCodes } from '../../common/constants/status-codes.js'
import {
  environmentName,
  environmentPageUrl,
  teamEnvironmentsUrl
} from '../../common/helpers/environment-names.js'
import { seeOther } from '../../common/helpers/redirects.js'
import {
  getRequestedFederation,
  getSessionUser
} from '../../common/helpers/session.js'
import {
  statusFragmentResponse,
  statusFragmentUnavailable,
  statusFragmentUrl,
  wantsStatusFragment
} from '../../common/helpers/status-fragment.js'
import { buildApplicationStepItems } from '../connect/team-request-view.js'
import { isNotFound } from '../teams/team-view.js'
import { isUnavailable, readTeamOperation } from './environments-api.js'
import { teamNotFound } from './error-views.js'
import { loadConnectContext, unavailablePage } from './federation-context.js'
import { connectDoneUrl, connectProgressUrl } from './federation-urls.js'
import { buildOperationItem } from './operation-view.js'

const STATUS_PARTIAL = 'environments/partials/connect-status'

// The request a connection's page names: the id the session remembers it by.
const doneQuerySchema = Joi.object({ id: Joi.string().guid() }).unknown(false)

// What this person asked for just now for this team, by the id of its page, or
// undefined: the session remembers it for the page that follows, and another
// person's, or another team's, is not theirs to follow.
function requestedFor (request, teamSlug, id) {
  const requested = getRequestedFederation(request, id)

  return requested?.userId === getSessionUser(request)?.id &&
    requested?.teamSlug === teamSlug
    ? requested
    : undefined
}

function environmentView (item, operation) {
  const view = buildOperationItem(operation, { modelNames: {} })

  return {
    environment: item.environment,
    name: environmentName(item.environment),
    // Three steps, as when a model is set up; `ready` reads all five.
    steps: buildApplicationStepItems(operation.steps),
    failure: view.failure,
    open: view.open,
    ready:
      !view.open &&
      !view.failed &&
      view.steps.every(({ state }) => state === 'done')
  }
}

function headingOf ({ name, inProgress }) {
  return inProgress
    ? `Creating a connected application for ${name}`
    : `We could not create a connected application for ${name} everywhere`
}

// Each environment's operation, in the order they were asked for.
function readOperations (request, team, requested) {
  return Promise.all(
    requested.items.map((item) =>
      readTeamOperation(request, team.slug, item.operationId)
    )
  )
}

function refusal (error, request, h, { team, environment, id }) {
  if (isNotFound(error)) {
    return wantsStatusFragment(request)
      ? h.response().code(statusCodes.notFound)
      : teamNotFound(h)
  }

  if (isUnavailable(error)) {
    request.logger.warn({ err: error }, 'Could not read a connection')

    return wantsStatusFragment(request)
      ? statusFragmentUnavailable(h)
      : unavailablePage(h, {
        what: 'read how this is going',
        back: {
          href: connectProgressUrl(team.slug, environment, id),
          text: 'Try again'
        }
      })
  }

  throw error
}

/**
 * What both pages of a connection need: the team and environment of the
 * address, what this person asked for (by the id of its page), and how each
 * environment has got on; or the `page` to show instead.
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {{id: string, where: (team: string, environment: string, id:
 *   string) => string}} options - `id` is the id of the request, from the
 *   address; `where` gives the address of the page in an environment.
 */
async function loadConnection (request, h, { id, where }) {
  // Both pages here only read a connection under way; a question's own
  // answers (federation-journey.js) are never these pages' to drop.
  const context = await loadConnectContext(request, h, { checkDraft: false })

  if (context.page) {
    return context
  }

  const { team, environment } = context
  const requested = requestedFor(request, team.slug, id)

  if (!requested) {
    return {
      page: h
        .redirect(teamEnvironmentsUrl(team.slug))
        .code(statusCodes.seeOther)
    }
  }

  // The address names an environment the request was not for: the page is
  // at the request's own.
  const asked = requested.items.map((item) => item.environment)

  if (!asked.includes(environment)) {
    return { page: seeOther(h, where(team.slug, asked[0], id)) }
  }

  let operations

  try {
    operations = await readOperations(request, team, requested)
  } catch (error) {
    return { page: refusal(error, request, h, { team, environment, id }) }
  }

  const environments = operations.map((operation, index) =>
    environmentView(requested.items[index], operation)
  )

  return {
    ...context,
    id,
    requested,
    environments,
    inProgress: environments.some(({ open }) => open),
    allReady: environments.every(({ ready }) => ready)
  }
}

/**
 * The page that follows a connection: each environment's progress, one step
 * list for each, refreshing itself as the model request pages do; where one
 * failed, why. Once every environment is ready the person goes on to the page
 * that says the application is connected. Only the person who asked sees it:
 * the session remembers what each person asked for.
 */
const federateProgress = {
  get: {
    async handler (request, h) {
      const loaded = await loadConnection(request, h, {
        id: request.params.id,
        where: (slug, code, requestId) =>
          `${connectProgressUrl(slug, code, requestId)}${request.url.search}`
      })

      if (loaded.page) {
        return loaded.page
      }

      const { team, environment, id, environments, inProgress, allReady } =
        loaded
      const pageUrl = connectProgressUrl(team.slug, environment, id)
      const status = { environments, inProgress, pageUrl }

      if (wantsStatusFragment(request)) {
        return statusFragmentResponse(request, h, STATUS_PARTIAL, status)
      }

      if (allReady) {
        return h
          .redirect(connectDoneUrl(team.slug, environment, id))
          .code(statusCodes.seeOther)
      }

      const heading = headingOf({
        name: loaded.requested.name,
        inProgress
      })

      return h.view('environments/federate-progress', {
        ...status,
        pageTitle: heading,
        heading,
        team,
        caption: environmentName(environment),
        statusUrl: statusFragmentUrl(request.path)
      })
    }
  }
}

/**
 * The page that says an application is connected (sheet 15), for the request
 * named in the address. One that has not finished, or did not work, is the
 * progress page's to show.
 */
const federateDone = {
  get: {
    options: { validate: { query: doneQuerySchema } },
    async handler (request, h) {
      const loaded = await loadConnection(request, h, {
        id: request.query.id,
        where: connectDoneUrl
      })

      if (loaded.page) {
        return loaded.page
      }

      const { team, environment, id, environments, allReady } = loaded

      if (!allReady) {
        return h
          .redirect(connectProgressUrl(team.slug, environment, id))
          .code(statusCodes.seeOther)
      }

      const pageUrl = environmentPageUrl(team.slug, environment)
      const names = environments.map(({ name }) => name).join(' and ')

      return h.view('environments/federate-done', {
        pageTitle: `${loaded.requested.name} is connected`,
        heading: `${loaded.requested.name} is connected`,
        team,
        panelText: `to ${names}`,
        environmentNames: names,
        exampleUrl: `${pageUrl}#how-to-get-a-token`,
        environmentUrl: pageUrl,
        environmentLabel: environmentName(environment)
      })
    }
  }
}

export {
  federateProgress,
  federateDone
}
