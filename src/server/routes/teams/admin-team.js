import { statusCodes } from '../../common/constants/status-codes.js'
import { lockedPage } from '../../common/helpers/team-lock.js'
import {
  isNotFound,
  loadTeamForView,
  teamNotFoundView,
  teamUrl
} from './team-view.js'

// Where a page only admins may use sends the person back to.
const TABS = {
  members: { path: '/members', text: 'Back to the members' },
  details: { path: '/details', text: 'Back to the details' }
}

/**
 * What a member is told when a page is for admins only.
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {{name: string, slug: string}} team
 * @param {string} action - What only an admin can do, for example "add people".
 * @param {'members' | 'details'} tab - The tab to offer going back to.
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function adminRequiredView (h, team, action, tab) {
  return h
    .view('error/index', {
      pageTitle: 'Admins only',
      heading: 'Only a team admin can do that',
      message: `Only an admin of ${team.name} can ${action}.`,
      actionHref: `${teamUrl(team)}${TABS[tab].path}`,
      actionText: TABS[tab].text
    })
    .code(statusCodes.forbidden)
}

/**
 * The team for a page only its admins may use, or the page to show instead:
 * a team that is not theirs is not found, and a member is told it is for
 * admins. The global sign-in gate (`onPostAuth`, before validation) has already
 * sent a signed-out person to sign in.
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {string} action - What only an admin can do, for example "add people".
 * @param {'members' | 'details'} tab - The tab to offer going back to.
 * @returns {Promise<{page: object} | {loaded: object}>} The page is the one
 *   for a person who is not an admin, or for a disabled team (409).
 */
async function loadAdminTeam (request, h, action, tab) {
  let loaded

  try {
    loaded = await loadTeamForView(request, request.params.slug)
  } catch (error) {
    if (isNotFound(error)) {
      return { page: teamNotFoundView(h) }
    }

    throw error
  }

  if (!loaded.isAdmin) {
    return { page: adminRequiredView(h, loaded.team, action, tab) }
  }

  // Everything an admin does on these pages is a team-wide change, locked
  // while the team is disabled (the backend refuses it too).
  const locked = lockedPage(h, loaded.lock, {
    back: {
      href: `${teamUrl(loaded.team)}${TABS[tab].path}`,
      text: TABS[tab].text
    }
  })

  if (locked) {
    return { page: locked }
  }

  return { loaded }
}

export {
  adminRequiredView,
  loadAdminTeam
}
