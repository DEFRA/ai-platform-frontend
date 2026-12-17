import { statusCodes } from '../../common/constants/status-codes.js'
import {
  environmentPageUrl,
  environmentSlug,
  teamEnvironmentsUrl
} from '../../common/helpers/environment-names.js'
import { environmentNotFound } from './error-views.js'

// A permanent redirect that keeps the query of the old address (spec 7.2).
function movedTo (h, request, address) {
  return h
    .redirect(`${address}${request.url.search}`)
    .code(statusCodes.movedPermanently)
}

// The old address named the environment by its registry code; the new one by
// its slug. A code with no slug leads to Page not found.
function environmentMovedTo (suffix) {
  return {
    handler (request, h) {
      const { slug, environment } = request.params

      return environmentSlug(environment)
        ? movedTo(
          h,
          request,
          `${environmentPageUrl(slug, environment)}${suffix}`
        )
        : environmentNotFound(h)
    }
  }
}

/**
 * Where a team's environments used to be: `/environments`, then the team, then
 * the environment's registry code. Every old GET answers with a permanent
 * redirect (spec 7.2), kept for at least one release. Old POSTs are gone; the
 * forms post to the new addresses. `/environments` itself opens the teams: the
 * team is chosen there (P6).
 */
const movedAddresses = {
  list: {
    handler: (request, h) => movedTo(h, request, '/teams')
  },

  teamEnvironments: {
    handler: (request, h) =>
      movedTo(h, request, teamEnvironmentsUrl(request.params.slug))
  },

  environment: environmentMovedTo(''),
  limits: environmentMovedTo('/limits'),
  limitsCheck: environmentMovedTo('/limits/check'),
  setUp: environmentMovedTo('/set-up'),
  setUpApplications: environmentMovedTo('/set-up/applications')
}

export {
  movedAddresses
}
