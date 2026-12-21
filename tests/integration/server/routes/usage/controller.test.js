import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi, reply } from '../../../../fixtures/api-mock.js'
import { TEAM_PATH } from '../../../../fixtures/environments-helpers.js'
import {
  signInViaOidc,
  cookieHeader
} from '../../../../fixtures/oidc-session-helpers.js'
import { teamWithMembers } from '../../../../fixtures/team-connect-helpers.js'

vi.mock('../../../../../src/server/common/helpers/oidc-client.js', () => ({
  getOidcConfig: vi.fn().mockResolvedValue('fake-oidc-config')
}))

vi.mock('openid-client', () => ({
  randomPKCECodeVerifier: vi.fn(() => 'verifier'),
  calculatePKCECodeChallenge: vi.fn(async () => 'challenge'),
  randomState: vi.fn(() => 'state-123'),
  randomNonce: vi.fn(() => 'nonce-123'),
  buildAuthorizationUrl: vi.fn(
    () =>
      new URL(
        'https://login.microsoftonline.com/tenant/oauth2/v2.0/authorize?state=state-123'
      )
  ),
  authorizationCodeGrant: vi.fn(async () => ({
    access_token: 'user-access-token',
    refresh_token: 'user-refresh-token',
    expires_in: 3600,
    claims: () => ({
      preferred_username: 'test.user@defra.gov.uk',
      email: 'test.user@defra.gov.uk',
      name: 'Test User'
    })
  }))
}))

const fetchMock = createFetchMock(vi)
fetchMock.enableMocks()

const SLUG = 'flood-risk-team'
const OVERVIEW_PATH = `${TEAM_PATH}/usage`

// The team-wide overview the costs export still reads (an open item: it is
// not yet part of the team's one Usage page, see the C2 build notes).
function overview (overrides = {}) {
  return {
    teamId: 'team-1',
    teamName: 'Flood Risk Team',
    teamSlug: SLUG,
    source: 'log-analytics',
    costBasis: { estimate: true, currency: 'USD', priceVersion: 'v1' },
    carbonBasis: { enabled: false },
    month: { key: '2026-11', daysElapsed: 23, daysInMonth: 30 },
    months: [],
    current: {
      totals: { requests: 17, tokens: 439_100_000, cost: 250 },
      forecast: { tokens: 0, cost: null, carbonKg: null },
      byEnvironment: [],
      byModel: [
        {
          modelSlug: 'gpt-4o',
          requests: 14,
          promptTokens: 300_000_000,
          completionTokens: 30_000_000,
          tokens: 330_000_000,
          cost: 200
        },
        {
          modelSlug: 'mystery',
          requests: 3,
          promptTokens: 100_000_000,
          completionTokens: 9_100_000,
          tokens: 109_100_000,
          cost: 50
        }
      ],
      byDay: []
    },
    unavailable: [],
    unpricedModels: [],
    attention: [],
    ...overrides
  }
}

describe('the usage section', () => {
  let server
  let cookies

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  beforeEach(async () => {
    fetchMock.resetMocks()
    cookies = await signInViaOidc(server, fetchMock)
    fetchMock.resetMocks()
  })

  function backend (routes = {}, role = 'user') {
    mockApi(fetchMock, {
      [`GET ${TEAM_PATH}`]: teamWithMembers(role),
      [`GET ${OVERVIEW_PATH}`]: overview(),
      ...routes
    })
  }

  function get (url) {
    return server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(cookies) }
    })
  }

  describe('the old Usage chooser (no team in the address)', () => {
    test('opens the first team when none has been looked at', async () => {
      backend({
        'GET /v1/teams': {
          items: [
            { slug: 'a-team', name: 'A Team' },
            { slug: SLUG, name: 'Flood Risk Team' }
          ]
        }
      })

      const response = await get('/usage')

      expect(response.statusCode).toBe(statusCodes.movedPermanently)
      expect(response.headers.location).toBe('/teams/a-team/usage')
    })

    test('opens the team chosen in the drop-down', async () => {
      backend({
        'GET /v1/teams': {
          items: [
            { slug: 'a-team', name: 'A Team' },
            { slug: 'b-team', name: 'B Team' }
          ]
        }
      })

      const response = await get('/usage?team=b-team')

      expect(response.headers.location).toBe('/teams/b-team/usage')
    })

    test('ignores a team that is not the person’s', async () => {
      backend({
        'GET /v1/teams': { items: [{ slug: 'a-team', name: 'A Team' }] }
      })

      const response = await get('/usage?team=someone-elses')

      expect(response.headers.location).toBe('/teams/a-team/usage')
    })

    test(
      'says so when the person is in no team, and points to Your keys',
      async () => {
        backend({ 'GET /v1/teams': { items: [] } })

        const $ = load((await get('/usage')).result)

        expect($('[data-testid="usage-no-teams"]').text()).toContain(
          'not a member of a team'
        )
        expect($('[data-testid="usage-no-teams"] a').attr('href')).toBe(
          '/keys'
        )
      }
    )

    test(
      'says usage is not available just now when the person’s teams ' +
        'cannot be read',
      async () => {
        backend({
          'GET /v1/teams': reply(502, { code: 'upstream-unavailable' })
        })

        const response = await get('/usage')
        const $ = load(response.result)

        expect(response.statusCode).toBe(statusCodes.serviceUnavailable)
        expect($('h1').text()).toContain('not available just now')
      }
    )

    test(
      'is a fault, not a page, for a reason the page cannot explain',
      async () => {
        backend({ 'GET /v1/teams': reply(403, { code: 'forbidden' }) })

        expect((await get('/usage')).statusCode).toBe(
          statusCodes.internalServerError
        )
      }
    )
  })

  describe(
    'the old Overview, Costs and Carbon pages move to one Usage page',
    () => {
      test.each([
        [`/usage/${SLUG}`, `/teams/${SLUG}/usage`],
        [`/usage/${SLUG}/costs`, `/teams/${SLUG}/usage`],
        [`/usage/${SLUG}/carbon`, `/teams/${SLUG}/usage`],
        [`/usage/${SLUG}?x=1`, `/teams/${SLUG}/usage?x=1`],
        [`/usage/${SLUG}/costs?days=7`, `/teams/${SLUG}/usage?days=7`]
      ])('%s goes to %s', async (from, to) => {
        const response = await get(from)

        expect(response.statusCode).toBe(statusCodes.movedPermanently)
        expect(response.headers.location).toBe(to)
      })

      test(
        'says nothing about the team: no backend read is made',
        async () => {
          await get(`/usage/${SLUG}`)
          await get(`/usage/${SLUG}/costs`)
          await get(`/usage/${SLUG}/carbon`)

          expect(fetchMock).not.toHaveBeenCalled()
        }
      )
    }
  )

  describe('the costs export (not yet part of the one Usage page)', () => {
    test(
      'gives an admin a CSV of the month, one row for each model',
      async () => {
        backend({}, 'admin')

        const response = await get(`/usage/${SLUG}/costs.csv`)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(response.headers['content-type']).toContain('text/csv')
        expect(response.headers['content-disposition']).toContain(
          'costs-2026-11.csv'
        )
        expect(response.headers['cache-control']).toBe('no-store')
        expect(response.result.split('\r\n')).toEqual([
          'Month,Model,Requests,Input tokens,Output tokens,' +
            'Estimated cost (USD)',
          '2026-11,gpt-4o,14,300000000,30000000,200.00',
          '2026-11,mystery,3,100000000,9100000,50.00',
          ''
        ])
      }
    )

    test(
      'refuses a member who is not an admin, and reads no usage',
      async () => {
        backend({}, 'user')

        const response = await get(`/usage/${SLUG}/costs.csv`)

        expect(response.statusCode).toBe(statusCodes.forbidden)
        expect(
          fetchMock.mock.calls.some(([request]) =>
            String(request.url ?? request).includes('/usage')
          )
        ).toBe(false)
      }
    )

    test(
      'quotes a model name a spreadsheet might read as a formula',
      async () => {
        const base = overview()

        backend(
          {
            [`GET ${OVERVIEW_PATH}`]: overview({
              current: {
                ...base.current,
                byModel: [
                  { ...base.current.byModel[0], modelSlug: '=HYPERLINK("x")' }
                ]
              }
            })
          },
          'admin'
        )

        const { result } = await get(`/usage/${SLUG}/costs.csv`)

        expect(result).toContain('"\'=HYPERLINK(""x"")"')
      }
    )

    test.each([
      [
        'is the same 404 for a team that is not the person’s',
        reply(404, { code: 'not-a-member' }),
        statusCodes.notFound
      ],
      [
        'says usage is not available just now when the backend fails',
        reply(502, { code: 'upstream-unavailable' }),
        statusCodes.serviceUnavailable
      ]
    ])('the costs export %s', async (_name, answer, status) => {
      backend({ [`GET ${OVERVIEW_PATH}`]: answer }, 'admin')

      expect((await get(`/usage/${SLUG}/costs.csv`)).statusCode).toBe(status)
    })

    test('the costs export is a fault when the backend refuses', async () => {
      backend({ [`GET ${OVERVIEW_PATH}`]: reply(403, {}) }, 'admin')

      expect((await get(`/usage/${SLUG}/costs.csv`)).statusCode).toBe(
        statusCodes.internalServerError
      )
    })
  })
})
