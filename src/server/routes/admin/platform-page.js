import { statusCodes } from '../../common/constants/status-codes.js'
import { ApiError, apiClient } from '../../common/helpers/api-client.js'
import { statusFragmentUnavailable } from
  '../../common/helpers/status-fragment.js'
import {
  ADMIN_PLATFORM_URL,
  ADMIN_TEAMS_URL,
  adminRefusalView
} from './admin-page.js'

// What every page of the Platform tab shares: where the pages and the
// backend's routes are, the breadcrumbs, and the pages for what the backend
// refuses. Who may use a page is the backend's decision, asked on every
// request (plan D2): a refusal of the role is the 403 page.

const PLATFORM_API = '/v1/admin/platform'
const OPERATIONS_API = '/v1/admin/operations'

/**
 * What an environment code looks like: the backend's own rule
 * (`ENVIRONMENT_PATTERN`, answered with `400 invalid-request` for anything
 * else), so an address that cannot be an environment is the Environment not
 * found page, not a refusal shown as a fault.
 */
const ENVIRONMENT_PATTERN = /^[a-z0-9-]{1,40}$/

const NOT_FOUND_CODES = {
  'environment-not-found': {
    heading: 'Environment not found',
    message: 'This environment does not exist or is not available yet.'
  },
  'operation-not-found': {
    heading: 'Deployment not found',
    message: 'This deployment does not exist.'
  }
}

/**
 * Where an environment's "Deploy to {environment}" question is.
 * @param {string} environment - The environment code.
 * @returns {string}
 */
function platformDeployUrl (environment) {
  return `${ADMIN_PLATFORM_URL}/${encodeURIComponent(environment)}/deploy`
}

/**
 * Where an environment's "Check before you deploy" page is.
 * @param {string} environment - The environment code.
 * @returns {string}
 */
function platformCheckUrl (environment) {
  return `${platformDeployUrl(environment)}/check`
}

/**
 * Where a platform deployment is followed.
 * @param {string} operationId
 * @returns {string}
 */
function platformOperationUrl (operationId) {
  return `${ADMIN_PLATFORM_URL}/operations/${encodeURIComponent(operationId)}`
}

/**
 * Where "Try again" posts for a platform deployment.
 * @param {string} operationId
 * @returns {string}
 */
function platformRetryUrl (operationId) {
  return `${platformOperationUrl(operationId)}/retry`
}

/**
 * The breadcrumbs of a page of the Platform deployments tab: down to Platform
 * deployments, and for any other page, Platform deployments as a link and the
 * page last.
 * @param {string} [current] - The page's name; none on the tab itself.
 * @returns {Array<{text: string, href?: string}>}
 */
function platformBreadcrumbs (current) {
  const crumbs = [
    { text: 'Home', href: '/' },
    { text: 'Admin', href: ADMIN_TEAMS_URL }
  ]

  return current
    ? [
        ...crumbs,
        { text: 'Platform deployments', href: ADMIN_PLATFORM_URL },
        { text: current }
      ]
    : [...crumbs, { text: 'Platform deployments' }]
}

/**
 * What the backend holds of every environment's platform, the open and the
 * recent deployments.
 * @param {import('@hapi/hapi').Request} request
 * @returns {Promise<object>}
 */
function readPlatform (request) {
  return apiClient(request).get(PLATFORM_API)
}

/**
 * How many releases the deploy question lists at first, and each time Show
 * more releases is pressed.
 */
const RELEASES_STEP = 6

/**
 * The releases an environment may be put on, and what it runs now: the newest
 * `limit` (the backend's default, 6, when it is not given or is the default),
 * and the one the environment is pinned to.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} environment - The environment code.
 * @param {number} [limit] - A multiple of 6.
 * @returns {Promise<object>}
 */
function readReleases (request, environment, limit = RELEASES_STEP) {
  const more = limit === RELEASES_STEP ? '' : `&limit=${limit}`

  return apiClient(request).get(
    `${PLATFORM_API}/releases?environment=` +
      `${encodeURIComponent(environment)}${more}`
  )
}

/**
 * The settings releases an environment may be put on, and what it runs now:
 * the newest `limit` (the backend's default, 6, when it is not given or is the
 * default), with the one its pin names, the one it last applied and, when
 * given, `include` (a settings release the person has chosen, listed whatever
 * its age while it is published; the caller sends only a `vX.Y.Z` tag, which
 * is what the backend accepts).
 * @param {import('@hapi/hapi').Request} request
 * @param {string} environment - The environment code.
 * @param {object} [options]
 * @param {number} [options.limit] - A multiple of 6.
 * @param {string} [options.include] - A settings release tag the list must
 *   hold.
 * @returns {Promise<object>}
 */
function readSettings (
  request,
  environment,
  { limit = RELEASES_STEP, include } = {}
) {
  const query = new URLSearchParams()

  if (limit !== RELEASES_STEP) {
    query.set('limit', limit)
  }

  if (include) {
    query.set('include', include)
  }

  const search = query.size ? `?${query}` : ''

  return apiClient(request).get(
    `${PLATFORM_API}/environments/${encodeURIComponent(environment)}/` +
      `settings${search}`
  )
}

/**
 * Asks for an environment to be put on a release and settings: 202 with the
 * operation. The key makes asking again with the same answers the same
 * request.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} environment - The environment code.
 * @param {{release: string, settings: string, reason?: string}} body -
 *   `settings` is a settings release tag.
 * @param {string} idempotencyKey
 * @returns {Promise<{operation: {id: string}}>}
 */
function postDeployment (request, environment, body, idempotencyKey) {
  return apiClient(request).post(
    `${PLATFORM_API}/environments/${encodeURIComponent(environment)}/` +
      'deployments',
    body,
    { idempotencyKey }
  )
}

/**
 * One operation, as the backend shows it to a Platform Admin.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} operationId
 * @returns {Promise<{operation: object}>}
 */
function readOperation (request, operationId) {
  return apiClient(request).get(
    `${OPERATIONS_API}/${encodeURIComponent(operationId)}`
  )
}

/**
 * Asks for a deployment that failed or timed out to be run again: 202. The
 * backend decides whether it may be.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} operationId
 * @returns {Promise<{operation: {id: string, state: string}}>}
 */
function retryOperation (request, operationId) {
  return apiClient(request).post(
    `${OPERATIONS_API}/${encodeURIComponent(operationId)}/retry`
  )
}

/**
 * Whether the backend could not do a call, or failed.
 * @param {unknown} error
 * @returns {boolean}
 */
function isBackendFailure (error) {
  return (
    error instanceof ApiError &&
    error.statusCode >= statusCodes.internalServerError
  )
}

/**
 * The answer to a request for a page's status on its own when the backend
 * fails or refuses: the page keeps what it has when the backend is down, and
 * stops asking when it refuses. Anything else is a fault, so it is thrown.
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {unknown} error
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function fragmentRefusal (h, error) {
  if (isBackendFailure(error)) {
    return statusFragmentUnavailable(h)
  }

  if (error instanceof ApiError) {
    return h.response().code(error.statusCode)
  }

  throw error
}

/**
 * The page for an environment or a deployment the backend has none of.
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {string} code - The backend's code.
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function platformNotFoundView (h, code) {
  const { heading, message } = NOT_FOUND_CODES[code]

  return h
    .view('error/index', {
      pageTitle: heading,
      heading,
      message,
      actionHref: ADMIN_PLATFORM_URL,
      actionText: 'Back to the platform'
    })
    .code(statusCodes.notFound)
}

/**
 * Whether the backend has no such environment or deployment.
 * @param {unknown} error
 * @returns {boolean}
 */
function isPlatformNotFound (error) {
  return (
    error instanceof ApiError &&
    error.statusCode === statusCodes.notFound &&
    Object.hasOwn(NOT_FOUND_CODES, error.code)
  )
}

/**
 * The page for something the backend refused or could not do that the person
 * cannot fix on the page: no such environment or deployment, not a Platform
 * Admin (the Admin link goes), or a backend that is down. Anything else is a
 * fault, so it is thrown.
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {unknown} error
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function platformRefusalView (request, h, error) {
  if (isPlatformNotFound(error)) {
    return platformNotFoundView(h, error.code)
  }

  if (error instanceof ApiError && error.statusCode === statusCodes.notFound) {
    throw error
  }

  return adminRefusalView(request, h, error)
}

export {
  PLATFORM_API,
  OPERATIONS_API,
  ENVIRONMENT_PATTERN,
  platformDeployUrl,
  platformCheckUrl,
  platformOperationUrl,
  platformRetryUrl,
  platformBreadcrumbs,
  readPlatform,
  RELEASES_STEP,
  readReleases,
  readSettings,
  postDeployment,
  readOperation,
  retryOperation,
  isBackendFailure,
  fragmentRefusal,
  platformNotFoundView,
  isPlatformNotFound,
  platformRefusalView
}
