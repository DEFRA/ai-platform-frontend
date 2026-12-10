import createFetchMock from 'vitest-fetch-mock'

import { ApiError } from
  '../../../../../src/server/common/helpers/api-client.js'
import {
  getLimits,
  getResearchDays,
  resetLimitsCache
} from '../../../../../src/server/common/helpers/limits.js'
import { limitsFixture } from '../../../../fixtures/limits.js'

// The test setup replaces getLimits for every other file.
vi.unmock('../../../../../src/server/common/helpers/limits.js')

vi.mock('../../../../../src/server/common/helpers/access-token.js', () => ({
  getUserToken: vi.fn(async () => 'user-token'),
  getAppToken: vi.fn(async () => 'app-token')
}))

const fetchMock = createFetchMock(vi)
fetchMock.enableMocks()

const request = { headers: {}, yar: { get: () => ({ accessToken: 'token' }) } }

describe('getting the limits', () => {
  beforeEach(() => {
    fetchMock.resetMocks()
    resetLimitsCache()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('reads GET /v1/limits from the backend', async () => {
    fetchMock.mockResponseOnce(JSON.stringify(limitsFixture))

    expect(await getLimits(request)).toEqual(limitsFixture)
    expect(fetchMock.requests()[0].url).toMatch(/\/v1\/limits$/)
  })

  test('answers from memory while the cache lasts', async () => {
    fetchMock.mockResponseOnce(JSON.stringify(limitsFixture))

    await getLimits(request)
    vi.advanceTimersByTime(59_000)
    await getLimits(request)

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('reads again once the cache has expired', async () => {
    fetchMock.mockResponseOnce(JSON.stringify(limitsFixture))
    fetchMock.mockResponseOnce(
      JSON.stringify({ ...limitsFixture, reasonMax: 10 })
    )

    await getLimits(request)
    vi.advanceTimersByTime(60_001)
    const again = await getLimits(request)

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(again.reasonMax).toBe(10)
  })

  test(
    'lets the ApiError through and ' + 'caches nothing when the read fails',
    async () => {
      fetchMock.mockResponseOnce(
        JSON.stringify({ code: 'unavailable', message: 'Down' }),
        { status: 503 }
      )
      fetchMock.mockResponseOnce(JSON.stringify(limitsFixture))

      await expect(getLimits(request)).rejects.toBeInstanceOf(ApiError)
      expect(await getLimits(request)).toEqual(limitsFixture)
    }
  )
})

describe('getting the research days', () => {
  const signedOut = { headers: {}, yar: { get: () => undefined } }

  beforeEach(() => {
    fetchMock.resetMocks()
    resetLimitsCache()
  })

  test(
    'reads GET /v1/limits/research with the app-only token when signed ' +
      'out, and nothing else of the limits',
    async () => {
      fetchMock.mockResponseOnce(JSON.stringify({ credentialDays: 7 }))

      expect(await getResearchDays(signedOut)).toBe(7)
      expect(fetchMock.requests()[0].url).toMatch(/\/v1\/limits\/research$/)
      expect(fetchMock.requests()[0].headers.get('authorization')).toBe(
        'Bearer app-token'
      )
    }
  )

  test('is kept apart from the full limits in memory', async () => {
    fetchMock.mockResponseOnce(JSON.stringify({ credentialDays: 7 }))
    fetchMock.mockResponseOnce(JSON.stringify(limitsFixture))

    await getResearchDays(signedOut)
    await getLimits(request)
    await getResearchDays(signedOut)

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  test('lets the ApiError through when the backend is down', async () => {
    fetchMock.mockResponseOnce(
      JSON.stringify({ code: 'unavailable', message: 'Down' }),
      { status: 503 }
    )

    await expect(getResearchDays(signedOut)).rejects.toBeInstanceOf(ApiError)
  })
})
