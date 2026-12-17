import { environmentPageUrl } from '../../common/helpers/environment-names.js'

const ADD_MODEL = 'add-model'

/**
 * The address of a step of adding a model to a team, in the environment's own
 * address: the models, then `details`, `check`, `progress/{id}`, `ready` and
 * `failed`. The team and the environment are in the address, not the session.
 * @param {string} teamSlug
 * @param {string} environment - The environment code.
 * @param {string} [step] - '' for the models question, else the step's name.
 * @param {{change?: boolean, model?: string, deployment?: string}} [options]
 *   `change` opens the step from "Change" on the check page, `model` ticks the
 *   model a person came from, `deployment` names the request `ready` and
 *   `failed` tell the end of.
 * @returns {string}
 */
function addModelUrl (teamSlug, environment, step = '', options = {}) {
  const query = new URLSearchParams()

  if (options.change) {
    query.set('change', 'check')
  }

  if (options.model) {
    query.set('model', options.model)
  }

  if (options.deployment) {
    query.set('deployment', options.deployment)
  }

  const path =
    `${environmentPageUrl(teamSlug, environment)}/${ADD_MODEL}` +
    `${step ? `/${step}` : ''}`

  return query.size > 0 ? `${path}?${query}` : path
}

/**
 * The page that follows one model request while it is set up.
 * @param {string} teamSlug
 * @param {string} environment - The environment code.
 * @param {string} deploymentId
 * @returns {string}
 */
function addModelProgressUrl (teamSlug, environment, deploymentId) {
  return addModelUrl(
    teamSlug,
    environment,
    `progress/${encodeURIComponent(deploymentId)}`
  )
}

export {
  addModelUrl,
  addModelProgressUrl
}
