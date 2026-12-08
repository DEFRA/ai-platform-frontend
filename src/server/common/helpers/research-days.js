import { getLimits } from './limits.js'
import { getSessionUser } from './session.js'

/**
 * How many days a personal research key lasts, for wording on a page that is
 * also shown signed out. The limits are for signed-in people, so a signed-out
 * visitor gets undefined and the page says it without the number.
 * @param {import('@hapi/hapi').Request} request
 * @returns {Promise<number | undefined>}
 */
export async function researchDaysFor(request) {
  return getSessionUser(request)
    ? (await getLimits(request)).research.credentialDays
    : undefined
}
