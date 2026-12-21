import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import { DEPLOYMENT_REMOVED_STATUS } from
  '../../common/helpers/deployment-status.js'
import {
  environmentFromSlug,
  environmentName,
  environmentPageUrl,
  teamEnvironmentsUrl
} from '../../common/helpers/environment-names.js'
import { movedPermanently } from '../../common/helpers/redirects.js'
import { setAccountNotification } from '../../common/helpers/session.js'
import {
  isTeamDisabledError,
  lockedPage
} from '../../common/helpers/team-lock.js'
import { environmentNotFound } from '../environments/error-views.js'
import { modelRemoveUrl } from '../environments/model-urls.js'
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

// The deployment the address names, in the environment the address names: a
// model in another environment is not found here.
async function findDeploymentIn (request, environment) {
  const { slug, deploymentId } = request.params
  const deployment = await findDeployment(request, slug, deploymentId)

  return deployment?.environment === environment.environment
    ? deployment
    : null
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
 * An admin removes one of the team's models, on the environment's own address:
 * a confirm page, then the backend takes the model out of the team file
 * through GitOps. Back, Cancel and the result all return to the model's
 * environment page. The old address, which had no environment, redirects.
 */
const removeModelController = {
  get: {
    async handler (request, h) {
      const { slug } = request.params
      const environment = environmentFromSlug(request.params.environment)

      if (!environment) {
        return environmentNotFound(h)
      }

      let loaded

      try {
        loaded = await loadTeamForView(request, slug)
      } catch (error) {
        if (isNotFound(error)) {
          return modelNotFound(h, slug)
        }

        throw error
      }

      const deployment = await findDeploymentIn(request, environment)

      if (!deployment || !loaded.isAdmin || !isRemovable(deployment)) {
        return modelNotFound(h, slug)
      }

      const back = environmentPageUrl(loaded.team.slug, environment.environment)
      const locked = lockedPage(h, loaded.lock, {
        environment: environment.environment,
        back: { href: back, text: `Back to the ${environment.name} page` }
      })

      if (locked) {
        return locked
      }

      const name = await modelDisplayName(request, deployment.modelSlug)
      const heading = `Remove ${name} from ${environment.name}?`

      return h.view('pages/confirm-action', {
        pageTitle: heading,
        team: loaded.team,
        confirmAction: {
          caption: loaded.team.name,
          heading,
          warningText:
            `Anything calling ${name} in ${environment.name} stops working ` +
            'once it has gone. This takes a few minutes.',
          line:
            'Your team’s other models and its client secret are not affected.',
          buttonText: 'Remove model',
          cancelHref: back
        }
      })
    }
  },
  post: {
    async handler (request, h) {
      const { slug, deploymentId } = request.params
      const environment = environmentFromSlug(request.params.environment)

      if (!environment) {
        return environmentNotFound(h)
      }

      const current = await findDeploymentIn(request, environment)

      if (!current) {
        return modelNotFound(h, slug)
      }

      const back = environmentPageUrl(slug, environment.environment)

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
  },
  // The address before the model's environment was in it: the deployment says
  // which environment, so the redirect asks the backend, which answers for the
  // team's own deployments only.
  moved: {
    async handler (request, h) {
      const { slug, deploymentId } = request.params
      const deployment = await findDeployment(request, slug, deploymentId)

      return deployment
        ? movedPermanently(
          h,
          request,
          modelRemoveUrl(slug, deployment.environment, deploymentId)
        )
        : modelNotFound(h, slug)
    }
  }
}

export {
  removeModelController
}
