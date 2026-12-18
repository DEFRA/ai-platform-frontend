import { statusCodes } from '../../common/constants/status-codes.js'
import {
  KEYS_URL,
  NEW_KEY_CHECK_URL,
  NEW_KEY_DETAILS_URL,
  NEW_KEY_READY_URL,
  NEW_KEY_URL,
  keyUrl
} from './key-urls.js'

// Where the person's own keys used to be: `/manage` for the list and a key,
// and `/connect/shared/*` for the journey to get one. A permanent redirect
// keeps an old link or bookmark working, and the query string with it (a model
// chosen on its page, a page of the list). Only GET moved: a form posts to the
// new address.
const MOVED = [
  { path: '/manage', to: () => KEYS_URL },
  { path: '/manage/credentials/{id}', to: ({ id }) => keyUrl(id) },
  {
    path: '/manage/credentials/{id}/view',
    to: ({ id }) => keyUrl(id, 'view')
  },
  {
    path: '/manage/credentials/{id}/revealed',
    to: ({ id }) => keyUrl(id, 'revealed')
  },
  {
    path: '/manage/credentials/{id}/revoke',
    to: ({ id }) => keyUrl(id, 'revoke')
  },
  { path: '/connect/shared/start', to: () => NEW_KEY_URL },
  { path: '/connect/shared/model', to: () => NEW_KEY_URL },
  { path: '/connect/shared/details', to: () => NEW_KEY_DETAILS_URL },
  { path: '/connect/shared/check', to: () => NEW_KEY_CHECK_URL },
  { path: '/connect/shared/credential', to: () => NEW_KEY_READY_URL }
]

/**
 * The permanent redirects from the old addresses of Your keys.
 * @returns {import('@hapi/hapi').ServerRoute[]}
 */
function keysAddressRedirects () {
  return MOVED.map(({ path, to }) => ({
    method: 'GET',
    path,
    handler (request, h) {
      return h
        .redirect(`${to(request.params)}${request.url.search}`)
        .code(statusCodes.movedPermanently)
    }
  }))
}

export {
  keysAddressRedirects
}
