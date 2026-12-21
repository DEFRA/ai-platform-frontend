import { environmentPageUrl } from '../../common/helpers/environment-names.js'

/**
 * The address of the page where an admin removes one of the team's models, in
 * the environment's own address.
 * @param {string} teamSlug
 * @param {string} environment - The environment code.
 * @param {string} deploymentId
 * @returns {string}
 */
function modelRemoveUrl (teamSlug, environment, deploymentId) {
  return (
    `${environmentPageUrl(teamSlug, environment)}/models/` +
    `${encodeURIComponent(deploymentId)}/remove`
  )
}

export {
  modelRemoveUrl
}
