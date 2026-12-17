import {
  environmentJourneyUrl,
  environmentPageUrl
} from '../../common/helpers/environment-names.js'

/**
 * The address of a step of connecting an application, in the environment's own
 * address. The team and the environment are in the address, not the session.
 * @param {string} teamSlug
 * @param {string} environment - The environment code.
 * @param {string} [step] - '' for the first question, else the step's name.
 * @param {{change?: boolean, id?: string}} [options] - `change` opens the
 *   step from "Change" on the check page; `id` names the request `done` tells
 *   the end of.
 * @returns {string}
 */
function connectUrl (teamSlug, environment, step = '', options = {}) {
  const query = new URLSearchParams()

  if (options.change) {
    query.set('change', 'check')
  }

  if (options.id) {
    query.set('id', options.id)
  }

  const stepPath = step ? `/${step}` : ''
  const path = `${environmentPageUrl(teamSlug, environment)}/connect${stepPath}`

  return query.size > 0 ? `${path}?${query}` : path
}

/**
 * The address of the page that follows one connection just made: each one has
 * its own, so two made in one session do not show each other's operations.
 * @param {string} teamSlug
 * @param {string} environment - The environment code.
 * @param {string} id - The id the connection was given when it was made.
 * @returns {string}
 */
function connectProgressUrl (teamSlug, environment, id) {
  return connectUrl(teamSlug, environment, `progress/${encodeURIComponent(id)}`)
}

/**
 * The address of the page that says an application is connected.
 * @param {string} teamSlug
 * @param {string} environment - The environment code.
 * @param {string} id - The id the connection was given when it was made.
 * @returns {string}
 */
function connectDoneUrl (teamSlug, environment, id) {
  return connectUrl(teamSlug, environment, 'done', { id })
}

/**
 * The address of an action on one environment's application (change or
 * remove), which only an admin takes. Change is in the environment's own
 * address; Remove is still under `/environments` until it moves with its page.
 * @param {string} teamSlug
 * @param {string} environment - The environment code.
 * @param {string} federationId
 * @param {'change' | 'remove'} action
 * @returns {string}
 */
function applicationUrl (teamSlug, environment, federationId, action) {
  const base =
    action === 'change'
      ? environmentPageUrl(teamSlug, environment)
      : environmentJourneyUrl(teamSlug, environment)

  return `${base}/applications/${encodeURIComponent(federationId)}/${action}`
}

export {
  connectUrl,
  connectProgressUrl,
  connectDoneUrl,
  applicationUrl
}
