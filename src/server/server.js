import { metrics } from '@defra/cdp-metrics'
import { secureContext } from '@defra/hapi-secure-context'
import crumb from '@hapi/crumb'
import hapi from '@hapi/hapi'
import Scooter from '@hapi/scooter'
import path from 'node:path'

import { config } from '../config/config.js'
import { nunjucksConfig } from '../config/nunjucks/nunjucks.js'
import { catchAll } from './common/helpers/errors.js'
import { getCacheEngine } from './common/helpers/session-cache/cache-engine.js'
import { countTeamsForTeamBar } from './common/helpers/team-count.js'
import { contentSecurityPolicy } from './plugins/content-security-policy.js'
import { pulse } from './plugins/pulse.js'
import { requestLogger } from './plugins/request-logger.js'
import { requestSummary } from './plugins/request-summary.js'
import { requestTracing } from './plugins/request-tracing.js'
import {
  requireSignInGlobally,
  noStoreWhenSignedIn
} from './plugins/require-sign-in-globally.js'
import { router } from './plugins/router.js'
import { sessionCache } from './plugins/session-cache.js'

async function createServer () {
  const server = hapi.server({
    host: config.get('host'),
    port: config.get('port'),
    routes: {
      validate: {
        options: {
          abortEarly: false
        }
      },
      files: {
        relativeTo: path.resolve(config.get('root'), '.public')
      },
      security: {
        hsts: {
          maxAge: 31536000,
          includeSubDomains: true,
          preload: false
        },
        xss: 'enabled',
        noSniff: true,
        xframe: true
      }
    },
    router: {
      stripTrailingSlash: true
    },
    cache: [
      {
        name: config.get('session.cache.name'),
        engine: getCacheEngine(config.get('session.cache.engine'))
      }
    ],
    state: {
      strictHeader: false
    }
  })
  await server.register([
    requestLogger,
    requestTracing,
    requestSummary,
    metrics,
    secureContext,
    pulse,
    sessionCache,
    nunjucksConfig,
    Scooter,
    contentSecurityPolicy,
    { plugin: crumb, options: { restful: false } },
    requireSignInGlobally,
    // Register all the controllers/routes defined in src/server/router.js
    router
  ])

  // Counting reads the backend, so it goes first: a 401 from that read marks
  // the request, and catchAll must see the mark to end the session.
  server.ext('onPreResponse', countTeamsForTeamBar)
  server.ext('onPreResponse', catchAll)
  server.ext('onPreResponse', noStoreWhenSignedIn)

  return server
}

export {
  createServer
}
