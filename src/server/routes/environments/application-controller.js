import { statusCodes } from '../../common/constants/status-codes.js'
import {
  environmentFromSlug,
  environmentPageUrl
} from '../../common/helpers/environment-names.js'
import { seeOther } from '../../common/helpers/redirects.js'
import { setAccountNotification } from '../../common/helpers/session.js'
import {
  credentialsDisabledPage,
  lockedPage,
  withDisabledEnvironment
} from '../../common/helpers/team-lock.js'
import { isNotFound } from '../teams/team-view.js'
import {
  deleteTeamFederation,
  isUnavailable,
  readTeamEnvironment
} from './environments-api.js'
import { environmentNotFound, errorPage, teamNotFound } from './error-views.js'
import { HOSTS } from './federation-answers.js'
import { loadTeamContext, unavailablePage } from './federation-context.js'
import { KIND, STEP, startPending } from './federation-journey.js'
import { connectUrl } from './federation-urls.js'

const READY = 'ready'
const FAILED = 'failed'
const ENVIRONMENT_NOT_AVAILABLE = 'environment-not-available'

function backTo (team, environment) {
  return {
    href: environmentPageUrl(team.slug, environment.environment),
    text: `Back to ${environment.name}`
  }
}

function applicationNotFound (h, { team, environment }) {
  return errorPage(h, {
    status: statusCodes.notFound,
    heading: 'Application not found',
    message:
      `This application is not in ${environment.name}, or it ` +
      'has been removed.',
    back: backTo(team, environment)
  })
}

function adminRequired (h, { team, environment }) {
  return errorPage(h, {
    status: statusCodes.forbidden,
    heading: 'You cannot change this application',
    message:
      'Only a team admin can change or remove an application in ' +
      `${environment.name}.`,
    back: backTo(team, environment)
  })
}

function notNow (h, { team, environment, application }) {
  return errorPage(h, {
    status: statusCodes.conflict,
    heading: `${application.name} cannot be changed just now`,
    message:
      'An application can be changed once it is ready to use, and ' +
      'removed once it is ready or has failed. Wait for it to ' +
      'finish, then try again.',
    back: backTo(team, environment)
  })
}

// The page to show instead of the application, when the backend refused or
// failed reading the environment.
function readFailed (request, h, error, { team, slug, environment }) {
  if (isNotFound(error)) {
    return error.code === ENVIRONMENT_NOT_AVAILABLE
      ? environmentNotFound(h)
      : teamNotFound(h)
  }

  if (isUnavailable(error)) {
    request.logger.warn({ err: error }, 'Could not read an environment')

    return unavailablePage(h, {
      what: 'read this environment',
      back: {
        href: environmentPageUrl(team.slug, environment.environment),
        text: 'Try again'
      }
    })
  }

  throw error
}

/**
 * What an action on an application needs: the team, the environment and the
 * application in it, or the `page` to show instead. Only an admin changes or
 * removes an application, because that can cut off a running service; the
 * backend refuses a member too.
 */
async function load (request, h, { change = false } = {}) {
  const { slug, id } = request.params
  const environment = environmentFromSlug(request.params.environment)

  if (!environment) {
    return { page: environmentNotFound(h) }
  }

  const context = await loadTeamContext(request, h)

  if (context.page) {
    return context
  }

  const { team, isAdmin, lock } = context

  if (!isAdmin) {
    return { page: adminRequired(h, { team, environment }) }
  }

  let detail

  try {
    detail = await readTeamEnvironment(
      request,
      team.slug,
      environment.environment
    )
  } catch (error) {
    return {
      page: readFailed(request, h, error, { team, slug, environment })
    }
  }

  // Changing or removing an application is locked in a disabled environment.
  const locked = lockedPage(
    h,
    detail.disabled
      ? withDisabledEnvironment(lock, environment.environment)
      : lock,
    { environment: environment.environment, back: backTo(team, environment) }
  )

  if (locked) {
    return { page: locked }
  }

  // Changing an application stops with the team's credentials; removing it
  // does not.
  if (change && detail.credentialsDisabled) {
    return {
      page: credentialsDisabledPage(h, backTo(team, environment))
    }
  }

  const application = detail.applications?.items?.find((item) => item.id === id)

  return application
    ? { team, environment, application }
    : { page: applicationNotFound(h, { team, environment }) }
}

function startChange (request, { team, environment, application }) {
  const known = {
    kind: KIND.change,
    host: application.host,
    name: application.name,
    environments: [environment.environment],
    target: {
      environment: environment.environment,
      federationId: application.id,
      name: application.name
    }
  }

  return startPending(
    request,
    team.slug,
    application.host === HOSTS.cdp
      ? { ...known, service: application.service }
      : { ...known, principalId: application.principalId }
  )
}

function removeView (h, { team, environment, application, errorMessage }) {
  const heading = `Remove ${application.name} from ${environment.name}?`

  return h.view('pages/confirm-action', {
    pageTitle: `${errorMessage ? 'Error: ' : ''}${heading}`,
    team,
    confirmAction: {
      caption: team.name,
      heading,
      warningText:
        `${application.name} will stop getting new tokens in ` +
        `${environment.name}. Tokens it already has work until they ` +
        'expire, up to 2 hours after they were issued.',
      line:
        'Removing takes a few minutes. Your other environments are not ' +
        'changed, and your team’s client ID stays the same.',
      buttonText: 'Remove application',
      cancelHref: backTo(team, environment).href,
      errorSummary: errorMessage ? [{ text: errorMessage }] : null
    }
  })
}

function removeNotification ({ environment, application }) {
  return {
    type: 'success',
    heading:
      `${application.name} is being removed from ` +
      `${environment.name}`,
    message:
      'This usually takes a few minutes. You can follow it under ' +
      'Changes in progress.'
  }
}

// A removal the backend would not make, in words, or an error page for one the
// person cannot act on.
function removeFailed (request, h, error, context) {
  if (isNotFound(error)) {
    return applicationNotFound(h, context)
  }

  if (isUnavailable(error)) {
    request.logger.warn({ err: error }, 'Could not remove an application')

    return removeView(h, {
      ...context,
      errorMessage:
        'We could not remove this application just now. Try again in a moment.'
    }).code(statusCodes.serviceUnavailable)
  }

  if (error.code === 'federation-in-progress') {
    return notNow(h, context)
  }

  if (error.code === 'admin-required') {
    return adminRequired(h, context)
  }

  throw error
}

function canRemove ({ status }) {
  return status === READY || status === FAILED
}

/**
 * An admin's actions on one environment's application: Change, which asks the
 * The connect questions again from where the application is now, and Remove,
 * after a warning.
 */
const applicationController = {
  change: {
    async handler (request, h) {
      const result = await load(request, h, { change: true })

      if (result.page) {
        return result.page
      }

      if (result.application.status !== READY) {
        return notNow(h, result)
      }

      const pending = startChange(request, result)

      return seeOther(
        h,
        connectUrl(
          result.team.slug,
          result.environment.environment,
          pending.host === HOSTS.cdp ? STEP.service : STEP.principalId
        )
      )
    }
  },
  remove: {
    get: {
      async handler (request, h) {
        const result = await load(request, h)

        if (result.page) {
          return result.page
        }

        return canRemove(result.application)
          ? removeView(h, result)
          : notNow(h, result)
      }
    },
    post: {
      async handler (request, h) {
        const result = await load(request, h)

        if (result.page) {
          return result.page
        }

        if (!canRemove(result.application)) {
          return notNow(h, result)
        }

        const { team, environment, application } = result

        try {
          await deleteTeamFederation(request, team.slug, {
            environment: environment.environment,
            federationId: application.id
          })
        } catch (error) {
          return removeFailed(request, h, error, result)
        }

        setAccountNotification(request, removeNotification(result))

        return seeOther(h, backTo(team, environment).href)
      }
    }
  }
}

export {
  applicationController
}
