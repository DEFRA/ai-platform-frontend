import {
  getSessionUser,
  isSessionPlatformAdmin
} from '../../../server/common/helpers/session.js'

// `current` is the page itself (aria-current="page"); `active` is a page inside
// the item's section (aria-current="true", GOV.UK's active-section pattern).
function navigationItem (request, text, href, prefixes = [href]) {
  const path = request?.path
  const current = path === href

  return {
    text,
    href,
    current,
    active: !current && startsWithAny(request, prefixes)
  }
}

function startsWithAny (request, prefixes) {
  return prefixes.some((prefix) => request?.path?.startsWith(prefix))
}

/**
 * The service navigation. Signed in people see "Teams", "Model catalogue",
 * "Your keys" and "Help"; a Platform admin (as the backend said at sign-in)
 * also sees "Admin" after them. A visitor sees "Model catalogue" and "Help"
 * only. There is no Home item: the service name links to `/`. There is no
 * Environments item either: it is in a team's menu. There is no Usage item
 * either (D1, 6.2): it is in a team's menu too, reached from Teams. An item
 * is `current` on its own page and `active` on any page inside its section:
 * "Teams" is active below `/teams` and `/start`, and on the team journeys
 * still under `/environments` (client secrets, applications), which belong
 * to a team. "Signed in as", "Sign out" and "Sign in" are added by the page
 * layout. The Admin link only shows the area: every `/admin` page asks the
 * backend.
 * @param {object} request the Hapi request
 * @returns {Array<{text: string, href: string, current: boolean, active:
 *   boolean}>}
 */
function buildNavigation (request) {
  const catalogue = navigationItem(request, 'Model catalogue', '/models')
  const help = navigationItem(request, 'Help', '/help')

  if (!getSessionUser(request)) {
    return [catalogue, help]
  }

  const navigation = [
    navigationItem(request, 'Teams', '/teams', [
      '/teams',
      '/start',
      '/environments'
    ]),
    catalogue,
    navigationItem(request, 'Your keys', '/keys'),
    help
  ]

  if (isSessionPlatformAdmin(request)) {
    navigation.push(navigationItem(request, 'Admin', '/admin'))
  }

  return navigation
}

export {
  buildNavigation
}
