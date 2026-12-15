import {
  getSessionUser,
  isSessionPlatformAdmin
} from '../../../server/common/helpers/session.js'

function navigationItem (request, text, href) {
  return {
    text,
    href,
    current: request?.path?.startsWith(href) ?? false
  }
}

function startsWithAny (request, prefixes) {
  return prefixes.some((prefix) => request?.path?.startsWith(prefix))
}

/**
 * The service navigation. Signed in people see "Teams", "Environments",
 * "Usage", "Model catalogue", "Your keys" and "Help"; a Platform admin (as
 * the backend said at sign-in) also sees "Admin" after them. A visitor sees
 * "Model catalogue" and "Help" only. There is no Home item: the service name
 * links to `/`. "Teams" is current on `/teams` and `/start`. "Signed in
 * as", "Sign out" and "Sign in" are added by the page layout. The Admin link
 * only shows the area: every `/admin` page asks the backend.
 * @param {object} request the Hapi request
 * @returns {Array<{text: string, href: string, current: boolean}>}
 */
function buildNavigation (request) {
  const catalogue = navigationItem(request, 'Model catalogue', '/models')
  const help = {
    text: 'Help',
    href: '/about',
    current: request?.path === '/about'
  }

  if (!getSessionUser(request)) {
    return [catalogue, help]
  }

  const navigation = [
    {
      text: 'Teams',
      href: '/teams',
      current: startsWithAny(request, ['/teams', '/start'])
    },
    navigationItem(request, 'Environments', '/environments'),
    navigationItem(request, 'Usage', '/usage'),
    catalogue,
    navigationItem(request, 'Your keys', '/manage'),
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
