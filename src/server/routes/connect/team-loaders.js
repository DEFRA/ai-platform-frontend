import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import { defaultTeamEnvironment } from
  '../../common/helpers/environment-names.js'
import { loadModelChoices, pickableSlugs } from './team-model-choices.js'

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

function modelEnvironment (pendingAccess) {
  return pendingAccess.environment ?? defaultTeamEnvironment()
}

function loadChoicesFor (request, pendingAccess) {
  const environment = modelEnvironment(pendingAccess)
  // Only setting up another environment copies what the team has ready in the
  // first one. A deploy started from the Environments section picks any model
  // available in the environment it was started for.
  const copiesFromFirst =
    !pendingAccess.origin && environment !== defaultTeamEnvironment()

  return loadModelChoices(request, {
    teamSlug: pendingAccess.teamSlug,
    environment,
    readyIn: copiesFromFirst ? defaultTeamEnvironment() : undefined
  })
}

// A model a person came to from its page is the whole choice when it is the
// only one on offer, so the step is skipped.
function isSingleModelFromItsPage (pendingAccess, choices) {
  const pickable = pickableSlugs(choices)

  return (
    !pendingAccess.modelSlugs?.length &&
    pickable.length === 1 &&
    pendingAccess.modelSlug === pickable[0]
  )
}

export {
  findChosenTeam,
  loadChoicesFor,
  isSingleModelFromItsPage
}
