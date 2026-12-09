import { statusCodes } from '../../common/constants/status-codes.js'
import { ApiError } from '../../common/helpers/api-client.js'
import {
  setAccountNotification,
  takeAccountNotification
} from '../../common/helpers/session.js'
import {
  statusFragmentResponse,
  statusFragmentUrl,
  wantsStatusFragment
} from '../../common/helpers/status-fragment.js'
import {
  buildOperationPage,
  needsEnvironment
} from './platform-operation-view.js'
import {
  fragmentRefusal,
  isBackendFailure,
  isPlatformNotFound,
  platformNotFoundView,
  platformOperationUrl,
  platformRefusalView,
  readOperation,
  readPlatform,
  retryOperation
} from './platform-page.js'

const STATUS_PARTIAL = 'admin/platform-operation-status'
const NOT_FOUND = 'operation-not-found'

const RETRY_REQUESTED = 'Try again requested. The steps show where it is.'
const RETRY_NOT_STARTED =
  'We could not ask for another try just now. Check where the ' +
  'deployment is now, then try again.'
const RETRY_NOT_ALLOWED =
  'This deployment cannot be tried again in its current state. Check ' +
  'where it is now, or choose another release.'

// The environment as the platform holds it (the environment before it, and
// what it runs now), for the words of an out of order deployment and of a
// refused check or failed apply. Asked for only where the words need it; where
// it cannot be read the page says what it can without naming them.
async function environmentOf (request, operation) {
  if (!needsEnvironment(operation)) {
    return null
  }

  try {
    const { environments } = await readPlatform(request)

    return (
      environments.find(({ name }) => name === operation.environment) ?? null
    )
  } catch (error) {
    if (error instanceof ApiError) {
      request.logger.warn({ err: error }, 'Could not read the platform')

      return null
    }

    throw error
  }
}

// The page for the deployment, or null when the address is of something that
// is not a platform deployment (the backend answers for any operation by its
// id, a team's change included). The status on its own (`full` false) is
// asked for every few seconds while it deploys and shows nothing that needs
// the environment, so it asks the backend for the operation alone.
async function load (request, { full }) {
  const { operation } = await readOperation(request, request.params.operationId)

  if (!operation.platform) {
    return null
  }

  const environment = full ? await environmentOf(request, operation) : null

  return buildOperationPage(operation, {
    promotesFrom: environment?.promotesFrom ?? null,
    runsNow: environment?.runs?.release ?? null
  })
}

// The status is the deployment's own, whichever of its addresses the page is
// answering (a refused retry renders it at /retry, which has no status).
function viewOf (h, page, request, extra = {}) {
  const pageUrl = platformOperationUrl(request.params.operationId)

  return h.view('admin/platform-operation', {
    ...page,
    statusUrl: statusFragmentUrl(pageUrl),
    pageUrl,
    ...extra
  })
}

const get = {
  async handler (request, h) {
    const fragment = wantsStatusFragment(request)
    let page

    try {
      page = await load(request, { full: !fragment })
    } catch (error) {
      return fragment
        ? fragmentRefusal(h, error)
        : platformRefusalView(request, h, error)
    }

    if (!page) {
      return fragment
        ? h.response().code(statusCodes.notFound)
        : platformNotFoundView(h, NOT_FOUND)
    }

    if (fragment) {
      return statusFragmentResponse(request, h, STATUS_PARTIAL, {
        ...page,
        pageUrl: platformOperationUrl(request.params.operationId),
        seeResult: true
      })
    }

    return viewOf(h, page, request, {
      notification: takeAccountNotification(request)
    })
  }
}

// What a refused or failed Try again says. The backend decided and gave a
// code; the words are the page's.
function retryProblem (error, page) {
  if (isBackendFailure(error)) {
    return RETRY_NOT_STARTED
  }

  return error.code === 'platform-deploy-in-progress'
    ? `Another deployment to ${page.env.name} is in progress. Try ` +
        'again when it finishes.'
    : RETRY_NOT_ALLOWED
}

// The page as it is now, with what went wrong said above it.
async function problemView (request, h, error) {
  const page = await load(request, { full: true })

  if (!page) {
    return platformNotFoundView(h, NOT_FOUND)
  }

  const text = retryProblem(error, page)

  return viewOf(h, page, request, {
    pageTitle: `Error: ${page.pageTitle}`,
    errorSummary: [
      { text, href: page.retry ? '#try-again' : '#choose-another-release' }
    ]
  }).code(error.statusCode)
}

function isRetryRefusal (error) {
  return (
    error instanceof ApiError &&
    (error.statusCode === statusCodes.conflict || isBackendFailure(error))
  )
}

// Whether the operation holds a platform pin. The retry endpoint is shared
// with a team's operations, and Try again is a platform deployment's.
async function isPlatformDeployment (request) {
  const { operation } = await readOperation(request, request.params.operationId)

  return Boolean(operation.platform)
}

const retry = {
  async handler (request, h) {
    try {
      if (!(await isPlatformDeployment(request))) {
        return platformNotFoundView(h, NOT_FOUND)
      }

      await retryOperation(request, request.params.operationId)
    } catch (error) {
      try {
        if (isRetryRefusal(error)) {
          return await problemView(request, h, error)
        }

        return isPlatformNotFound(error)
          ? platformNotFoundView(h, error.code)
          : platformRefusalView(request, h, error)
      } catch (error_) {
        return platformRefusalView(request, h, error_)
      }
    }

    setAccountNotification(request, {
      type: 'success',
      message: RETRY_REQUESTED
    })

    return h
      .redirect(platformOperationUrl(request.params.operationId))
      .code(statusCodes.seeOther)
  }
}

/**
 * The page that follows a platform deployment, and Try again for one that
 * failed or timed out. The step list refreshes itself while it is deploying,
 * from `?fragment=status`. The backend decides who may see it and whether it
 * may be run again (plan D2, D9).
 */
const adminPlatformOperationController = { get, retry }

export {
  adminPlatformOperationController
}
