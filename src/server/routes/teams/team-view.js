import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import { teamEnvironmentsUrl } from '../../common/helpers/environment-names.js'
import { notFoundPage } from '../../common/helpers/not-found-page.js'
import { getSessionUser } from '../../common/helpers/session.js'
import { teamLockOf } from '../../common/helpers/team-lock.js'

/**
 * Where a team's pages live: its slug, never its id (D10).
 * @param {{slug: string}} team
 * @returns {string}
 */
function teamUrl (team) {
  return `/teams/${encodeURIComponent(team.slug)}`
}

/**
 * Where a team's Usage page is (spec 06): one page for every environment,
 * under the team itself, not under one environment.
 * @param {string} teamSlug
 * @returns {string}
 */
function teamUsageUrl (teamSlug) {
  return `/teams/${encodeURIComponent(teamSlug)}/usage`
}

/**
 * The team menu (spec 6.4), with the item for the page marked. Everyone sees
 * all five; only admins see change actions on their pages. A page inside an
 * item's section, such as one environment under Environments, passes
 * `within`: the item is then `active` (aria-current "true"), not `current`
 * (aria-current "page", the page itself).
 * @param {{slug: string}} team
 * @param {'overview' | 'environments' | 'usage' | 'members' | 'details'}
 *   current
 * @param {{within?: boolean}} [options]
 * @returns {Array<{text: string, href: string, current: boolean, active:
 *   boolean}>}
 */
function teamTabs (team, current, { within = false } = {}) {
  const base = teamUrl(team)

  return [
    { key: 'overview', text: 'Overview', href: base },
    {
      key: 'environments',
      text: 'Environments',
      href: teamEnvironmentsUrl(team.slug)
    },
    { key: 'usage', text: 'Usage', href: teamUsageUrl(team.slug) },
    { key: 'members', text: 'Members', href: `${base}/members` },
    { key: 'details', text: 'Details', href: `${base}/details` }
  ].map(({ key, text, href }) => ({
    text,
    href,
    current: key === current && !within,
    active: key === current && within
  }))
}

/**
 * The page for a team that does not exist or is not the person's to see: the
 * shared Page not found page, which does not say whether the team exists.
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function teamNotFoundView (h) {
  return h.view('error/index', notFoundPage()).code(statusCodes.notFound)
}

/**
 * Whether the backend refused the caller for lack of permission.
 * @param {unknown} error
 * @returns {boolean}
 */
function isForbidden (error) {
  return error instanceof ApiError && error.statusCode === statusCodes.forbidden
}

/**
 * Whether the backend has no such record.
 * @param {unknown} error
 * @returns {boolean}
 */
function isNotFound (error) {
  return error instanceof ApiError && error.statusCode === statusCodes.notFound
}

/**
 * Whether the backend would not show the caller a team: they are not a member
 * (403) or there is none (404), which are the same answer to the person.
 * @param {unknown} error
 * @returns {boolean}
 */
function isNotYours (error) {
  return isForbidden(error) || isNotFound(error)
}

// Only an admin needs to see a colleague's full address (to manage the
// members); everyone else gets a masked form so the page isn't a team-wide
// email list.
function maskEmail (email) {
  const [localPart, domain] = email.split('@')

  if (!domain) {
    return 'Hidden'
  }

  return (
    `${localPart.slice(0, 1)}` +
    `${'*'.repeat(Math.max(localPart.length - 1, 1))}@${domain}`
  )
}

// A name is an address when Entra gave no name and sign-in fell back to the
// email, so it is masked the same way.
function maskIfAddress (name) {
  return name?.includes('@') ? maskEmail(name) : name
}

/**
 * The team with its members shaped for the signed-in person's view: each
 * says whether it is them, and colleagues' names and addresses are masked
 * when they are addresses, unless the person is an admin. Whether the team's
 * last admin may be changed is the
 * backend's rule, answered when a change is tried.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef - The team's slug (or id).
 * @returns {Promise<{team: object, members: object[], isAdmin: boolean, lock:
 *   {teamDisabled: boolean, disabledEnvironments: string[]}, environments:
 *   Array<{environment: string, limits: object}>}>}
 */
async function loadTeamForView (request, teamRef) {
  const sessionUser = getSessionUser(request)
  const result = await apiClient(request).get(
    `/v1/teams/${encodeURIComponent(teamRef)}`
  )

  const isAdmin = result.members.some(
    (member) =>
      member.userId === sessionUser.id &&
      member.role === 'admin' &&
      member.status === 'active'
  )

  const members = result.members
    // Removed members are kept in the backend for audit purposes only.
    .filter((member) => member.status !== 'removed')
    .map((member) => {
      const isYou = member.userId === sessionUser.id
      // Only an admin, or the person themselves, sees a full address.
      const shouldMask = !isAdmin && !isYou

      return {
        ...member,
        isYou,
        displayName: shouldMask
          ? maskIfAddress(member.displayName)
          : member.displayName,
        email:
          shouldMask && member.email ? maskEmail(member.email) : member.email
      }
    })

  return { ...result, members, isAdmin, lock: teamLockOf(result.team) }
}

export {
  teamUrl,
  teamUsageUrl,
  teamTabs,
  teamNotFoundView,
  isForbidden,
  isNotFound,
  isNotYours,
  maskIfAddress,
  loadTeamForView
}
