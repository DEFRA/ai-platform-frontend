import { statusCodes } from '../../common/constants/status-codes.js'
import { ApiError, apiClient } from '../../common/helpers/api-client.js'
import {
  clearSessionPlatformAdmin,
  getSessionUser
} from '../../common/helpers/session.js'

// What every Platform Admin page shares: where the pages are, the sub
// navigation, loading a team, and the pages for what the backend refuses.
// The frontend decides nothing about who may use them: each page asks the
// backend, and the backend answers (plan D2).

const ADMIN_TEAMS_URL = '/admin/teams'
const ADMIN_DEPLOYMENTS_URL = '/admin/deployments'
const ADMIN_PLATFORM_URL = '/admin/platform'
const ADMIN_USAGE_URL = '/admin/usage'
const ADMIN_AUDIT_URL = '/admin/audit'

const ERROR_VIEW = 'error/index'

/**
 * Whether the backend could not do a call, or refused it for a reason a
 * repeat may put right (it failed, or the key was used for another request),
 * so a page says so and offers to try again. Anything else it refused is for
 * the page to say or to throw.
 * @param {unknown} error
 * @returns {boolean}
 */
function isCallFailure (error) {
  return (
    error instanceof ApiError &&
    (error.statusCode >= statusCodes.internalServerError ||
      error.statusCode === statusCodes.conflict)
  )
}

/**
 * Where a team's admin page is.
 * @param {{id: string}} team
 * @returns {string}
 */
function adminTeamUrl (team) {
  return `${ADMIN_TEAMS_URL}/${encodeURIComponent(team.id)}`
}

/**
 * Where a team's deployment in one environment is.
 * @param {string} teamId
 * @param {string} environment - The environment code.
 * @returns {string}
 */
function adminDeploymentUrl (teamId, environment) {
  return (
    `${ADMIN_DEPLOYMENTS_URL}/${encodeURIComponent(teamId)}/` +
    `${encodeURIComponent(environment)}`
  )
}

/**
 * Where a team's deployment in one environment runs Retry or Reconcile on a
 * change by its operation.
 * @param {string} teamId
 * @param {string} environment - The environment code.
 * @param {string} operationId
 * @param {'retry'|'reconcile'} action
 * @returns {string}
 */
function adminOperationUrl (teamId, environment, operationId, action) {
  return (
    `${adminDeploymentUrl(teamId, environment)}/operations/` +
    `${encodeURIComponent(operationId)}/${action}`
  )
}

/**
 * The Admin area's sub navigation: Teams, Team deployments, Platform
 * deployments, Usage and Audit log, with the item for the page marked. A page
 * inside an item's section (one team, one deployment) passes `within`: the
 * item is then `active` (aria-current "true"), not `current` ("page").
 * @param {'teams'|'deployments'|'platform'|'usage'|'audit'} current
 * @param {{within?: boolean}} [options]
 * @returns {Array<{text: string, href: string, current: boolean, active:
 *   boolean}>}
 */
function adminTabs (current, { within = false } = {}) {
  return [
    { key: 'teams', text: 'Teams', href: ADMIN_TEAMS_URL },
    {
      key: 'deployments',
      text: 'Team deployments',
      href: ADMIN_DEPLOYMENTS_URL
    },
    { key: 'platform', text: 'Platform deployments', href: ADMIN_PLATFORM_URL },
    { key: 'usage', text: 'Usage', href: ADMIN_USAGE_URL },
    { key: 'audit', text: 'Audit log', href: ADMIN_AUDIT_URL }
  ].map(({ key, text, href }) => ({
    text,
    href,
    current: key === current && !within,
    active: key === current && within
  }))
}

/**
 * The page for a person the backend says is not a Platform Admin.
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function platformAdminRequiredView (h) {
  return h
    .view(ERROR_VIEW, {
      pageTitle: 'Only a Platform Admin can use this page',
      heading: 'Only a Platform Admin can use this page',
      message:
        'You do not have the Platform Admin role. If you need it, ' +
        'ask the AI Platform team.',
      actionHref: '/',
      actionText: 'Go to the home page'
    })
    .code(statusCodes.forbidden)
}

/**
 * The page for a team the backend does not have.
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function adminTeamNotFoundView (h) {
  return h
    .view(ERROR_VIEW, {
      pageTitle: 'Team not found',
      heading: 'Team not found',
      message: 'This team does not exist.',
      actionHref: ADMIN_TEAMS_URL,
      actionText: 'Back to the teams'
    })
    .code(statusCodes.notFound)
}

/**
 * The page for a backend that cannot be reached or has failed.
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function adminUnavailableView (request, h) {
  return h
    .view(ERROR_VIEW, {
      pageTitle: 'Service unavailable',
      heading: 'We could not load this page',
      message:
        'The platform service did not answer. Try again in a few minutes.',
      actionHref: `${request.path}${request.url.search}`,
      actionText: 'Try again'
    })
    .code(statusCodes.badGateway)
}

/**
 * Whether the backend refused the person's role.
 * @param {unknown} error
 * @returns {boolean}
 */
function isPlatformAdminRefusal (error) {
  return error instanceof ApiError && error.statusCode === statusCodes.forbidden
}

/**
 * Whether the backend has no such team.
 * @param {unknown} error
 * @returns {boolean}
 */
function isTeamNotFound (error) {
  return (
    error instanceof ApiError &&
    error.statusCode === statusCodes.notFound &&
    error.code !== 'member-not-found'
  )
}

/**
 * The page for something the backend refused or could not do that the person
 * cannot fix on the page: not a Platform Admin (their Admin link is no longer
 * true, so it goes), no such team, or a backend that is down. Anything else is
 * a fault, so it is thrown.
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {unknown} error
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function adminRefusalView (request, h, error) {
  if (isPlatformAdminRefusal(error)) {
    clearSessionPlatformAdmin(request)

    return platformAdminRequiredView(h)
  }

  if (isTeamNotFound(error)) {
    return adminTeamNotFoundView(h)
  }

  if (
    error instanceof ApiError &&
    error.statusCode >= statusCodes.internalServerError
  ) {
    return adminUnavailableView(request, h)
  }

  throw error
}

/**
 * A team's members for the page: each says whether it is the signed-in
 * person, and a removed member (kept for audit only) is left out. A Platform
 * Admin sees every name and address.
 * @param {import('@hapi/hapi').Request} request
 * @param {object[]} members
 * @returns {object[]}
 */
function viewMembers (request, members) {
  const sessionUser = getSessionUser(request)

  return members
    .filter((member) => member.status !== 'removed')
    .map((member) => ({ ...member, isYou: member.userId === sessionUser?.id }))
}

/**
 * Reads a team for a Platform Admin: the team with its status and the
 * environments it is in, and its members. The read is the check: the backend
 * refuses anyone who is not a Platform Admin and records the refusal.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamId
 * @returns {Promise<{team: object, members: object[]}>}
 */
async function loadAdminTeam (request, teamId) {
  const { team, members } = await apiClient(request).get(
    `/v1/admin/teams/${encodeURIComponent(teamId)}`
  )

  return { team, members: viewMembers(request, members) }
}

export {
  ADMIN_TEAMS_URL,
  ADMIN_DEPLOYMENTS_URL,
  ADMIN_PLATFORM_URL,
  ADMIN_USAGE_URL,
  ADMIN_AUDIT_URL,
  isCallFailure,
  adminTeamUrl,
  adminDeploymentUrl,
  adminOperationUrl,
  adminTabs,
  platformAdminRequiredView,
  adminTeamNotFoundView,
  adminUnavailableView,
  isPlatformAdminRefusal,
  isTeamNotFound,
  adminRefusalView,
  loadAdminTeam
}
