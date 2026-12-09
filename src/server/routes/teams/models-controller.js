import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import { DEPLOYMENT_REMOVED_STATUS } from
  '../../common/helpers/deployment-status.js'
import {
  environmentName,
  environmentPageUrl,
  environmentRegistryName,
  teamEnvironmentsUrl
} from '../../common/helpers/environment-names.js'
import { setAccountNotification } from '../../common/helpers/session.js'
import {
  isTeamDisabledError,
  lockedPage
} from '../../common/helpers/team-lock.js'
import { isNotFound, loadTeamForView } from './team-view.js'

const ACTIVE_STATUS = 'active'

function removeModelErrorMessage (error) {
  if (error.code === 'deployment-not-removable') {
    return 'Only a model that has been set up and is ready can be removed.'
  }

  if (error.code === 'team-file-busy') {
    return (
      'Another change to this team is in progress. Try again in a few ' +
      'minutes.'
    )
  }

  if (error.code === 'admin-required') {
    return 'Only a team admin can remove a model.'
  }

  return error.message
}

function modelNotFound (h, teamRef) {
  return h
    .view('error/index', {
      pageTitle: 'Model not found',
      heading: 'Model not found',
      message:
        'This model is not one of this team’s, or you are not an ' +
        'admin of the team.',
      actionHref: teamEnvironmentsUrl(teamRef),
      actionText: 'Back to all environments'
    })
    .code(statusCodes.notFound)
}

// The model's display name for a heading, or its slug when the catalogue no
// longer lists it or cannot be read: a name is a nicety, never a reason to
// stop a removal or to fail after one.
async function modelDisplayName (request, modelSlug) {
  try {
    const model = await apiClient(request).get(
      `/v1/models/${encodeURIComponent(modelSlug)}`
    )

    return model.displayName ?? modelSlug
  } catch {
    return modelSlug
  }
}

// Only a model that is ready can be removed by a team's admin.
function isRemovable (deployment) {
  return deployment.status === ACTIVE_STATUS
}

// The team's deployment, or null when it is not one of the team's.
async function findDeployment (request, slug, deploymentId) {
  try {
    const { deployment } = await apiClient(request).get(
      `/v1/teams/${encodeURIComponent(slug)}/deployments/` +
        `${encodeURIComponent(deploymentId)}`
    )

    return deployment
  } catch (error) {
    if (isNotFound(error)) {
      return null
    }

    throw error
  }
}

function removalNotification (deployment, { name, environment }) {
  if (deployment.status === DEPLOYMENT_REMOVED_STATUS) {
    return {
      type: 'success',
      heading: `${name} has been removed from ${environment}`,
      message:
        'Apps using it through your team’s address no longer work with it.'
    }
  }

  return {
    type: 'success',
    heading: `${name} is being removed from ${environment}`,
    message:
      'Apps using it through your team’s address will stop working ' +
      'once it has gone. This takes a few minutes.'
  }
}

/**
 * An admin removes one of the team's models: a confirm page, then the
 * backend takes the model out of the team file through GitOps. Back, Cancel
 * and the result all return to the model's environment page.
 */
const removeModelController = {
  get: {
    async handler (request, h) {
      const { slug, deploymentId } = request.params
      let loaded

      try {
        loaded = await loadTeamForView(request, slug)
      } catch (error) {
        if (isNotFound(error)) {
          return modelNotFound(h, slug)
        }

        throw error
      }

      const deployment = await findDeployment(request, slug, deploymentId)

      if (!deployment || !loaded.isAdmin || !isRemovable(deployment)) {
        return modelNotFound(h, slug)
      }

      const locked = lockedPage(h, loaded.lock, {
        environment: deployment.environment,
        back: {
          href: environmentPageUrl(loaded.team.slug, deployment.environment),
          text:
            'Back to the ' +
            `${environmentRegistryName(deployment.environment)} page`
        }
      })

      if (locked) {
        return locked
      }

      const name = await modelDisplayName(request, deployment.modelSlug)
      const environment = environmentName(deployment.environment)

      return h.view('teams/remove-model', {
        pageTitle: `Remove ${name} from ${environment}?`,
        heading: `Remove ${name} from ${environment}?`,
        team: loaded.team,
        backUrl: environmentPageUrl(loaded.team.slug, deployment.environment),
        modelName: name,
        warning:
          `Anything using ${name} through your team’s address will ` +
          'stop working as soon as it has been removed. Your team’s ' +
          'other models and its client secret are not affected.'
      })
    }
  },
  post: {
    async handler (request, h) {
      const { slug, deploymentId } = request.params
      // Where the result is shown: the environment the model is in.
      const current = await findDeployment(request, slug, deploymentId)

      if (!current) {
        return modelNotFound(h, slug)
      }

      const back = environmentPageUrl(slug, current.environment)

      try {
        const { deployment } = await apiClient(request).del(
          `/v1/teams/${encodeURIComponent(slug)}/deployments/` +
            `${encodeURIComponent(deploymentId)}`
        )

        setAccountNotification(
          request,
          removalNotification(deployment, {
            name: await modelDisplayName(request, deployment.modelSlug),
            environment: environmentName(deployment.environment)
          })
        )
      } catch (error) {
        // Only a refusal the person can act on becomes a banner; a backend
        // fault goes to the error page like everywhere else.
        if (
          !(error instanceof ApiError) ||
          isTeamDisabledError(error) ||
          error.statusCode >= statusCodes.internalServerError
        ) {
          throw error
        }

        if (isNotFound(error)) {
          return modelNotFound(h, slug)
        }

        setAccountNotification(request, {
          type: 'error',
          message: removeModelErrorMessage(error)
        })
      }

      return h.redirect(back).code(statusCodes.seeOther)
    }
  }
}

export {
  removeModelController
}
