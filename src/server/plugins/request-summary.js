import {
  createCollector,
  runInScope,
  writeSummary
} from '../common/helpers/observability/call-collector.js'
import { telemetryLogger } from
  '../common/helpers/observability/telemetry.js'

const PLUGIN_STATE = 'requestSummary'

// Runs a stage of Hapi's request cycle with the collector in scope. Hapi runs
// the cycle from `request._lifecycle` (and `_postCycle` after the response):
// wrapping them is how @defra/hapi-tracing keeps the trace id for the whole
// request, and an `AsyncLocalStorage.enterWith` from an extension does not
// reach the handler once another extension has awaited.
function wrapCycle (request, cycle, collector) {
  const run = request[cycle].bind(request)

  request[cycle] = () => runInScope(collector, run)
}

/**
 * One summary line per page request: each system's calls and time, taken from
 * the calls `observe` times while the request runs, and the whole request's
 * time in `event.duration`. A request with no calls (a health check, a static
 * file) writes none. The contract is design G `#request-summary`.
 *
 * Calls made while the request runs report to its own collector, so requests
 * that overlap never share one.
 */
const requestSummary = {
  plugin: {
    name: 'request-summary',
    register (server) {
      server.ext('onRequest', (request, h) => {
        const collector = createCollector({ logger: telemetryLogger(request) })

        request.plugins[PLUGIN_STATE] = {
          collector,
          started: performance.now()
        }
        wrapCycle(request, '_lifecycle', collector)
        wrapCycle(request, '_postCycle', collector)

        return h.continue
      })

      server.events.on('response', (request) => {
        const scope = request.plugins[PLUGIN_STATE]

        if (scope) {
          writeSummary(scope.collector, {
            durationMs: performance.now() - scope.started
          })
        }
      })
    }
  }
}

export {
  requestSummary
}
