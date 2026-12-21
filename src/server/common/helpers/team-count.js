import { apiClient } from './api-client.js'
import { getSessionUser } from './session.js'

/**
 * How many teams the person is in, for the team bar: it leaves out "Change
 * team" for a person with one team (build spec 6.3). A response extension, so
 * every page that shows a team gets it without each controller counting. It
 * reads only for a page the team bar shows on: a view with a `team`, for a
 * signed-in person, outside `/admin`. A count that cannot be had is left out,
 * and the bar keeps its link.
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 */
async function countTeamsForTeamBar (request, h) {
  const { response, path } = request

  if (
    response.variety !== 'view' ||
    !response.source?.context?.team?.name ||
    path.startsWith('/admin') ||
    !getSessionUser(request)
  ) {
    return h.continue
  }

  try {
    const { items } = await apiClient(request).get('/v1/teams')

    request.app.teamCount = items.length
  } catch (error) {
    request.logger.warn({ err: error }, 'Could not count the teams')
  }

  return h.continue
}

export {
  countTeamsForTeamBar
}
