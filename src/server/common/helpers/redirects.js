import { statusCodes } from '../constants/status-codes.js'

/**
 * A redirect that sends a form's answer on as a GET (303).
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {string} url
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function seeOther (h, url) {
  return h.redirect(url).code(statusCodes.seeOther)
}

/**
 * A permanent redirect from an old address (spec 7.2): the query of the old
 * address stays, except the keys `drop` names (which `add` or the new address
 * replaces), and the pairs of `add` join it. A pair with no value is left out.
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {{url: {search: string}}} request - The request for the old address.
 * @param {string} address - The new address, with no query.
 * @param {{drop?: string[], add?: Record<string, string | undefined>}}
 *   [changes]
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function movedPermanently (h, request, address, { drop = [], add = {} } = {}) {
  // Nothing to change: the query goes as it was written.
  if (drop.length === 0 && Object.values(add).every((value) => !value)) {
    return h
      .redirect(`${address}${request.url.search}`)
      .code(statusCodes.movedPermanently)
  }

  const query = new URLSearchParams(request.url.search)

  for (const key of drop) {
    query.delete(key)
  }

  for (const [key, value] of Object.entries(add)) {
    if (value) {
      query.set(key, value)
    }
  }

  return h
    .redirect(query.size > 0 ? `${address}?${query}` : address)
    .code(statusCodes.movedPermanently)
}

export {
  seeOther,
  movedPermanently
}
