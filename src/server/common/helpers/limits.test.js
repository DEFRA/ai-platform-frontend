import createFetchMock from 'vitest-fetch-mock'

import { limitsFixture } from '#/test-helpers/limits.js'
import { ApiError } from './api-client.js'
import { getLimits, resetLimitsCache } from './limits.js'

// The test setup replaces getLimits for every other file.
vi.unmock('#/server/common/helpers/limits.js')

vi.mock('./access-token.js', () => ({
  getUserToken: vi.fn(async () => 'user-token'),
  getAppToken: vi.fn(async () => 'app-token')
}))

const fetchMock = createFetchMock(vi)
fetchMock.enableMocks()

const request = { headers: {}, yar: { get: () => ({ accessToken: 'token' }) } }

describe('#getLimits', () => {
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

  test('lets the ApiError through and caches nothing when the read fails', async () => {
    fetchMock.mockResponseOnce(
      JSON.stringify({ code: 'unavailable', message: 'Down' }),
      { status: 503 }
    )
    fetchMock.mockResponseOnce(JSON.stringify(limitsFixture))

    await expect(getLimits(request)).rejects.toBeInstanceOf(ApiError)
    expect(await getLimits(request)).toEqual(limitsFixture)
  })
})
