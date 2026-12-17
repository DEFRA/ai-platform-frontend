import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import {
  environmentFromSlug,
  environmentPageUrl
} from '../../common/helpers/environment-names.js'
import { lockedPage, teamLockOf } from '../../common/helpers/team-lock.js'
import {
  environmentNotFound,
  teamNotFound
} from '../environments/error-views.js'
import { journeyFor } from './team-journey.js'
import { loadModelChoices } from './team-model-choices.js'

// The team a person chose, as the backend knows it. A team the person does
// not belong to is the same answer as one that does not exist.
async function findChosenTeam (request, slug) {
  try {
    const { team } = await apiClient(request).get(
      `/v1/teams/${encodeURIComponent(slug)}`
    )

    return team
  } catch (error) {
    if (
      error instanceof ApiError &&
      [statusCodes.forbidden, statusCodes.notFound].includes(error.statusCode)
    ) {
      return null
    }

    throw error
  }
}

/**
 * What a step of adding a model needs: the environment and the team of the
 * address (checked before anything is read or changed), and the journey this
 * person has for them. `page` is what to show instead when the environment is
 * not one teams can use, the team is not the person's, or the environment is
 * disabled. The environment is checked against the allow-list before the
 * backend is asked about the team.
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @returns {Promise<{page: import('@hapi/hapi').ResponseObject} | {team:
 *   object, environment: string, environmentName: string, journey?:
 *   object}>}
 */
async function loadJourneyContext (request, h) {
  const found = environmentFromSlug(request.params.environment)

  if (!found) {
    return { page: environmentNotFound(h) }
  }

  const team = await findChosenTeam(request, request.params.slug)

  if (!team) {
    return { page: teamNotFound(h) }
  }

  const { environment, name } = found
  const locked = lockedPage(h, teamLockOf(team), {
    environment,
    back: {
      href: environmentPageUrl(team.slug, environment),
      text: `Back to ${name}`
    }
  })

  if (locked) {
    return { page: locked }
  }

  return {
    team,
    environment,
    environmentName: name,
    journey: journeyFor(request, team, environment)
  }
}

// What the models question offers in the environment. Only setting up another
// environment copies what the team has ready in the first (that has its own
// page); adding a model picks any model the environment can deploy.
function loadChoicesFor (request, { team, environment }) {
  return loadModelChoices(request, { teamSlug: team.slug, environment })
}

export {
  findChosenTeam,
  loadJourneyContext,
  loadChoicesFor
}
