import {
  defaultTeamEnvironment,
  environmentFromAddress,
  environmentPageUrl,
  environmentSlug,
  teamEnvironmentsUrl
} from '../../common/helpers/environment-names.js'
import { movedPermanently } from '../../common/helpers/redirects.js'
import { teamUsageUrl } from '../teams/team-view.js'
import { environmentNotFound } from './error-views.js'
import { connectUrl } from './federation-urls.js'

// The old address named the environment by its registry code; the new one by
// its slug. A code with no slug leads to Page not found.
function environmentMovedTo (suffix) {
  return {
    handler (request, h) {
      const { slug, environment } = request.params

      return environmentSlug(environment)
        ? movedPermanently(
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
        ? movedPermanently(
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
      const code = new URLSearchParams(request.url.search).get('environment')
      const environment = code
        ? environmentFromAddress(code)?.environment
        : defaultTeamEnvironment()

      return environment
        ? movedPermanently(
          h,
          request,
          connectUrl(
            slug,
            environment,
            id ? `${step}/${encodeURIComponent(id)}` : step
          ),
          { drop: ['environment'] }
        )
        : environmentNotFound(h)
    }
  }
}

// A team's usage in one environment is now the one Usage page for every
// environment (06, D8): the environment the old address named joins the
// query, for whenever the page offers an Environment select (an open item -
// it does not yet, because this instance offers a team only one).
function usageMovedTo () {
  return {
    handler (request, h) {
      const { slug, environment } = request.params
      const found = environmentFromAddress(environment)

      return found
        ? movedPermanently(h, request, teamUsageUrl(slug), {
          add: { environment: found.environment }
        })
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
    handler: (request, h) => movedPermanently(h, request, '/teams')
  },

  teamEnvironments: {
    handler: (request, h) =>
      movedPermanently(h, request, teamEnvironmentsUrl(request.params.slug))
  },

  environment: environmentMovedTo(''),
  limits: environmentMovedTo('/limits'),
  limitsCheck: environmentMovedTo('/limits/check'),
  setUp: environmentMovedTo('/set-up'),
  setUpApplications: environmentMovedTo('/set-up/applications'),
  usage: usageMovedTo(),
  applicationChange: applicationMovedTo('change'),
  applicationRemove: applicationMovedTo('remove'),
  // `/add` was the form and `/added` the result: both lead to the one page that
  // names a client secret and creates it.
  clientSecretNew: environmentMovedTo('/client-secrets/new'),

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
