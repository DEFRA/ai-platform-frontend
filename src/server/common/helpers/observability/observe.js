import { Metrics } from '@defra/cdp-metrics'

import { config } from '../../../../config/config.js'
import { createLogger } from '../logging/logger.js'
import { currentCollector } from './call-collector.js'

const NS_PER_MS = 1_000_000
const HTTP_STATUS_MIN = 100
const HTTP_STATUS_MAX = 599
const HTTP_ERROR_MIN = 400
// A system is one word; an operation is words joined by dots.
const NAME = /^[a-z0-9_]+(\.[a-z0-9_]+)*$/
const SYSTEM = /^[a-z0-9_]+$/
const TOKEN = /^[\w.$-]{1,80}$/
const CAUSE_DEPTH = 3
const INVALID = 'invalid'
// What a cache read can answer from, and which of those never reached the
// other system.
const CACHE_ANSWERS = new Set(['hit', 'miss', 'shared'])
const NOT_REACHED = new Set(['hit', 'shared'])

const TIMEOUT_CODES = new Set([
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT'
])
const NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'UND_ERR_SOCKET'
])

let defaultMetrics
let warnedInvalidName = false

function metricsClient () {
  defaultMetrics ??= new Metrics(createLogger())
  return defaultMetrics
}

// Telemetry never breaks the call it measures.
function safely (emit) {
  try {
    emit()
  } catch {
    // Nothing to do: there is no better place to say a report failed.
  }
}

const isWord = (value) => typeof value === 'string' && SYSTEM.test(value)

// The name a call is logged under: a system that is one word (no dot) and an
// operation of lowercase words joined by dots. Anything else never stops the
// call: it is logged as `{system}.invalid` (`unknown.invalid` when the system
// is no word either), and `observe` warns once. The same rule as the backend
// and the worker.
function actionOf (system, operation) {
  if (isWord(system) && typeof operation === 'string') {
    const action = `${system}.${operation}`

    if (NAME.test(action)) {
      return { action, valid: true }
    }
  }

  return {
    action: `${isWord(system) ? system : 'unknown'}.${INVALID}`,
    valid: false
  }
}

function warnOnceAboutName (logger) {
  if (warnedInvalidName) {
    return
  }

  warnedInvalidName = true
  logger.warn(
    {
      event: {
        action: `observe.${INVALID}`,
        outcome: 'failure',
        reason: 'invalid_name'
      }
    },
    'observe was given a system or operation name that is not made of ' +
      `lowercase letters, digits, _ and .; the call is logged as ${INVALID}`
  )
}

const isHttpStatus = (value) =>
  Number.isInteger(value) &&
  value >= HTTP_STATUS_MIN &&
  value <= HTTP_STATUS_MAX

// The error and what it wraps, nearest first: a client library often wraps a
// timeout or a refused connection in an error of its own.
function causes (error) {
  const chain = []

  for (
    let next = error;
    next && typeof next === 'object' && chain.length < CAUSE_DEPTH;
    next = next.cause
  ) {
    chain.push(next)
  }

  return chain
}

// The other system's HTTP status: from a `Response`, or an error that carries
// one (`status`, as Octokit's and openid-client's do), or an AWS answer's
// metadata. Never the `statusCode` or Boom output of an error of our own,
// which is the answer we give, not theirs, and never a wrapped error's.
function statusOf (value) {
  const status = value?.status ?? value?.$metadata?.httpStatusCode

  return isHttpStatus(status) ? status : undefined
}

// Why a call failed, from the error and what it wraps.
function failureReason (error, status) {
  const chain = causes(error)
  const names = chain.map(({ name }) => name)
  const codes = chain.map(({ code }) => code)
  const timedOut =
    names.includes('TimeoutError') || codes.some((c) => TIMEOUT_CODES.has(c))

  if (timedOut) {
    return 'timeout'
  }

  if (names.includes('AbortError')) {
    return 'aborted'
  }

  if (codes.some((code) => NETWORK_CODES.has(code))) {
    return 'network'
  }

  return status === undefined ? 'error' : 'http_error'
}

// Only a plain token is logged: a class name and a code, never a message. A
// numeric code is kept as text.
function tokenOf (value) {
  const text = typeof value === 'number' ? String(value) : value

  return typeof text === 'string' && TOKEN.test(text) ? text : undefined
}

// A `DOMException`'s `code` is a legacy number (23 for a timeout) that says
// nothing next to its name, and a timeout is identified by a string code such
// as ETIMEDOUT, so a number is not taken for either.
function codeOf (value, { numeric }) {
  return typeof value === 'number' && !numeric ? undefined : value
}

// Only the kind of error ever reaches a log line, never its message, stack or
// cause, which can echo what was sent or asked for. The code is the error's
// own, else its direct cause's, the same rule as the backend and the worker.
function loggableError (error, reason) {
  if (!error || typeof error !== 'object') {
    return undefined
  }

  const options = {
    numeric: !(error instanceof DOMException) && reason !== 'timeout'
  }
  const type = tokenOf(error.name)
  const code = tokenOf(
    codeOf(error.code, options) ?? codeOf(error.cause?.code, options)
  )

  if (!type && !code) {
    return undefined
  }

  return { ...(type && { type }), ...(code && { code }) }
}

// Whether the call worked, why not, and the status to log with it. A status is
// a success when the caller says so (`isExpectedStatus`, which a thrown status
// needs it to say) or, for a returned one, when it is below 400.
function judge ({ failed, error, result, call, isExpectedStatus }) {
  if (failed) {
    const thrownStatus = statusOf(error)

    if (thrownStatus !== undefined && isExpectedStatus?.(thrownStatus)) {
      return { outcome: 'success', status: thrownStatus }
    }

    const reason = failureReason(error, thrownStatus)

    return {
      outcome: 'failure',
      reason,
      status: reason === 'http_error' ? thrownStatus : undefined,
      error: loggableError(error, reason)
    }
  }

  const status = statusOf(result)
  const isAnswer = isExpectedStatus ?? ((code) => code < HTTP_ERROR_MIN)

  if (status !== undefined && !isAnswer(status)) {
    return { outcome: 'failure', reason: 'http_error', status }
  }

  return {
    outcome: 'success',
    reason: call.cache ? `cache_${call.cache}` : undefined,
    status
  }
}

function levelFor (outcome, durationMs) {
  if (outcome === 'failure') {
    return 'warn'
  }

  return durationMs >= config.get('log.slowCallMs') ? 'info' : 'debug'
}

function writeLine (logger, { action, durationMs, verdict }) {
  const { outcome, reason, status, error } = verdict

  logger[levelFor(outcome, durationMs)](
    {
      event: {
        action,
        duration: Math.round(durationMs * NS_PER_MS),
        outcome,
        ...(reason && { reason })
      },
      ...(status && { http: { response: { status_code: status } } }),
      ...(error && { error })
    },
    `${action} ${outcome} in ${Math.round(durationMs)} ms`
  )
}

function recordMetrics (sink, { action, durationMs, verdict }) {
  const dimensions = { operation: action, outcome: verdict.outcome }

  // A sink that rejects is as harmless as one that throws.
  Promise.resolve(
    sink.millis('callDuration', Math.round(durationMs), dimensions)
  ).catch(() => {})
  Promise.resolve(sink.counter('callCount', 1, dimensions)).catch(() => {})
}

function report ({
  name,
  durationMs,
  failed,
  error,
  result,
  call,
  isExpectedStatus,
  logger,
  metrics
}) {
  const { action, valid } = name
  const verdict = judge({ failed, error, result, call, isExpectedStatus })
  const details = { action, durationMs, verdict }
  const collector = currentCollector()
  const reachedOther = !NOT_REACHED.has(call.cache)
  const target = () => logger ?? collector?.logger ?? createLogger()

  safely(() =>
    collector?.record({
      action,
      durationMs,
      outcome: verdict.outcome,
      cache: call.cache
    })
  )
  safely(() => {
    if (reachedOther) {
      recordMetrics(metrics ?? metricsClient(), details)
    }
  })
  safely(() => writeLine(target(), details))
  safely(() => !valid && warnOnceAboutName(target()))
}

/**
 * Times one call to another system, or one named stage, and says how it went:
 * one line when it ends (`debug` when fast, `info` when slow, `warn` when it
 * failed), a duration and a count metric, and a place in the request summary.
 * The call's result, or its error, comes back unchanged whatever the
 * telemetry does, and a name that is not valid never stops the call: it is
 * logged as `{system}.invalid` and `observe` warns once. The contract is design
 * G `#portal-telemetry`.
 *
 * @template T
 * @param {string} system a system from the contract, such as `backend`
 * @param {string} operation a fixed name from code, never built from input
 * @param {(call: { cache?: 'hit' | 'miss' | 'shared' }) => T | Promise<T>} fn
 *   the call; a cache read says where it was answered from by setting
 *   `call.cache`
 * @param {object} [options]
 * @param {object} [options.logger] the logger for the call's line, when the
 *   caller has one (the telemetry logger for a request: never the request's own
 *   logger, which carries its URL and query); otherwise the scope's, then the
 *   service's
 * @param {{ millis: Function, counter: Function }} [options.metrics] the
 *   metrics client; the CDP one by default (always on in the frontend)
 * @param {(status: number) => boolean} [options.isExpectedStatus] which
 *   statuses the caller treats as an answer: for a returned status the default
 *   is below 400, and a thrown status is only a success when this says so; the
 *   error is still rethrown
 * @returns {Promise<T>}
 */
async function observe (system, operation, fn, options = {}) {
  const { isExpectedStatus, logger, metrics } = options
  const call = {}
  const started = performance.now()
  let result
  let error
  let failed = false

  try {
    result = await fn(call)
  } catch (caught) {
    failed = true
    error = caught
  }

  // Only a known answer reaches the line, the metrics and the summary; a value
  // set by mistake is dropped, never logged. The same rule as the backend.
  if (!CACHE_ANSWERS.has(call.cache)) {
    delete call.cache
  }

  safely(() =>
    report({
      name: actionOf(system, operation),
      durationMs: performance.now() - started,
      failed,
      error,
      result,
      call,
      isExpectedStatus,
      logger,
      metrics
    })
  )

  if (failed) {
    throw error
  }

  return result
}

export {
  observe
}
