import { statusCodes } from '../../common/constants/status-codes.js'
import {
  defaultTeamEnvironment,
  environmentFromAddress,
  environmentPageUrl,
  environmentSlug,
  teamEnvironmentsUrl
} from '../../common/helpers/environment-names.js'
import { environmentNotFound } from './error-views.js'
import { connectUrl } from './federation-urls.js'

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

// An application's own page of an environment (its Change), named by the
// code the old address used.
function applicationMovedTo (action) {
  return {
    handler (request, h) {
      const { slug, environment, id } = request.params

      return environmentSlug(environment)
        ? movedTo(
          h,
          request,
          `${environmentPageUrl(slug, environment)}/applications/` +
              `${encodeURIComponent(id)}/${action}`
        )
        : environmentNotFound(h)
    }
  }
}

// The old connect journey was the team's, and named the environment it was
// started from in the query (`?environment=`, a registry code), else none. The
// environment is now in the address: that one, or the first the team has. The
// rest of the query stays. An environment that cannot be used is Page not
// found.
function connectMovedTo (step) {
  return {
    handler (request, h) {
      const { slug, id } = request.params
      const query = new URLSearchParams(request.url.search)
      const code = query.get('environment')

      query.delete('environment')

      const environment = code
        ? environmentFromAddress(code)?.environment
        : defaultTeamEnvironment()

      if (!environment) {
        return environmentNotFound(h)
      }

      const search = query.size > 0 ? `?${query}` : ''
      const path = connectUrl(
        slug,
        environment,
        id ? `${step}/${encodeURIComponent(id)}` : step
      )

      return h.redirect(`${path}${search}`).code(statusCodes.movedPermanently)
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
  setUpApplications: environmentMovedTo('/set-up/applications'),
  applicationChange: applicationMovedTo('change'),

  connect: connectMovedTo(''),
  connectService: connectMovedTo('service'),
  connectPrincipalId: connectMovedTo('principal-id'),
  connectName: connectMovedTo('name'),
  connectEnvironments: connectMovedTo('environments'),
  connectCheck: connectMovedTo('check'),
  connectProgress: connectMovedTo('progress')
}

export {
  movedAddresses
}
