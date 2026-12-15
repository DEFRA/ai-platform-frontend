import createFetchMock from 'vitest-fetch-mock'

import {
  getAppToken,
  getUserToken
} from '../../../../../src/server/common/helpers/access-token.js'
import {
  apiClient,
  ApiError
} from '../../../../../src/server/common/helpers/api-client.js'
import { wasUnauthorised } from
  '../../../../../src/server/common/helpers/api-error.js'
import {
  createCollector,
  runInScope
} from
  '../../../../../src/server/common/helpers/observability/call-collector.js'

vi.mock('../../../../../src/server/common/helpers/access-token.js', () => ({
  getUserToken: vi.fn(async () => 'user-token'),
  getAppToken: vi.fn(async () => 'app-token')
}))

const fetchMock = createFetchMock(vi)
fetchMock.enableMocks()

const signedIn = () => ({
  headers: {},
  yar: { get: () => ({ accessToken: 'session-access-token' }) }
})
const signedOut = () => ({ headers: {}, yar: { get: () => undefined } })

describe('calling the backend API', () => {
  beforeEach(() => {
    fetchMock.resetMocks()
  })

  test('waits past five seconds, aborts a pending call at thirty', async () => {
    vi.useFakeTimers()
    try {
      let signal
      fetchMock.mockResponseOnce(async (request) => {
        signal = request.signal
        await new Promise((resolve) => setTimeout(resolve, 30000))
        return JSON.stringify({})
      })
      const call = apiClient(signedIn()).get('/v1/admin/platform/releases')
      const rejected = expect(call).rejects.toMatchObject({
        statusCode: 502,
        code: 'upstream-unavailable'
      })

      await vi.advanceTimersByTimeAsync(29999)
      expect(signal.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(signal.aborted).toBe(true)
      await rejected
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  test('get() resolves with the parsed JSON body on success', async () => {
    fetchMock.mockResponseOnce(JSON.stringify({ items: [] }))

    const result = await apiClient(signedOut()).get('/v1/models')

    expect(result).toEqual({ items: [] })
  })

  test('put() sends no body when it is given none', async () => {
    fetchMock.mockResponseOnce(JSON.stringify({ user: {} }))

    await apiClient(signedIn()).put('/v1/users/me')

    const [, init] = fetchMock.mock.calls[0]
    expect(init.method).toBe('PUT')
    expect(init.body).toBeUndefined()
  })

  test(
    'put() sends a JSON body and the ' + 'Idempotency-Key header it is given',
    async () => {
      fetchMock.mockResponseOnce(JSON.stringify({ operation: { id: 'op-1' } }))

      await apiClient(signedIn()).put(
        '/v1/teams/flood/environments/infradev/limits',
        { tokensPerMinute: 2000, requestsPerMinute: 120 },
        { idempotencyKey: 'key-1' }
      )

      const [, init] = fetchMock.mock.calls[0]
      expect(init.method).toBe('PUT')
      expect(JSON.parse(init.body)).toEqual({
        tokensPerMinute: 2000,
        requestsPerMinute: 120
      })
      expect(fetchMock.requests()[0].headers.get('idempotency-key')).toBe(
        'key-1'
      )
    }
  )

  describe('who the call is for', () => {
    test(
      "sends the signed-in person's " + 'access token as a bearer token',
      async () => {
        fetchMock.mockResponseOnce(JSON.stringify({ items: [] }))
        const request = signedIn()

        await apiClient(request).get('/v1/credentials')

        expect(getUserToken).toHaveBeenCalledWith(request)
        expect(getAppToken).not.toHaveBeenCalled()
        expect(fetchMock.requests()[0].headers.get('authorization')).toBe(
          'Bearer user-token'
        )
      }
    )

    test(
      "sends the frontend's own app " + 'token before anyone has signed in',
      async () => {
        fetchMock.mockResponseOnce(JSON.stringify({ items: [] }))

        await apiClient(signedOut()).get('/v1/models')

        expect(getAppToken).toHaveBeenCalledTimes(1)
        expect(getUserToken).not.toHaveBeenCalled()
        expect(fetchMock.requests()[0].headers.get('authorization')).toBe(
          'Bearer app-token'
        )
      }
    )

    test(
      'never sends who the person is as a header, even if a caller ' +
        'still passes a user id',
      async () => {
        fetchMock.mockResponseOnce(JSON.stringify({}))

        await apiClient(signedIn()).get('/v1/credentials', { userId: 'user-1' })

        expect(fetchMock.requests()[0].headers.get('x-user-id')).toBeNull()
      }
    )

    test('does not call the backend when no token can be had', async () => {
      getUserToken.mockRejectedValueOnce(
        new ApiError({ statusCode: 401, code: 'token-refresh-failed' })
      )

      await expect(
        apiClient(signedIn()).get('/v1/credentials')
      ).rejects.toMatchObject({ statusCode: 401, code: 'token-refresh-failed' })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    test(
      'does not call the backend when ' + 'the frontend token cannot be had',
      async () => {
        getAppToken.mockRejectedValueOnce(
          new ApiError({ statusCode: 502, code: 'upstream-unavailable' })
        )

        await expect(
          apiClient(signedOut()).get('/v1/models')
        ).rejects.toMatchObject({ statusCode: 502 })
        expect(fetchMock).not.toHaveBeenCalled()
      }
    )

    test('works for a request with no session at all', async () => {
      fetchMock.mockResponseOnce(JSON.stringify({}))

      await apiClient({ headers: {} }).get('/v1/models')

      expect(fetchMock.requests()[0].headers.get('authorization')).toBe(
        'Bearer app-token'
      )
    })

    test(
      'never falls back to the app identity for a person who is signed ' +
        'in but has no tokens (a session from before tokens were kept)',
      async () => {
        getUserToken.mockRejectedValueOnce(
          new ApiError({ statusCode: 401, code: 'not-signed-in' })
        )
        const request = {
          headers: {},
          yar: { get: (key) => (key === 'user' ? { id: 'user-1' } : undefined) }
        }

        await expect(
          apiClient(request).get('/v1/credentials')
        ).rejects.toMatchObject({ statusCode: 401 })

        expect(getUserToken).toHaveBeenCalledWith(request)
        expect(getAppToken).not.toHaveBeenCalled()
        expect(fetchMock).not.toHaveBeenCalled()
      }
    )
  })

  describe('noting that the session is no good', () => {
    const withApp = (request) => ({ ...request, app: {} })

    test(
      'notes it on the request when no token can be had for a ' +
        'signed-in person',
      async () => {
        getUserToken.mockRejectedValueOnce(
          new ApiError({ statusCode: 401, code: 'token-refresh-failed' })
        )
        const request = withApp(signedIn())

        await apiClient(request)
          .get('/v1/credentials')
          .catch(() => {})

        expect(wasUnauthorised(request)).toBe(true)
      }
    )

    test('notes it on the request when the backend answers 401', async () => {
      fetchMock.mockResponseOnce(JSON.stringify({ code: 'invalid-token' }), {
        status: 401
      })
      const request = withApp(signedIn())

      await apiClient(request)
        .get('/v1/credentials')
        .catch(() => {})

      expect(wasUnauthorised(request)).toBe(true)
    })

    test.each([403, 404, 500])('does not note it for a %s', async (status) => {
      fetchMock.mockResponseOnce(JSON.stringify({ code: 'x' }), { status })
      const request = withApp(signedIn())

      await apiClient(request)
        .get('/v1/credentials')
        .catch(() => {})

      expect(wasUnauthorised(request)).toBe(false)
    })

    test(
      'does not note it when the frontend token cannot be had (502, ' +
        'not a refused session)',
      async () => {
        getAppToken.mockRejectedValueOnce(
          new ApiError({ statusCode: 502, code: 'upstream-unavailable' })
        )
        const request = withApp(signedOut())

        await apiClient(request)
          .get('/v1/models')
          .catch(() => {})

        expect(wasUnauthorised(request)).toBe(false)
      }
    )
  })

  test('forwards the CDP tracing header', async () => {
    fetchMock.mockResponseOnce(JSON.stringify({}))

    await apiClient({
      ...signedOut(),
      headers: { 'x-cdp-request-id': 'trace-1' }
    }).get('/v1/models')

    expect(fetchMock.requests()[0].headers.get('x-cdp-request-id')).toBe(
      'trace-1'
    )
  })

  test(
    'post() throws an ApiError with the backend code on a non-2xx ' +
      'response',
    async () => {
      fetchMock.mockResponseOnce(
        JSON.stringify({
          message: 'Model is not eligible',
          code: 'model-not-eligible'
        }),
        { status: 400 }
      )

      await expect(
        apiClient(signedIn()).post('/v1/credentials', { modelSlug: 'x' })
      ).rejects.toMatchObject({
        name: 'ApiError',
        statusCode: 400,
        code: 'model-not-eligible'
      })
    }
  )

  test(
    'an invalid-token answer is an ApiError the error handler can send ' +
      'to sign in',
    async () => {
      fetchMock.mockResponseOnce(
        JSON.stringify({ code: 'invalid-token', message: 'Unauthorized' }),
        { status: 401 }
      )

      await expect(
        apiClient(signedIn()).get('/v1/credentials')
      ).rejects.toMatchObject({ statusCode: 401, code: 'invalid-token' })
    }
  )

  test(
    'post() carries extra backend error fields (e.g. existingId) onto ' +
      'the ApiError',
    async () => {
      fetchMock.mockResponseOnce(
        JSON.stringify({
          message: 'A deployment already exists',
          code: 'deployment-exists',
          existingId: 'deployment-1'
        }),
        { status: 409 }
      )

      await expect(
        apiClient(signedIn()).post('/v1/teams/team-1/deployments', {
          modelSlug: 'x'
        })
      ).rejects.toMatchObject({
        code: 'deployment-exists',
        existingId: 'deployment-1'
      })
    }
  )

  test('throws an ApiError when the network request itself fails', async () => {
    fetchMock.mockRejectOnce(new Error('network down'))

    await expect(
      apiClient(signedOut()).get('/v1/models')
    ).rejects.toBeInstanceOf(ApiError)
  })

  describe('timing each call', () => {
    // The call lines go through the server's logger (with `child` as pino has
    // it), never the request's own; `logger` is the same mock so the tests can
    // read the lines from `request.logger`.
    const withLogger = (request = signedIn()) => {
      const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() }
      logger.child = vi.fn(() => logger)

      return {
        ...request,
        logger,
        info: { id: 'a-request-id' },
        server: { logger }
      }
    }
    const lines = (logger) =>
      ['debug', 'info', 'warn'].flatMap((level) =>
        logger[level].mock.calls.map(([line, message]) => ({
          level,
          line,
          message
        }))
      )

    test.each([
      ['get', 'GET'],
      ['patch', 'PATCH'],
      ['put', 'PUT'],
      ['del', 'DELETE']
    ])('writes one debug line named for %s()', async (call, method) => {
      fetchMock.mockResponseOnce(JSON.stringify({}))
      const request = withLogger()

      await apiClient(request)[call]('/v1/credentials')

      const [only, ...others] = lines(request.logger)
      expect(others).toEqual([])
      expect(only.level).toBe('debug')
      expect(only.line.event).toMatchObject({
        action: `backend.${method.toLowerCase()}`,
        outcome: 'success'
      })
      expect(only.line.http.response.status_code).toBe(200)
      expect(Number.isInteger(only.line.event.duration)).toBe(true)
    })

    test('names a post() backend.post', async () => {
      fetchMock.mockResponseOnce(JSON.stringify({}))
      const request = withLogger()

      await apiClient(request).post('/v1/credentials', {})

      expect(lines(request.logger)[0].line.event.action).toBe('backend.post')
    })

    test.each([400, 403, 404, 409, 422])(
      'counts a %i answer as the backend\'s answer, not a failure',
      async (status) => {
        fetchMock.mockResponseOnce(JSON.stringify({ code: 'x' }), { status })
        const request = withLogger()

        await apiClient(request).get('/v1/credentials').catch(() => {})

        const [only] = lines(request.logger)
        expect(only.level).toBe('debug')
        expect(only.line.event.outcome).toBe('success')
        expect(only.line.http.response.status_code).toBe(status)
      }
    )

    test.each([401, 500, 503])(
      'writes a warn line for a %i answer and still throws the ApiError',
      async (status) => {
        fetchMock.mockResponseOnce(JSON.stringify({ code: 'x' }), { status })
        const request = withLogger()

        await expect(
          apiClient(request).get('/v1/credentials')
        ).rejects.toMatchObject({ name: 'ApiError', statusCode: status })

        const [only] = lines(request.logger)
        expect(only.level).toBe('warn')
        expect(only.line.event).toMatchObject({
          action: 'backend.get',
          outcome: 'failure',
          reason: 'http_error'
        })
        expect(only.line.http.response.status_code).toBe(status)
      }
    )

    test('warns on a network failure and still gives a 502', async () => {
      // As undici fails: a TypeError whose cause carries the system's code.
      fetchMock.mockRejectOnce(
        new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })
      )
      const request = withLogger()

      await expect(
        apiClient(request).get('/v1/credentials')
      ).rejects.toMatchObject({ statusCode: 502, code: 'upstream-unavailable' })

      const [only] = lines(request.logger)
      expect(only.level).toBe('warn')
      expect(only.line.event).toMatchObject({
        outcome: 'failure',
        reason: 'network'
      })
      expect(only.line.http).toBeUndefined()
    })

    test('ends a call that outlasts the timeout as a timeout', async () => {
      vi.useFakeTimers()
      try {
        fetchMock.mockResponseOnce(async (request) => {
          await new Promise((resolve, reject) => {
            request.signal.addEventListener('abort', () =>
              reject(request.signal.reason)
            )
          })
        })
        const request = withLogger()
        const rejected = expect(
          apiClient(request).get('/v1/credentials')
        ).rejects.toMatchObject({ statusCode: 502 })

        await vi.advanceTimersByTimeAsync(30000)
        await rejected

        expect(lines(request.logger)[0].line.event).toMatchObject({
          outcome: 'failure',
          reason: 'timeout'
        })
        // The DOMException's legacy numeric code (23) is not logged.
        expect(lines(request.logger)[0].line.error).toEqual({
          type: 'TimeoutError'
        })
      } finally {
        vi.useRealTimers()
      }
    })

    test('writes no line when no token can be had', async () => {
      getUserToken.mockRejectedValueOnce(
        new ApiError({ statusCode: 401, code: 'token-refresh-failed' })
      )
      const request = withLogger()

      await apiClient(request).get('/v1/credentials').catch(() => {})

      expect(lines(request.logger)).toEqual([])
    })

    test('never logs a path, query, body, token or message', async () => {
      fetchMock.mockResponseOnce(
        JSON.stringify({ code: 'x', message: 'Jo Bloggs is not allowed' }),
        { status: 500 }
      )
      const request = withLogger()

      await apiClient(request)
        .post('/v1/teams/flood-team/members?search=jo', {
          person: 'jo@example.com'
        })
        .catch(() => {})

      const logged = JSON.stringify(lines(request.logger))
      for (const secret of [
        'flood-team',
        'search=jo',
        'jo@example.com',
        'user-token',
        'Bearer',
        'Jo Bloggs',
        '/v1'
      ]) {
        expect(logged).not.toContain(secret)
      }
    })

    test('logs through a logger of the request id only', async () => {
      fetchMock.mockResponseOnce(JSON.stringify({}))
      const request = withLogger()
      // What hapi-pino gives the request: its URL and query are bound to it.
      const own = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() }

      await apiClient({ ...request, logger: own }).get('/v1/credentials')

      expect(request.server.logger.child).toHaveBeenCalledWith({
        req: { id: 'a-request-id' }
      })
      expect(lines(request.server.logger)).toHaveLength(1)
      expect(lines(own)).toEqual([])
    })

    test('works for a request that has no logger', async () => {
      fetchMock.mockResponseOnce(JSON.stringify({ ok: true }))

      await expect(
        apiClient(signedIn()).get('/v1/credentials')
      ).resolves.toEqual({ ok: true })
    })

    test('reports each call to the request scope for the summary', async () => {
      fetchMock.mockResponseOnce(JSON.stringify({}))
      fetchMock.mockResponseOnce(JSON.stringify({}))
      const collector = createCollector()

      await runInScope(collector, async () => {
        await apiClient(signedIn()).get('/v1/credentials')
        await apiClient(signedIn()).get('/v1/models')
      })

      expect(collector.summary().message).toMatch(
        /^Request summary: backend 2 calls \d+ ms$/
      )
    })
  })
})
