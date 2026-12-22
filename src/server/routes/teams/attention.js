import { datedListDate } from '../../common/helpers/dated-list-date.js'
import { DEPLOYMENT_FAILURE_STATUSES } from
  '../../common/helpers/deployment-status.js'
import { environmentName } from '../../common/helpers/environment-names.js'
import { requestUrl } from '../environments/environment-view.js'

/**
 * The "Needs your attention" items for a team's models that could not be set
 * up (spec 01, 03): when, a link that names the problem and goes to what
 * happened, and the context a page chooses.
 * @param {{slug: string, name: string}} team
 * @param {object[]} deployments - The team's deployments.
 * @param {Record<string, string>} modelNames - Display names by slug.
 * @param {(environmentLabel: string) => string} contextOf - The line under
 *   the link, from the environment's name.
 * @returns {Array<{date: string, text: string, href: string, context:
 *   string}>}
 */
function failedModelItems (team, deployments, modelNames, contextOf) {
  return deployments
    .filter(({ status }) => DEPLOYMENT_FAILURE_STATUSES.includes(status))
    .map((deployment) => ({
      date: datedListDate(deployment.createdAt),
      text:
        `${modelNames[deployment.modelSlug] ?? deployment.modelSlug} ` +
        'could not be set up',
      href: requestUrl(team, deployment),
      context: contextOf(environmentName(deployment.environment))
    }))
}

export {
  failedModelItems
}
