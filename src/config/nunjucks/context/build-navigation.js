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
 * The service navigation. A visitor sees "Model catalogue" and "Help"; signed
 * in people also see "Teams" and "Your keys", and a Platform admin sees
 * "Admin". Environments and Usage are in a team's menu instead. An item is
 * `current` on its own page and `active` on any page in its section. "Teams"
 * also covers the team journeys under `/start` and `/environments`.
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
