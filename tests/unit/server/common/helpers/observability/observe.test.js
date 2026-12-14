import { Metrics } from '@defra/cdp-metrics'

import { config } from '../../../../../../src/config/config.js'
import {
  createCollector,
  runInScope
} from
  '../../../../../../src/server/common/helpers/observability/call-collector.js'
import { observe } from
  '../../../../../../src/server/common/helpers/observability/observe.js'

const serviceLogger = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn()
}))

vi.mock(
  '../../../../../../src/server/common/helpers/logging/logger.js',
  () => ({ createLogger: () => serviceLogger })
)

const NS_PER_MS = 1_000_000

const failure = (properties) => Object.assign(new Error('x'), properties)

function fakeLogger () {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn() }
}

function fakeMetrics () {
  return { millis: vi.fn(async () => {}), counter: vi.fn(async () => {}) }
}

// A call that takes `ms` on a clock the test controls, then answers `value`.
function clockedCalls () {
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)

  return {
    takes: (ms, value) => async () => {
      now += ms
      return value
    },
    fails: (ms, error) => async () => {
      now += ms
      throw error
    }
  }
}

function lineOf (logger, level) {
  expect(logger[level]).toHaveBeenCalledTimes(1)
  return logger[level].mock.calls[0]
}

const allLevels = (logger) =>
  ['debug', 'info', 'warn'].flatMap((level) => logger[level].mock.calls)

describe('observe', () => {
  let logger
  let metrics
  let clock

  beforeEach(() => {
    logger = fakeLogger()
    metrics = fakeMetrics()
    clock = clockedCalls()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    config.set('log.slowCallMs', config.default('log.slowCallMs'))
  })

  describe('a call that succeeds', () => {
    test('returns the result and writes one debug line', async () => {
      const result = await observe(
        'backend',
        'get',
        clock.takes(250, { ok: true }),
        { logger, metrics }
      )

      expect(result).toEqual({ ok: true })
      expect(lineOf(logger, 'debug')).toEqual([
        {
          event: {
            action: 'backend.get',
            duration: 250 * NS_PER_MS,
            outcome: 'success'
          }
        },
        'backend.get success in 250 ms'
      ])
      expect(logger.info).not.toHaveBeenCalled()
      expect(logger.warn).not.toHaveBeenCalled()
    })

    test('defaults the slow call threshold to one second', () => {
      expect(config.get('log.slowCallMs')).toBe(1000)
    })

    test('writes info from the threshold up, debug below it', async () => {
      await observe('backend', 'get', clock.takes(999), { logger, metrics })
      await observe('backend', 'get', clock.takes(1000), { logger, metrics })

      expect(logger.debug).toHaveBeenCalledTimes(1)
      expect(logger.info).toHaveBeenCalledTimes(1)
      expect(logger.info.mock.calls[0][0].event.duration).toBe(
        1000 * NS_PER_MS
      )
    })

    test('logs every call at info when the threshold is 0', async () => {
      config.set('log.slowCallMs', 0)

      await observe('redis', 'get', clock.takes(0), { logger, metrics })

      expect(logger.info).toHaveBeenCalledTimes(1)
      expect(logger.debug).not.toHaveBeenCalled()
    })

    test('keeps event.duration a whole number of nanoseconds', async () => {
      await observe('redis', 'get', clock.takes(0.3333333), { logger, metrics })

      const [{ event }] = lineOf(logger, 'debug')
      expect(Number.isInteger(event.duration)).toBe(true)
      expect(event.duration).toBe(333_333)
    })

    test('leaves out every field that has no value, never null', async () => {
      await observe('redis', 'get', clock.takes(1), { logger, metrics })

      const [line] = lineOf(logger, 'debug')
      expect(Object.keys(line)).toEqual(['event'])
      expect(Object.keys(line.event)).toEqual([
        'action',
        'duration',
        'outcome'
      ])
      expect(JSON.stringify(line)).not.toMatch(/null|undefined/)
    })

    test.each([200, 204, 304])(
      'counts a %i answer as a success and records the status',
      async (status) => {
        const response = { status }

        const result = await observe(
          'backend',
          'get',
          clock.takes(1, response),
          { logger, metrics }
        )

        expect(result).toBe(response)
        const [line] = lineOf(logger, 'debug')
        expect(line.event.outcome).toBe('success')
        expect(line.http).toEqual({ response: { status_code: status } })
      }
    )

    test('counts an answer the call site expects as a success', async () => {
      await observe('backend', 'get', clock.takes(1, { status: 404 }), {
        logger,
        metrics,
        isExpectedStatus: (status) => status === 404
      })

      const [line] = lineOf(logger, 'debug')
      expect(line.event.outcome).toBe('success')
      expect(line.http.response.status_code).toBe(404)
      expect(logger.warn).not.toHaveBeenCalled()
    })

    test('ignores a status that is not a whole HTTP status', async () => {
      await observe('backend', 'get', clock.takes(1, { status: 'active' }), {
        logger,
        metrics
      })

      const [line] = lineOf(logger, 'debug')
      expect(line.http).toBeUndefined()
    })

    test('gives the call a record for its cache status', async () => {
      await observe(
        'github',
        'contents.get',
        async (call) => {
          expect(call).toEqual({})
          return 'x'
        },
        { logger, metrics }
      )
    })
  })

  describe('an answer that is a failure', () => {
    test('warns with the status and returns the answer', async () => {
      const response = { status: 503 }

      const result = await observe(
        'backend',
        'get',
        clock.takes(5, response),
        { logger, metrics }
      )

      expect(result).toBe(response)
      expect(lineOf(logger, 'warn')).toEqual([
        {
          event: {
            action: 'backend.get',
            duration: 5 * NS_PER_MS,
            outcome: 'failure',
            reason: 'http_error'
          },
          http: { response: { status_code: 503 } }
        },
        'backend.get failure in 5 ms'
      ])
    })
  })

  describe('a call that fails', () => {
    test('rethrows the original error, unchanged, after a warn', async () => {
      const error = new RangeError('secret detail: Bearer abc.def.ghi')
      error.code = 'E_SECRET'

      await expect(
        observe('graph', 'users.get', clock.fails(7, error), {
          logger,
          metrics
        })
      ).rejects.toBe(error)

      const [line, message] = lineOf(logger, 'warn')
      expect(line).toEqual({
        event: {
          action: 'graph.users.get',
          duration: 7 * NS_PER_MS,
          outcome: 'failure',
          reason: 'error'
        },
        error: { type: 'RangeError', code: 'E_SECRET' }
      })
      expect(message).toBe('graph.users.get failure in 7 ms')
    })

    test('never logs the error message, stack or cause', async () => {
      const error = new Error('token=abc123 for jo@example.com', {
        cause: new Error('inner secret')
      })

      await observe('graph', 'users.get', clock.fails(1, error), {
        logger,
        metrics
      }).catch(() => {})

      const logged = JSON.stringify(allLevels(logger))
      expect(logged).not.toContain('abc123')
      expect(logged).not.toContain('example.com')
      expect(logged).not.toContain('inner secret')
      expect(logged).not.toContain('stack')
    })

    test('treats a call that throws at once as a failure', async () => {
      const error = new Error('sync')

      await expect(
        observe(
          'redis',
          'get',
          () => {
            throw error
          },
          { logger, metrics }
        )
      ).rejects.toBe(error)

      expect(lineOf(logger, 'warn')[0].event.outcome).toBe('failure')
    })

    test.each([
      ['a timeout', failure({ name: 'TimeoutError' }), 'timeout'],
      ['a timed out socket', failure({ code: 'ETIMEDOUT' }), 'timeout'],
      [
        'a connect timeout',
        new TypeError('fetch failed', {
          cause: { code: 'UND_ERR_CONNECT_TIMEOUT' }
        }),
        'timeout'
      ],
      ['an abort', failure({ name: 'AbortError' }), 'aborted'],
      ['a refused connection', failure({ code: 'ECONNREFUSED' }), 'network'],
      [
        'a reset connection in the cause',
        new TypeError('x', { cause: { code: 'ECONNRESET' } }),
        'network'
      ],
      [
        'a fetch that failed on a refused connection',
        new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }),
        'network'
      ],
      [
        'a timeout two causes down',
        failure({ status: 500, cause: { cause: { name: 'TimeoutError' } } }),
        'timeout'
      ],
      [
        'an abort in the cause',
        failure({ status: 500, cause: { name: 'AbortError' } }),
        'aborted'
      ],
      ['an error with an HTTP status', failure({ status: 400 }), 'http_error'],
      ['anything else', new Error('x'), 'error']
    ])('gives %s the reason %s', async (_name, error, reason) => {
      await observe('entra', 'client_credentials', clock.fails(1, error), {
        logger,
        metrics
      }).catch(() => {})

      expect(lineOf(logger, 'warn')[0].event.reason).toBe(reason)
    })

    test('looks for a cause only three levels down', async () => {
      const deep = failure({
        cause: { cause: { cause: { name: 'TimeoutError' } } }
      })

      await observe('entra', 'client_credentials', clock.fails(1, deep), {
        logger,
        metrics
      }).catch(() => {})

      expect(lineOf(logger, 'warn')[0].event.reason).toBe('error')
    })

    test('records the error status and a string code', async () => {
      const error = Object.assign(new Error('x'), {
        status: 400,
        code: 'OAUTH_BAD_REQUEST'
      })

      await observe('entra', 'client_credentials', clock.fails(1, error), {
        logger,
        metrics
      }).catch(() => {})

      const [line] = lineOf(logger, 'warn')
      expect(line.http.response.status_code).toBe(400)
      expect(line.error).toEqual({
        type: 'Error',
        code: 'OAUTH_BAD_REQUEST'
      })
    })

    test('never logs a numeric code (the DOMException 23)', async () => {
      const error = new DOMException('The call timed out', 'TimeoutError')
      expect(error.code).toBe(23)

      await observe('backend', 'get', clock.fails(1, error), {
        logger,
        metrics
      }).catch(() => {})

      const [line] = lineOf(logger, 'warn')
      expect(line.event.reason).toBe('timeout')
      expect(line.error).toEqual({ type: 'TimeoutError' })
      expect(JSON.stringify(line)).not.toContain('23')
    })

    // The same rule in the backend and the worker: the error's own code, else
    // its direct cause's; a number is kept as text, except a DOMException's
    // (23 for a timeout) and any code of a call that timed out.
    test.each([
      [
        'a numeric code on a plain error',
        failure({ code: 42 }),
        { type: 'Error', code: '42' }
      ],
      [
        'a numeric code in the direct cause',
        failure({ cause: { code: 42 } }),
        { type: 'Error', code: '42' }
      ],
      [
        'a numeric code on a timeout',
        failure({ name: 'TimeoutError', code: 7 }),
        { type: 'TimeoutError' }
      ],
      [
        'a numeric code in the cause of a timeout',
        failure({ name: 'TimeoutError', cause: { code: 7 } }),
        { type: 'TimeoutError' }
      ],
      [
        'an Octokit error that wraps a fetch failure that wraps a socket error',
        failure({
          name: 'RequestError',
          status: 500,
          cause: new TypeError('fetch failed', {
            cause: failure({ code: 'ECONNRESET' })
          })
        }),
        { type: 'RequestError' }
      ],
      [
        'a code two causes down',
        failure({ cause: failure({ cause: failure({ code: 'EACCES' }) }) }),
        { type: 'Error' }
      ],
      [
        'the error code before the cause code',
        failure({ code: 'E_OWN', cause: { code: 'E_CAUSE' } }),
        { type: 'Error', code: 'E_OWN' }
      ]
    ])(
      'logs %s as the same code in every service',
      async (_name, error, logged) => {
        await observe('github', 'get', clock.fails(1, error), {
          logger,
          metrics
        }).catch(() => {})

        expect(lineOf(logger, 'warn')[0].error).toEqual(logged)
      }
    )

    test('takes a timeout code from a string code in the cause', async () => {
      const error = new DOMException('x', 'TimeoutError')
      Object.defineProperty(error, 'cause', { value: { code: 'ETIMEDOUT' } })

      await observe('backend', 'get', clock.fails(1, error), {
        logger,
        metrics
      }).catch(() => {})

      expect(lineOf(logger, 'warn')[0].error).toEqual({
        type: 'TimeoutError',
        code: 'ETIMEDOUT'
      })
    })

    test.each([
      ['a name with spaces', { name: 'Failed for jo@example.com' }],
      ['a name that is not text', { name: { secret: 'abc' } }],
      ['a code that is too long', { code: 'E'.repeat(81) }],
      ['a code with a path in it', { code: '/teams/alice' }]
    ])('leaves out %s', async (_name, properties) => {
      const error = Object.assign(new Error('x'), properties)

      await observe('graph', 'people.get', clock.fails(1, error), {
        logger,
        metrics
      }).catch(() => {})

      const logged = JSON.stringify(allLevels(logger))
      expect(logged).not.toContain('example.com')
      expect(logged).not.toContain('secret')
      expect(logged).not.toContain('/teams')
      expect(logged).not.toContain('EEEE')
    })

    // `statusCode` is the answer our own code gives (a Boom or ApiError), not
    // the other system's, and so is a status on a wrapped error.
    test.each([
      ['an error statusCode', failure({ statusCode: 502 })],
      ['a cause statusCode', failure({ cause: { statusCode: 503 } })],
      ['a cause status', failure({ cause: { status: 503 } })],
      [
        'a cause AWS status',
        failure({ cause: { $metadata: { httpStatusCode: 503 } } })
      ]
    ])('never takes the status from %s', async (_name, error) => {
      await observe('entra', 'refresh_token', clock.fails(1, error), {
        logger,
        metrics
      }).catch(() => {})

      const [line] = lineOf(logger, 'warn')
      expect(line.event.reason).toBe('error')
      expect(line.http).toBeUndefined()
    })

    test('prefers the error status to its AWS metadata', async () => {
      const error = failure({
        status: 503,
        statusCode: 502,
        $metadata: { httpStatusCode: 504 }
      })

      await observe('entra', 'refresh_token', clock.fails(1, error), {
        logger,
        metrics
      }).catch(() => {})

      expect(lineOf(logger, 'warn')[0].http.response.status_code).toBe(503)
    })

    test('reads an AWS error status from its metadata', async () => {
      const error = failure({ $metadata: { httpStatusCode: 503 } })

      await observe('sns', 'publish', clock.fails(1, error), {
        logger,
        metrics
      }).catch(() => {})

      const [line] = lineOf(logger, 'warn')
      expect(line.event.reason).toBe('http_error')
      expect(line.http.response.status_code).toBe(503)
    })

    test('does not log the status of an error that timed out', async () => {
      const error = failure({ status: 500, cause: { name: 'TimeoutError' } })

      await observe('backend', 'get', clock.fails(1, error), {
        logger,
        metrics
      }).catch(() => {})

      const [line] = lineOf(logger, 'warn')
      expect(line.event.reason).toBe('timeout')
      expect(line.http).toBeUndefined()
    })

    describe('a thrown status', () => {
      test('is a failure unless the call site expects it', async () => {
        const error = failure({ status: 304 })

        await expect(
          observe('backend', 'get', clock.fails(1, error), { logger, metrics })
        ).rejects.toBe(error)

        expect(lineOf(logger, 'warn')[0].event.outcome).toBe('failure')
      })

      test('is a success when expected, and is still rethrown', async () => {
        const error = failure({ status: 304 })

        await expect(
          observe('backend', 'get', clock.fails(1, error), {
            logger,
            metrics,
            isExpectedStatus: (status) => status === 304
          })
        ).rejects.toBe(error)

        const [line] = lineOf(logger, 'debug')
        expect(line.event.outcome).toBe('success')
        expect(line.http.response.status_code).toBe(304)
        expect(line.error).toBeUndefined()
        expect(logger.warn).not.toHaveBeenCalled()
      })

      test('stays a failure when isExpectedStatus says no', async () => {
        const error = failure({ status: 500 })

        await observe('backend', 'get', clock.fails(1, error), {
          logger,
          metrics,
          isExpectedStatus: (status) => status === 304
        }).catch(() => {})

        expect(lineOf(logger, 'warn')[0].event.outcome).toBe('failure')
      })
    })

    test('reads an AWS answer status from its metadata', async () => {
      await observe(
        'sns',
        'publish',
        clock.takes(1, { $metadata: { httpStatusCode: 500 } }),
        { logger, metrics }
      )

      const [line] = lineOf(logger, 'warn')
      expect(line.event.reason).toBe('http_error')
      expect(line.http.response.status_code).toBe(500)
    })

    test('copes with a thrown value that is not an error', async () => {
      await expect(
        observe('redis', 'get', clock.fails(1, 'plain string'), {
          logger,
          metrics
        })
      ).rejects.toBe('plain string')

      expect(lineOf(logger, 'warn')[0]).toEqual({
        event: {
          action: 'redis.get',
          duration: NS_PER_MS,
          outcome: 'failure',
          reason: 'error'
        }
      })
    })
  })

  describe('a read through a cache', () => {
    test.each(['hit', 'miss', 'shared'])(
      'says cache_%s in event.reason on a success',
      async (status) => {
        await observe(
          'github',
          'contents.get',
          async (call) => {
            call.cache = status
          },
          { logger, metrics }
        )

        expect(lineOf(logger, 'debug')[0].event.reason).toBe(`cache_${status}`)
      }
    )

    test('gives the failure reason, not the cache status', async () => {
      await observe(
        'github',
        'contents.get',
        async (call) => {
          call.cache = 'shared'
          throw new TypeError('fetch failed', {
            cause: { code: 'ECONNRESET' }
          })
        },
        { logger, metrics }
      ).catch(() => {})

      expect(lineOf(logger, 'warn')[0].event.reason).toBe('network')
    })

    test.each([
      ['an unknown word', 'bogus'],
      ['request data', 'user/alice'],
      ['a number', 1],
      ['an object', { evil: true }],
      ['a Symbol', Symbol('hit')]
    ])(
      'discards %s as the cache status: no reason, a metric, no summary entry',
      async (_label, status) => {
        const collector = createCollector({ logger })

        await runInScope(collector, () =>
          observe(
            'github',
            'contents.get',
            async (call) => {
              call.cache = status
              return 'ok'
            },
            { logger, metrics }
          )
        )

        const [fields] = lineOf(logger, 'debug')
        expect(fields.event).not.toHaveProperty('reason')
        expect(metrics.counter).toHaveBeenCalledTimes(1)
        expect(collector.summary().message).not.toMatch(/hit|miss|shared/)
      }
    )
  })

  describe('a name that is not valid', () => {
    let observeFresh

    // The warning is once for the process, so each test gets a fresh module.
    beforeEach(async () => {
      vi.resetModules()
      ;({ observe: observeFresh } = await import(
        '../../../../../../src/server/common/helpers/observability/observe.js'
      ))
    })

    test.each([
      ['an upper case operation', 'backend', 'GetTeam', 'backend.invalid'],
      ['a path in the operation', 'backend', '/teams/alice', 'backend.invalid'],
      ['an empty operation', 'backend', '', 'backend.invalid'],
      ['no operation', 'backend', undefined, 'backend.invalid'],
      ['an invalid system', 'Back End', 'get', 'unknown.invalid'],
      ['no system', undefined, 'get', 'unknown.invalid'],
      ['an upper case system', 'Github', 'get', 'unknown.invalid'],
      ['a dotted system', 'a.b', 'get', 'unknown.invalid'],
      ['a dotted system and a bad operation', 'a.b', 'Bad', 'unknown.invalid'],
      ['an operation with a space', 'github', 'x y', 'github.invalid'],
      ['an operation that is not text', 'backend', 5, 'backend.invalid'],
      ['a Symbol operation', 'backend', Symbol('op'), 'backend.invalid'],
      ['a Symbol system', Symbol('system'), 'get', 'unknown.invalid']
    ])(
      'runs the call and logs it as the fallback name for %s',
      async (_name, system, operation, action) => {
        const result = await observeFresh(
          system,
          operation,
          clock.takes(1, 'value'),
          { logger, metrics }
        )

        expect(result).toBe('value')
        const [line] = lineOf(logger, 'debug')
        expect(line.event.action).toBe(action)
        expect(metrics.counter).toHaveBeenCalledWith('callCount', 1, {
          operation: action,
          outcome: 'success'
        })
      }
    )

    test('still rethrows the error of a call it could not name', async () => {
      const error = new Error('original')

      await expect(
        observeFresh('backend', 'Not Valid', clock.fails(1, error), {
          logger,
          metrics
        })
      ).rejects.toBe(error)

      expect(logger.warn.mock.calls[0][0].event.action).toBe('backend.invalid')
    })

    test('warns once, and never says the name', async () => {
      await observeFresh('backend', 'Secret Name', clock.takes(1), {
        logger,
        metrics
      })
      await observeFresh('backend', 'Other Name', clock.takes(1), {
        logger,
        metrics
      })

      expect(logger.warn).toHaveBeenCalledTimes(1)
      expect(JSON.stringify(logger.warn.mock.calls)).not.toMatch(/Secret|Other/)
      expect(logger.debug).toHaveBeenCalledTimes(2)
    })

    test('does not warn for a valid name', async () => {
      await observeFresh('backend', 'get', clock.takes(1), { logger, metrics })

      expect(logger.warn).not.toHaveBeenCalled()
    })
  })

  describe('metrics', () => {
    test('records the duration as whole milliseconds', async () => {
      await observe('backend', 'post', clock.takes(40.6), { logger, metrics })

      expect(metrics.millis).toHaveBeenCalledWith('callDuration', 41, {
        operation: 'backend.post',
        outcome: 'success'
      })
    })

    test('records duration and count by operation and outcome', async () => {
      await observe('backend', 'post', clock.takes(40), { logger, metrics })

      const dimensions = { operation: 'backend.post', outcome: 'success' }
      expect(metrics.millis).toHaveBeenCalledWith(
        'callDuration',
        40,
        dimensions
      )
      expect(metrics.counter).toHaveBeenCalledWith('callCount', 1, dimensions)
    })

    test('records a failure with the outcome failure', async () => {
      await observe('backend', 'post', clock.fails(3, new Error('x')), {
        logger,
        metrics
      }).catch(() => {})

      const dimensions = { operation: 'backend.post', outcome: 'failure' }
      expect(metrics.millis).toHaveBeenCalledWith('callDuration', 3, dimensions)
      expect(metrics.counter).toHaveBeenCalledWith('callCount', 1, dimensions)
    })

    test.each(['hit', 'shared'])(
      'records nothing for a cache_%s read, which skipped the other system',
      async (status) => {
        await observe(
          'github',
          'contents.get',
          async (call) => {
            call.cache = status
          },
          { logger, metrics }
        )

        expect(metrics.millis).not.toHaveBeenCalled()
        expect(metrics.counter).not.toHaveBeenCalled()
      }
    )

    test('records a cache_miss, which reached the other system', async () => {
      await observe(
        'github',
        'contents.get',
        async (call) => {
          call.cache = 'miss'
        },
        { logger, metrics }
      )

      expect(metrics.millis).toHaveBeenCalledTimes(1)
      expect(metrics.counter).toHaveBeenCalledTimes(1)
    })

    test('uses the CDP metrics client when none is given', async () => {
      const millis = vi.spyOn(Metrics.prototype, 'millis')
      const counter = vi.spyOn(Metrics.prototype, 'counter')

      await observe('redis', 'get', clock.takes(2), { logger })

      expect(millis).toHaveBeenCalledWith('callDuration', 2, {
        operation: 'redis.get',
        outcome: 'success'
      })
      expect(counter).toHaveBeenCalledWith('callCount', 1, {
        operation: 'redis.get',
        outcome: 'success'
      })
    })
  })

  describe('when the telemetry itself fails', () => {
    const boom = () => {
      throw new Error('sink down')
    }

    test('leaves the result alone when the logger throws', async () => {
      logger.debug.mockImplementation(boom)

      await expect(
        observe('redis', 'get', clock.takes(1, 'value'), { logger, metrics })
      ).resolves.toBe('value')
    })

    test('leaves the error alone when the logger throws', async () => {
      logger.warn.mockImplementation(boom)
      const error = new Error('original')

      await expect(
        observe('redis', 'get', clock.fails(1, error), { logger, metrics })
      ).rejects.toBe(error)
    })

    test('leaves the result alone when the metrics sink throws', async () => {
      metrics.millis.mockImplementation(boom)

      await expect(
        observe('redis', 'get', clock.takes(1, 'value'), { logger, metrics })
      ).resolves.toBe('value')
      expect(logger.debug).toHaveBeenCalledTimes(1)
    })

    test('leaves the result alone when the metrics sink rejects', async () => {
      const unhandled = vi.fn()
      process.on('unhandledRejection', unhandled)
      metrics.millis.mockRejectedValue(new Error('flush failed'))
      metrics.counter.mockRejectedValue(new Error('flush failed'))

      await expect(
        observe('redis', 'get', clock.takes(1, 'value'), { logger, metrics })
      ).resolves.toBe('value')
      await new Promise((resolve) => setImmediate(resolve))

      process.off('unhandledRejection', unhandled)
      expect(unhandled).not.toHaveBeenCalled()
    })

    test('still reports to the scope when the logger throws', async () => {
      logger.debug.mockImplementation(boom)
      const collector = createCollector()

      await runInScope(collector, () =>
        observe('redis', 'get', clock.takes(1), { logger, metrics })
      )

      expect(collector.summary().message).toContain('redis 1 call')
    })
  })

  describe('where the line goes', () => {
    test('uses the service logger with no request or logger', async () => {
      await observe('entra', 'client_credentials', clock.takes(1), { metrics })

      expect(serviceLogger.debug).toHaveBeenCalledTimes(1)
    })

    test("uses the scope's logger inside a request", async () => {
      const requestLogger = fakeLogger()

      await runInScope(createCollector({ logger: requestLogger }), () =>
        observe('redis', 'get', clock.takes(1), { metrics })
      )

      expect(requestLogger.debug).toHaveBeenCalledTimes(1)
      expect(serviceLogger.debug).not.toHaveBeenCalled()
    })

    test('prefers the logger the caller gives', async () => {
      const requestLogger = fakeLogger()

      await runInScope(createCollector({ logger: requestLogger }), () =>
        observe('redis', 'get', clock.takes(1), { logger, metrics })
      )

      expect(logger.debug).toHaveBeenCalledTimes(1)
      expect(requestLogger.debug).not.toHaveBeenCalled()
    })
  })

  describe('reporting to the scope', () => {
    test('counts each call, with its cache status, in the scope', async () => {
      const collector = createCollector({ logger })

      await runInScope(collector, async () => {
        await observe('backend', 'get', clock.takes(100), { metrics })
        await observe(
          'backend',
          'get',
          async (call) => {
            call.cache = 'hit'
          },
          { metrics }
        )
      })

      expect(collector.summary().message).toBe(
        'Request summary: backend 2 calls 100 ms (1 hit)'
      )
    })

    test('does not mix the calls of overlapping requests', async () => {
      const first = createCollector({ logger })
      const second = createCollector({ logger })
      const slowly = (ms) => async () => {
        await new Promise((resolve) => setTimeout(resolve, ms))
      }

      await Promise.all([
        runInScope(first, async () => {
          await observe('backend', 'get', slowly(5), { metrics })
          await observe('backend', 'get', slowly(1), { metrics })
        }),
        runInScope(second, async () => {
          await observe('redis', 'get', slowly(2), { metrics })
        })
      ])

      expect(first.summary().message).toMatch(
        /^Request summary: backend 2 calls/
      )
      expect(first.summary().message).not.toContain('redis')
      expect(second.summary().message).toMatch(
        /^Request summary: redis 1 call /
      )
    })

    test('works with no scope at all', async () => {
      await expect(
        observe('redis', 'get', clock.takes(1, 'value'), { logger, metrics })
      ).resolves.toBe('value')
    })
  })
})
