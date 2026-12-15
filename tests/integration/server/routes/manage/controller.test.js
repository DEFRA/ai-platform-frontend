import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { formatDate } from
  '../../../../../src/config/nunjucks/filters/format-date.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi, reply } from '../../../../fixtures/api-mock.js'
import {
  signInViaOidc,
  mergeCookies,
  cookieHeader
} from '../../../../fixtures/oidc-session-helpers.js'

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

const sampleModel = {
  slug: 'gpt-4o',
  displayName: 'GPT-4o',
  provider: 'openai'
}

const sampleCredential = {
  _id: 'cred-1',
  modelSlug: 'gpt-4o',
  status: 'active',
  keyHint: 'ab12',
  expiresAt: '2026-09-23T00:00:00.000Z',
  renewalCount: 0,
  renewalsRemaining: 3
}

async function signIn (server) {
  return signInViaOidc(server, fetchMock)
}

describe('the manage page', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  beforeEach(() => {
    fetchMock.resetMocks()
  })

  test('GET /manage redirects to /sign-in when signed out', async () => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: '/manage'
    })

    expect(statusCode).toBe(302)
    expect(headers.location).toBe('/sign-in?returnTo=%2Fmanage')
  })

  describe('GET /manage (Personal access)', () => {
    const DAY_MS = 24 * 60 * 60 * 1000
    const HOUR_MS = 60 * 60 * 1000
    const NOW = new Date('2026-10-22T12:00:00.000Z')

    // Only Date is frozen, so the sign-in and request timers stay real and
    // the day counts cannot change under the test (even near midnight).
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    function inDays (days) {
      return new Date(NOW.getTime() + days * DAY_MS).toISOString()
    }

    function longDate (iso) {
      return formatDate(iso)
    }

    function ownKey (overrides = {}) {
      return {
        ...sampleCredential,
        tier: 'research',
        expiresAt: inDays(5),
        ...overrides
      }
    }

    async function getManage (
      items,
      models = [sampleModel],
      url = '/manage',
      renewalCap = 3
    ) {
      const cookies = await signIn(server)

      fetchMock.resetMocks()
      fetchMock.mockResponseOnce(JSON.stringify({ items, renewalCap }))
      fetchMock.mockResponseOnce(JSON.stringify({ items: models }))

      const response = await server.inject({
        method: 'GET',
        url,
        headers: { cookie: cookieHeader(cookies) }
      })

      return { ...response, $: load(response.result) }
    }

    test(
      'shows the renewal cap the backend ' + 'returns, not a copy of its own',
      async () => {
        const { $ } = await getManage([ownKey()], [sampleModel], '/manage', 5)

        expect($('[data-testid="access-lead"]').text().trim()).toBe(
          'Keys for trying models on your own. A key works for 7 days, ' +
            'and you can renew it up to 5 times.'
        )
      }
    )

    test('redirects to /sign-in when signed out', async () => {
      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url: '/manage'
      })

      expect(statusCode).toBe(302)
      expect(headers.location).toBe('/sign-in?returnTo=%2Fmanage')
    })

    test(
      'has the heading and lead, with the days and renewals the ' +
        'platform allows',
      async () => {
        const { $, statusCode } = await getManage([ownKey()])

        expect(statusCode).toBe(statusCodes.ok)
        expect($('h1').text().trim()).toBe('Personal access')
        expect($('[data-testid="access-lead"]').text().trim()).toBe(
          'Keys for trying models on your own. A key works for 7 days, ' +
            'and you can renew it up to 3 times.'
        )
      }
    )

    test(
      'for a person with only their own key: the model, the date and ' +
        'days left, and View, Renew and Revoke, with no tag',
      async () => {
        const expiresAt = inDays(5)
        const { $ } = await getManage([ownKey({ expiresAt })])
        const rows = $('[data-testid="keys-table-row"]')

        expect($('th[scope="col"]').first().text()).toBe('Model')
        expect($('th[scope="col"]').eq(1).text()).toBe('Expires')
        expect(rows).toHaveLength(1)
        expect(rows.find('td').eq(0).text().trim()).toBe('GPT-4o')
        expect(rows.find('td').eq(1).text().trim()).toBe(
          `${longDate(expiresAt)}, in 5 days`
        )
        expect(rows.find('[data-testid="key-renewed-hint"]')).toHaveLength(0)
        expect(rows.find('.govuk-tag')).toHaveLength(0)
        expect(
          rows.find('[data-testid="credential-action-view"]').attr('href')
        ).toBe('/manage/credentials/cred-1')
        expect(
          rows.find('[data-testid="credential-action-renew"]')
        ).toHaveLength(1)
        expect(
          rows.find('[data-testid="credential-action-revoke"]')
        ).toHaveLength(1)
      }
    )

    test(
      'says "in 1 day" and "today" ' + 'at the end of the key’s life',
      async () => {
        const { $ } = await getManage([
          ownKey({ _id: 'cred-1', expiresAt: inDays(1) }),
          ownKey({
            _id: 'cred-2',
            expiresAt: new Date(NOW.getTime() + HOUR_MS).toISOString()
          })
        ])
        const cells = $('[data-testid="keys-table-row"]').find(
          'td:nth-child(2)'
        )

        expect(cells.eq(0).text()).toContain(', in 1 day')
        expect(cells.eq(0).text()).not.toContain('days')
        expect(cells.eq(1).text()).toContain(', today')
      }
    )

    test(
      'hints "Renewed once" and "Renewed {n} times" when a key has ' +
        'been renewed',
      async () => {
        const { $ } = await getManage([
          ownKey({ _id: 'cred-1', renewalCount: 1, renewalsRemaining: 2 }),
          ownKey({ _id: 'cred-2', renewalCount: 2, renewalsRemaining: 1 })
        ])
        const hints = $('[data-testid="key-renewed-hint"]')

        expect(hints.eq(0).text()).toBe('Renewed once')
        expect(hints.eq(1).text()).toBe('Renewed 2 times')
      }
    )

    test(
      'an expired key says when it expired, and can still be renewed ' +
        'while renewals remain',
      async () => {
        const expiresAt = inDays(-2)
        const { $ } = await getManage([
          ownKey({
            status: 'expired',
            expiresAt,
            renewalCount: 1,
            renewalsRemaining: 2
          })
        ])
        const row = $('[data-testid="keys-table-row"]')

        expect(row.find('td').eq(1).text()).toContain(
          `Expired on ${longDate(expiresAt)}`
        )
        expect(row.find('td').eq(1).text()).not.toContain(' in ')
        expect(row.find('[data-testid="key-renewed-hint"]').text()).toBe(
          'Renewed once'
        )
        expect(
          row.find('[data-testid="credential-action-renew"]')
        ).toHaveLength(1)
        expect(row.find('[data-testid="key-get-new"]')).toHaveLength(0)
        expect(row.find('.govuk-tag')).toHaveLength(0)
      }
    )

    test(
      'an expired key renewed as often as allowed says so, and offers ' +
        '"Get a new key" instead of any other action',
      async () => {
        const { $ } = await getManage([
          ownKey({
            status: 'expired',
            expiresAt: inDays(-1),
            renewalCount: 3,
            renewalsRemaining: 0
          })
        ])
        const row = $('[data-testid="keys-table-row"]')

        expect(row.find('[data-testid="key-renewed-hint"]').text()).toBe(
          'Renewed 3 times, so it cannot be renewed again'
        )
        expect(row.find('[data-testid="key-get-new"]').attr('href')).toBe(
          '/connect/shared/start?modelSlug=gpt-4o'
        )
        expect(row.find('[data-testid="credential-actions"]')).toHaveLength(0)
        expect(
          row.find('td').last().hasClass('govuk-table__cell--numeric')
        ).toBe(true)
        expect(
          row
            .find('[data-testid="key-renewed-hint"]')
            .hasClass('app-table-hint')
        ).toBe(true)
      }
    )

    test(
      'an active key with no renewals left shows no Renew, and no ' +
        '“cannot be renewed again” hint',
      async () => {
        const { $ } = await getManage([
          ownKey({ renewalCount: 3, renewalsRemaining: 0 })
        ])
        const row = $('[data-testid="keys-table-row"]')

        expect(
          row.find('[data-testid="credential-action-renew"]')
        ).toHaveLength(0)
        expect(
          row.find('[data-testid="credential-action-revoke"]')
        ).toHaveLength(1)
        expect(row.find('[data-testid="key-renewed-hint"]').text()).toBe(
          'Renewed 3 times'
        )
      }
    )

    test(
      'links to try another model on their own, and to Teams in an ' + 'inset',
      async () => {
        const { $ } = await getManage([ownKey()])

        expect($('[data-testid="access-try-another"]').attr('href')).toBe(
          '/connect/shared/start'
        )
        expect($('[data-testid="access-try-another"]').text()).toBe(
          'Try another model on your own'
        )
        expect($('[data-testid="access-teams-inset"]').text()).toContain(
          'Your teams’ models and client secrets are on each team’s page.'
        )
        expect($('[data-testid="access-go-to-teams"]').attr('href')).toBe(
          '/teams'
        )
        expect($('[data-testid="access-go-to-teams"]').text()).toBe(
          'Go to Teams'
        )
      }
    )

    test(
      'shows no key yet, still with both links, when there is nothing ' +
        'to list',
      async () => {
        const { $, statusCode } = await getManage([])

        expect(statusCode).toBe(statusCodes.ok)
        expect($('[data-testid="keys-empty"]').text()).toBe(
          'You do not have a key yet.'
        )
        expect($('[data-testid="keys-table"]')).toHaveLength(0)
        expect($('[data-testid="access-try-another"]')).toHaveLength(1)
        expect($('[data-testid="access-go-to-teams"]')).toHaveLength(1)
      }
    )

    test(
      'lists the keys 10 to a page, with the pagination keeping the ' +
        'key chosen',
      async () => {
        const { $ } = await getManage(
          Array.from({ length: 12 }, (_, index) =>
            ownKey({ _id: `cred-${index + 1}` })
          )
        )

        expect($('[data-testid="keys-table-row"]')).toHaveLength(10)
        expect($('[data-testid="table-pagination-summary"]').text()).toBe(
          'Showing 1 to 10 of 12 keys'
        )
        expect($('.govuk-pagination__next a').attr('href')).toBe(
          '/manage?key=cred-1&page=2'
        )
      }
    )

    test(
      'shows the rest of the keys on the second page, still with the ' +
        'usage of the key chosen',
      async () => {
        const { $ } = await getManage(
          Array.from({ length: 12 }, (_, index) =>
            ownKey({ _id: `cred-${index + 1}` })
          ),
          [sampleModel],
          '/manage?page=2&days=30'
        )

        expect($('[data-testid="keys-table-row"]')).toHaveLength(2)
        expect($('[data-testid="table-pagination-summary"]').text()).toBe(
          'Showing 11 to 12 of 12 keys'
        )
        expect($('.govuk-pagination__prev a').attr('href')).toBe(
          '/manage?key=cred-1&days=30&page=1'
        )
        expect($('[data-testid="filter-bar"] input[name="page"]').val()).toBe(
          '2'
        )
        expect($('[data-testid="key-usage-period"]').text()).toContain(
          'the last 30 days'
        )
      }
    )

    test('shows no pagination when every key fits on one page', async () => {
      const { $ } = await getManage([ownKey()])

      expect($('[data-testid="table-pagination-summary"]')).toHaveLength(0)
    })

    test(
      'hides failed, pending and revoked keys, which were never or are ' +
        'no longer usable',
      async () => {
        const { $ } = await getManage([
          ownKey({ _id: 'cred-failed-1', status: 'failed' }),
          ownKey({ _id: 'cred-failed-2', status: 'failed' }),
          ownKey({ _id: 'cred-pending', status: 'pending' }),
          ownKey({ _id: 'cred-revoked', status: 'revoked' })
        ])

        expect($('[data-testid="keys-table-row"]')).toHaveLength(0)
        expect($('[data-testid="keys-empty"]')).toHaveLength(1)
      }
    )

    test.each([
      ['a team member', 'member'],
      ['a team admin', 'admin']
    ])(
      'for %s, shows only their own key: no team row, no team model, ' +
        'no client secret, and no team lookup',
      async (_who, role) => {
        const { $, result } = await getManage([
          ownKey(),
          {
            ...sampleCredential,
            _id: `cred-team-${role}`,
            teamId: 'team-1',
            tier: 'team',
            credentialType: 'oauth',
            allowedDeployments: ['gpt-4o'],
            expiresAt: null
          }
        ])

        expect($('[data-testid="keys-table-row"]')).toHaveLength(1)
        expect(result).not.toContain(`cred-team-${role}`)
        expect(result).not.toContain('/rotate')
        expect(result).not.toContain('Your models')
        expect(result).not.toContain('Your teams</h2>')
        expect(result).not.toContain('Flood Risk Team')
        expect(result).not.toContain('Manage in')
        expect(result).not.toContain('http-equiv="refresh"')
        expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
          expect.stringContaining('/v1/credentials'),
          expect.stringContaining('/v1/models'),
          expect.stringContaining('/v1/credentials/cred-1/usage?days=7')
        ])
      }
    )

    test(
      'says there is no key when the only credential is a team client ' +
        'secret',
      async () => {
        const { $ } = await getManage([
          {
            ...sampleCredential,
            teamId: 'team-3',
            tier: 'team',
            allowedDeployments: ['gpt-4o']
          }
        ])

        expect($('[data-testid="keys-empty"]')).toHaveLength(1)
        expect($('[data-testid="keys-table-row"]')).toHaveLength(0)
      }
    )

    test(
      'keeps a research key personal even when its stamped teamId no ' +
        'longer matches any current team',
      async () => {
        const { $ } = await getManage([
          ownKey({ _id: 'cred-stale-team', teamId: 'team-old' })
        ])

        expect($('[data-testid="keys-table-row"]')).toHaveLength(1)
        expect($('[data-testid="keys-empty"]')).toHaveLength(0)
      }
    )

    test(
      'shows no date for a key without ' + 'an expiry, rather than failing',
      async () => {
        const { $, statusCode } = await getManage([ownKey({ expiresAt: null })])

        expect(statusCode).toBe(statusCodes.ok)
        expect($('[data-testid="keys-table-row"] td').eq(1).text().trim()).toBe(
          ''
        )
      }
    )

    test(
      'falls back to the model slug when the catalogue does not list ' +
        'the model',
      async () => {
        const { $ } = await getManage([ownKey()], [])

        expect(
          $('[data-testid="keys-table-row"] td').first().text().trim()
        ).toBe('gpt-4o')
      }
    )
  })

  test(
    'POST /manage/credentials/{id}/' + 'renew shows a success banner',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(
        JSON.stringify({ ...sampleCredential, renewalCount: 1 })
      )

      const postRenew = await server.inject({
        method: 'POST',
        url: '/manage/credentials/cred-1/renew',
        headers: { cookie: cookieHeader(cookies) },
        payload: { crumb: cookies.crumb }
      })

      expect(postRenew.statusCode).toBe(303)
      expect(postRenew.headers.location).toBe('/manage?key=cred-1')

      const redirectCookies = mergeCookies(cookies, postRenew)
      fetchMock.mockResponseOnce(JSON.stringify({ items: [] }))
      fetchMock.mockResponseOnce(JSON.stringify({ items: [] }))

      const { result } = await server.inject({
        method: 'GET',
        url: '/manage',
        headers: { cookie: cookieHeader(redirectCookies) }
      })

      expect(result).toEqual(expect.stringContaining('Credential renewed'))
    }
  )

  test(
    'POST /manage/credentials/{id}/renew returns to the key renewed, ' +
      'so its usage and new time left are shown',
    async () => {
      const cookies = await signIn(server)
      const renewedAt = new Date(
        Date.now() + 7 * 24 * 60 * 60 * 1000
      ).toISOString()
      const first = {
        ...sampleCredential,
        tier: 'research',
        expiresAt: renewedAt
      }
      const second = {
        ...first,
        _id: 'cred-2',
        modelSlug: 'gpt-5-mini',
        renewalCount: 1,
        renewalsRemaining: 2
      }

      mockApi(fetchMock, { 'POST /v1/credentials/cred-2/renew': second })

      const postRenew = await server.inject({
        method: 'POST',
        url: '/manage/credentials/cred-2/renew',
        headers: { cookie: cookieHeader(cookies) },
        payload: { crumb: cookies.crumb }
      })

      expect(postRenew.headers.location).toBe('/manage?key=cred-2')

      mockApi(fetchMock, {
        'GET /v1/credentials': { items: [first, second] },
        'GET /v1/models': {
          items: [
            sampleModel,
            { slug: 'gpt-5-mini', displayName: 'GPT-5 mini' }
          ]
        },
        'GET /v1/credentials/cred-2/usage?days=7': {
          source: 'log-analytics',
          totals: { requests: 1, totalTokens: 10 },
          byDay: [{ day: '2026-10-22', totalTokens: 10 }],
          key: {
            expiresAt: renewedAt,
            renewalsUsed: 1,
            renewalCap: 3,
            validDays: 7
          }
        }
      })

      const response = await server.inject({
        method: 'GET',
        url: postRenew.headers.location,
        headers: { cookie: cookieHeader(mergeCookies(cookies, postRenew)) }
      })
      const $ = load(response.result)

      expect($('#key option[selected]').text()).toBe('GPT-5 mini')
      expect($('[data-testid="key-card-key"]').text()).toMatch(/\d days left/)
      expect($('[data-testid="key-card-key"]').text()).toContain(
        'Renewed 1 of 3 times'
      )
      expect(response.result).toContain('Credential renewed')
    }
  )

  test(
    'POST /manage/credentials/{id}/renew shows an error banner once ' +
      'the cap is reached',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(
        JSON.stringify({
          statusCode: 403,
          error: 'Forbidden',
          message: 'Renewal cap reached for this credential',
          code: 'renewal-cap-reached'
        }),
        { status: 403 }
      )

      const postRenew = await server.inject({
        method: 'POST',
        url: '/manage/credentials/cred-1/renew',
        headers: { cookie: cookieHeader(cookies) },
        payload: { crumb: cookies.crumb }
      })

      expect(postRenew.statusCode).toBe(303)
      expect(postRenew.headers.location).toBe('/manage?key=cred-1')

      const redirectCookies = mergeCookies(cookies, postRenew)
      fetchMock.mockResponseOnce(JSON.stringify({ items: [] }))
      fetchMock.mockResponseOnce(JSON.stringify({ items: [] }))

      const { result } = await server.inject({
        method: 'GET',
        url: '/manage',
        headers: { cookie: cookieHeader(redirectCookies) }
      })

      expect(result).toEqual(
        expect.stringContaining('Renewal cap reached for this credential')
      )
    }
  )

  test(
    'GET /manage/credentials/{id}/' + 'revoke shows the confirm page',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(JSON.stringify(sampleCredential))
      fetchMock.mockResponseOnce(JSON.stringify(sampleModel))

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: '/manage/credentials/cred-1/revoke',
        headers: { cookie: cookieHeader(cookies) }
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('GPT-4o'))
    }
  )

  test(
    'POST /manage/credentials/{id}/' + 'revoke with "no" takes no action',
    async () => {
      const cookies = await signIn(server)
      fetchMock.mockClear()

      const { statusCode, headers } = await server.inject({
        method: 'POST',
        url: '/manage/credentials/cred-1/revoke',
        headers: { cookie: cookieHeader(cookies) },
        payload: { crumb: cookies.crumb, confirmRevoke: 'no' }
      })

      expect(statusCode).toBe(303)
      expect(headers.location).toBe('/manage')
      expect(fetchMock.mock.calls).toHaveLength(0)
    }
  )

  test(
    'POST /manage/credentials/{id}/revoke with "yes" revokes and shows ' +
      'a banner',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(JSON.stringify(sampleCredential))
      fetchMock.mockResponseOnce(null, { status: 204 })

      const postRevoke = await server.inject({
        method: 'POST',
        url: '/manage/credentials/cred-1/revoke',
        headers: { cookie: cookieHeader(cookies) },
        payload: { crumb: cookies.crumb, confirmRevoke: 'yes' }
      })

      expect(postRevoke.statusCode).toBe(303)

      const redirectCookies = mergeCookies(cookies, postRevoke)
      fetchMock.mockResponseOnce(JSON.stringify({ items: [] }))
      fetchMock.mockResponseOnce(JSON.stringify({ items: [] }))

      const { result } = await server.inject({
        method: 'GET',
        url: '/manage',
        headers: { cookie: cookieHeader(redirectCookies) }
      })

      expect(result).toEqual(expect.stringContaining('Credential revoked'))
    }
  )

  test(
    'POST /manage/credentials/{id}/' + 'revoke rejects an unselected radio',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(JSON.stringify(sampleCredential))
      fetchMock.mockResponseOnce(JSON.stringify(sampleModel))

      const { statusCode, result } = await server.inject({
        method: 'POST',
        url: '/manage/credentials/cred-1/revoke',
        headers: { cookie: cookieHeader(cookies) },
        payload: { crumb: cookies.crumb }
      })

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(result).toEqual(expect.stringContaining('There is a problem'))
    }
  )

  test(
    'GET /manage/credentials/{id}/revoke redirects to /manage for an ' +
      'unknown id',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(
        JSON.stringify({
          statusCode: 404,
          error: 'Not Found',
          message: 'Not Found'
        }),
        { status: 404 }
      )

      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url: '/manage/credentials/unknown-id/revoke',
        headers: { cookie: cookieHeader(cookies) }
      })

      expect(statusCode).toBe(303)
      expect(headers.location).toBe('/manage')
    }
  )

  test(
    'GET /manage/credentials/{id} ' + 'shows the persistent detail page',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(JSON.stringify(sampleCredential))
      fetchMock.mockResponseOnce(JSON.stringify(sampleModel))

      const { statusCode, result } = await server.inject({
        method: 'GET',
        url: '/manage/credentials/cred-1',
        headers: { cookie: cookieHeader(cookies) }
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('GPT-4o'))
      expect(result).toEqual(expect.stringContaining('ab12'))
      expect(result).toEqual(expect.stringContaining('Renew'))
      expect(result).toEqual(expect.stringContaining('Revoke this credential'))
    }
  )

  test.each([
    [
      'infradev',
      'Development',
      'https://apim-aip-infradev.azure-api.net/research/'
    ],
    ['sandbox', 'Sandbox', 'https://deploytestdefra.azure-api.net/research/'],
    [null, 'Sandbox', 'https://deploytestdefra.azure-api.net/research/']
  ])(
    'GET /manage/credentials/{id} for a research key issued in %s ' +
      'says so and shows that gateway',
    async (environment, expectedName, expectedHost) => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(
        JSON.stringify({ ...sampleCredential, environment })
      )
      fetchMock.mockResponseOnce(JSON.stringify(sampleModel))

      const { result } = await server.inject({
        method: 'GET',
        url: '/manage/credentials/cred-1',
        headers: { cookie: cookieHeader(cookies) }
      })

      expect(result).toMatch(
        new RegExp(`Environment\\s*</dt>\\s*<dd[^>]*>\\s*${expectedName}`)
      )
      expect(result).toEqual(expect.stringContaining(expectedHost))
    }
  )

  test(
    'GET /manage/credentials/{id} shows a red tag for a revoked ' +
      'credential',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(
        JSON.stringify({ ...sampleCredential, status: 'revoked' })
      )
      fetchMock.mockResponseOnce(JSON.stringify(sampleModel))

      const { result } = await server.inject({
        method: 'GET',
        url: '/manage/credentials/cred-1',
        headers: { cookie: cookieHeader(cookies) }
      })

      expect(result).toEqual(expect.stringContaining('govuk-tag--red'))
    }
  )

  test(
    'GET /manage/credentials/{id} shows a not found page for an ' +
      'unknown id',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(
        JSON.stringify({
          statusCode: 404,
          error: 'Not Found',
          message: 'Not Found'
        }),
        { status: 404 }
      )

      const { statusCode, result } = await server.inject({
        method: 'GET',
        url: '/manage/credentials/unknown-id',
        headers: { cookie: cookieHeader(cookies) }
      })

      expect(statusCode).toBe(statusCodes.notFound)
      expect(result).toEqual(expect.stringContaining('Credential not found'))
    }
  )

  test(
    'GET /manage/credentials/{id} shows a "View full key" link for an ' +
      'active research credential',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(JSON.stringify(sampleCredential))
      fetchMock.mockResponseOnce(JSON.stringify(sampleModel))

      const { result } = await server.inject({
        method: 'GET',
        url: '/manage/credentials/cred-1',
        headers: { cookie: cookieHeader(cookies) }
      })

      expect(result).toEqual(
        expect.stringContaining('/manage/credentials/cred-1/view')
      )
      expect(result).toContain('View full key')
      expect(result).toMatch(
        /Access\s*<\/dt>\s*<dd[^>]*>\s*On your own\s*<\/dd>/
      )
      expect(result).not.toContain('free trial')
      expect(result).not.toContain('Research (free trial)')
      expect(result).not.toContain('View full client secret')
    }
  )

  test('GET /manage/credentials/{id}/view shows the reason form', async () => {
    const cookies = await signIn(server)

    fetchMock.mockResponseOnce(JSON.stringify(sampleCredential))
    fetchMock.mockResponseOnce(JSON.stringify(sampleModel))

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: '/manage/credentials/cred-1/view',
      headers: { cookie: cookieHeader(cookies) }
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toEqual(
      expect.stringContaining('Why do you need to see this?')
    )
    expect(result).toContain('View the full key for GPT-4o')
    expect(result).not.toContain('client secret')
  })

  test(
    'POST /manage/credentials/{id}/view without a reason re-renders ' +
      'with an error',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(JSON.stringify(sampleCredential))
      fetchMock.mockResponseOnce(JSON.stringify(sampleModel))

      const { statusCode, result } = await server.inject({
        method: 'POST',
        url: '/manage/credentials/cred-1/view',
        headers: { cookie: cookieHeader(cookies) },
        payload: { crumb: cookies.crumb, reason: '' }
      })

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(result).toEqual(expect.stringContaining('There is a problem'))
    }
  )

  test(
    'POST /manage/credentials/{id}/view with a reason reveals the ' +
      'secret once',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(JSON.stringify(sampleCredential))
      fetchMock.mockResponseOnce(JSON.stringify({ secret: 'full_mock_secret' }))

      const postReveal = await server.inject({
        method: 'POST',
        url: '/manage/credentials/cred-1/view',
        headers: { cookie: cookieHeader(cookies) },
        payload: { crumb: cookies.crumb, reason: 'Debugging a failed call' }
      })

      expect(postReveal.statusCode).toBe(303)
      expect(postReveal.headers.location).toBe(
        '/manage/credentials/cred-1/revealed'
      )

      const redirectCookies = mergeCookies(cookies, postReveal)
      const getRevealed = await server.inject({
        method: 'GET',
        url: '/manage/credentials/cred-1/revealed',
        headers: { cookie: cookieHeader(redirectCookies) }
      })

      expect(getRevealed.statusCode).toBe(statusCodes.ok)
      expect(getRevealed.headers['cache-control']).toEqual(
        expect.stringContaining('no-store')
      )
      expect(getRevealed.result).toEqual(
        expect.stringContaining('full_mock_secret')
      )
      expect(getRevealed.result).toContain('Copy key')
      expect(getRevealed.result).not.toContain('client secret')

      const cookiesAfterRevealed = mergeCookies(redirectCookies, getRevealed)
      const getRevealedAgain = await server.inject({
        method: 'GET',
        url: '/manage/credentials/cred-1/revealed',
        headers: { cookie: cookieHeader(cookiesAfterRevealed) }
      })

      expect(getRevealedAgain.statusCode).toBe(303)
      expect(getRevealedAgain.headers.location).toBe('/manage')
    }
  )

  test(
    'POST /manage/credentials/{id}/view shows a banner when the ' +
      'credential has been revoked',
    async () => {
      const cookies = await signIn(server)

      fetchMock.mockResponseOnce(
        JSON.stringify({ ...sampleCredential, status: 'revoked' })
      )
      fetchMock.mockResponseOnce(
        JSON.stringify({
          code: 'credential-revoked',
          message: 'Credential has been revoked'
        }),
        { status: 409 }
      )

      const postReveal = await server.inject({
        method: 'POST',
        url: '/manage/credentials/cred-1/view',
        headers: { cookie: cookieHeader(cookies) },
        payload: { crumb: cookies.crumb, reason: 'Debugging a failed call' }
      })

      expect(postReveal.statusCode).toBe(303)
      expect(postReveal.headers.location).toBe('/manage')

      const redirectCookies = mergeCookies(cookies, postReveal)
      fetchMock.mockResponseOnce(JSON.stringify({ items: [] }))
      fetchMock.mockResponseOnce(JSON.stringify({ items: [] }))
      const getManage = await server.inject({
        method: 'GET',
        url: '/manage',
        headers: { cookie: cookieHeader(redirectCookies) }
      })

      expect(getManage.result).toEqual(
        expect.stringContaining('This credential has been revoked.')
      )
    }
  )

  describe('Your allowance and usage', () => {
    const soon = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString()
    const model = {
      ...sampleModel,
      limitsDefault: { tokensPerDay: 100000, requestsPerMinute: 60 }
    }
    const key = {
      ...sampleCredential,
      tier: 'research',
      expiresAt: soon
    }

    function keyUsage (overrides = {}) {
      return {
        credentialId: 'cred-1',
        source: 'log-analytics',
        totals: { requests: 42, totalTokens: 250000 },
        byDay: [
          { day: '2026-10-20', totalTokens: 50000 },
          { day: '2026-10-21', totalTokens: 80000 }
        ],
        ...overrides
      }
    }

    async function getManage (routes, url = '/manage') {
      const cookies = await signIn(server)

      mockApi(fetchMock, {
        'GET /v1/credentials': { items: [key], renewalCap: 3 },
        'GET /v1/models': { items: [model] },
        ...routes
      })

      const response = await server.inject({
        method: 'GET',
        url,
        headers: { cookie: cookieHeader(cookies) }
      })

      return load(response.result)
    }

    const text = ($, selector) => $(selector).text().replace(/\s+/g, ' ').trim()

    test(
      'shows what the key has used today ' + 'against what the model allows',
      async () => {
        const $ = await getManage({
          'GET /v1/credentials/cred-1/usage?days=7': keyUsage()
        })
        const today = '[data-testid="key-card-today"]'

        expect($('[data-testid="key-usage-heading"]').text()).toBe(
          'Your allowance and usage'
        )
        expect(text($, `${today} .app-stat-card__value`)).toBe('80,000')
        expect(text($, `${today} .app-stat-card__label`)).toBe('Used today')
        expect(text($, today)).toContain('80% of 100,000 tokens a day')
        expect(text($, `${today} .govuk-tag`)).toBe('Near the limit')
        expect($(`${today} svg.app-bar`)).toHaveLength(1)
        expect(text($, '[data-testid="key-allowance-lead"]')).toContain(
          'What your GPT-4o key can use'
        )
        expect($('[data-testid="key-allowance-lead"] a').attr('href')).toBe(
          '/connect/team/start'
        )
      }
    )

    test(
      'shows the period’s tokens and requests, the calls a minute and ' +
        'how long the key has left',
      async () => {
        const $ = await getManage({
          'GET /v1/credentials/cred-1/usage?days=7': keyUsage()
        })

        expect(text($, '[data-testid="key-card-period"]')).toBe(
          '250k Tokens, last 7 days'
        )
        expect(text($, '[data-testid="key-card-requests"]')).toContain(
          '42 Requests, last 7 days Limit: 60 a minute'
        )
        expect(text($, '[data-testid="key-card-key"]')).toMatch(
          /\d days left Your key/
        )
        expect(text($, '[data-testid="key-card-key"]')).toContain(
          'A key works for 7 days. Renewed 0 of 3 times.'
        )
      }
    )

    test(
      'draws the tokens each day against the allowance, with a legend ' +
        'and a table',
      async () => {
        const $ = await getManage({
          'GET /v1/credentials/cred-1/usage?days=7': keyUsage()
        })

        expect($('.govuk-summary-card__title').text()).toBe('Tokens each day')
        expect(
          $('[data-testid="key-usage-chart"] svg[role="img"]')
        ).toHaveLength(1)
        expect($('[data-testid="key-usage-chart"] [style]')).toHaveLength(0)
        expect(text($, '[data-testid="key-usage-legend"]')).toBe(
          'Under 80% of your allowance 80% or more All of it'
        )
        expect($('[data-testid="key-usage-table"] tbody tr')).toHaveLength(2)
        expect(text($, '[data-testid="key-usage-reached"]')).toBe('')
      }
    )

    test('says the day the allowance was used up', async () => {
      const $ = await getManage({
        'GET /v1/credentials/cred-1/usage?days=7': keyUsage({
          byDay: [
            { day: '2026-10-17', totalTokens: 100000 },
            { day: '2026-10-18', totalTokens: 10 }
          ]
        })
      })

      expect(text($, '[data-testid="key-usage-reached"]')).toBe(
        'Your key used all of its allowance on 17 October.'
      )
    })

    test('says when the figures are examples', async () => {
      const $ = await getManage({
        'GET /v1/credentials/cred-1/usage?days=7': keyUsage({ source: 'mock' })
      })

      expect(text($, '[data-testid="key-usage-example"]')).toBe(
        'These figures are examples. They are made up for testing ' +
          'and are not what your key used.'
      )
    })

    test('says where a team’s models, limits and budgets are', async () => {
      const $ = await getManage({
        'GET /v1/credentials/cred-1/usage?days=7': keyUsage()
      })

      expect($('[data-testid="access-go-to-usage"]').attr('href')).toBe(
        '/usage'
      )
    })

    describe('with more than one key', () => {
      const second = {
        ...key,
        _id: 'cred-2',
        modelSlug: 'gpt-5-mini'
      }
      const models = {
        'GET /v1/models': {
          items: [
            model,
            {
              slug: 'gpt-5-mini',
              displayName: 'GPT-5 mini',
              limitsDefault: { tokensPerDay: 50000, requestsPerMinute: 30 }
            }
          ]
        }
      }

      test(
        'has a Key drop-down of the keys, the first shown to start ' +
          'with, and reads only that key’s usage',
        async () => {
          const $ = await getManage({
            ...models,
            'GET /v1/credentials': { items: [key, second] },
            'GET /v1/credentials/cred-1/usage?days=7': keyUsage()
          })
          const form = $('[data-testid="filter-bar"]')

          expect(form.find('label[for="key"]').text().trim()).toBe('Key')
          expect(
            form
              .find('#key option')
              .map(
                (_, option) =>
                  `${$(option).text()}:${$(option).attr('selected') ?? ''}`
              )
              .get()
          ).toEqual(['GPT-4o:selected', 'GPT-5 mini:'])
          expect(form.find('label[for="days"]').text().trim()).toBe('Period')
          expect(text($, '[data-testid="key-usage-period"]')).toContain(
            'GPT-4o'
          )
          expect(
            fetchMock.mock.calls
              .map(([url]) => String(url))
              .filter((url) => url.includes('/usage'))
          ).toEqual([
            expect.stringContaining('/v1/credentials/cred-1/usage?days=7')
          ])
        }
      )

      test('shows the key asked for, with its own allowance', async () => {
        const $ = await getManage(
          {
            ...models,
            'GET /v1/credentials': { items: [key, second] },
            'GET /v1/credentials/cred-2/usage?days=7': keyUsage({
              totals: { requests: 7, totalTokens: 9000 },
              byDay: [{ day: '2026-10-21', totalTokens: 10000 }]
            })
          },
          '/manage?key=cred-2'
        )

        expect($('#key option[selected]').text()).toBe('GPT-5 mini')
        expect(text($, '[data-testid="key-usage-period"]')).toContain(
          'GPT-5 mini'
        )
        expect(text($, '[data-testid="key-card-today"]')).toContain(
          '20% of 50,000 tokens a day'
        )
        expect(text($, '[data-testid="key-card-period"]')).toContain('9.0k')
      })

      test('keeps the key and the period chosen together', async () => {
        const $ = await getManage(
          {
            ...models,
            'GET /v1/credentials': { items: [key, second] },
            'GET /v1/credentials/cred-2/usage?days=30': keyUsage()
          },
          '/manage?key=cred-2&days=30'
        )

        expect($('#key option[selected]').text()).toBe('GPT-5 mini')
        expect($('#days option[selected]').text()).toBe('Last 30 days')
      })

      test(
        'lists only the keys that still work: an expired or revoked ' +
          'one drops out',
        async () => {
          const $ = await getManage({
            ...models,
            'GET /v1/credentials': {
              items: [
                key,
                {
                  ...second,
                  _id: 'cred-expired',
                  status: 'expired',
                  expiresAt: '2026-01-01T00:00:00.000Z'
                },
                { ...second, _id: 'cred-revoked', status: 'revoked' },
                { ...second, _id: 'cred-4' }
              ]
            },
            'GET /v1/credentials/cred-1/usage?days=7': keyUsage()
          })

          expect(
            $('#key option')
              .map((_, option) => $(option).attr('value'))
              .get()
          ).toEqual(['cred-1', 'cred-4'])
          expect($('[data-testid="keys-table-row"]')).toHaveLength(3)
        }
      )

      test(
        'shows the first working key when the one asked for has been ' +
          'revoked or has expired, and no Key drop-down for one key',
        async () => {
          const $ = await getManage(
            {
              ...models,
              'GET /v1/credentials': {
                items: [
                  key,
                  {
                    ...second,
                    status: 'expired',
                    expiresAt: '2026-01-01T00:00:00.000Z'
                  }
                ]
              },
              'GET /v1/credentials/cred-1/usage?days=7': keyUsage()
            },
            '/manage?key=cred-2'
          )

          expect(text($, '[data-testid="key-usage-period"]')).toContain(
            'GPT-4o'
          )
          expect($('#key')).toHaveLength(0)
          expect($('#days')).toHaveLength(1)
        }
      )

      test(
        'tells two keys for the same ' + 'model apart in the drop-down',
        async () => {
          const $ = await getManage({
            'GET /v1/credentials': {
              items: [
                { ...key, environment: 'infradev', keyHint: 'aaaa' },
                {
                  ...key,
                  _id: 'cred-2',
                  environment: 'sandbox',
                  keyHint: 'bbbb'
                }
              ]
            },
            'GET /v1/credentials/cred-1/usage?days=7': keyUsage()
          })

          expect(
            $('#key option')
              .map((_, option) => $(option).text())
              .get()
          ).toEqual([
            'GPT-4o (Development, ending aaaa)',
            'GPT-4o (Sandbox, ending bbbb)'
          ])
        }
      )
    })

    test(
      'has a Period drop-down but no Key drop-down for a single key, 7 ' +
        'days to start with',
      async () => {
        const $ = await getManage({
          'GET /v1/credentials/cred-1/usage?days=7': keyUsage()
        })
        const form = $('[data-testid="filter-bar"]')

        expect(form.attr('action')).toBe('/manage#your-usage')
        expect(form.find('label[for="key"]')).toHaveLength(0)
        expect(form.find('label[for="days"]').text().trim()).toBe('Period')
        expect(form.find('option[selected]').text()).toBe('Last 7 days')
        expect(text($, '[data-testid="key-usage-period"]')).toContain(
          'the last 7 days'
        )
      }
    )

    test('reads the period chosen, and says so', async () => {
      const $ = await getManage(
        { 'GET /v1/credentials/cred-1/usage?days=90': keyUsage() },
        '/manage?days=90'
      )

      expect($('[data-testid="filter-bar"] option[selected]').text()).toBe(
        'Last 90 days'
      )
      expect(text($, '[data-testid="key-usage-period"]')).toContain(
        'the last 90 days'
      )
      expect(text($, '[data-testid="key-card-period"]')).toContain(
        'Tokens, last 90 days'
      )
    })

    test(
      'shows no used-today card, marker or legend when the model has ' +
        'no default allowance',
      async () => {
        const $ = await getManage({
          'GET /v1/models': { items: [sampleModel] },
          'GET /v1/credentials/cred-1/usage?days=7': keyUsage()
        })

        expect($('[data-testid="key-card-today"]')).toHaveLength(0)
        expect($('[data-testid="key-usage-legend"]')).toHaveLength(0)
        expect(
          $('[data-testid="key-usage-chart"] .app-chart__marker')
        ).toHaveLength(0)
      }
    )

    test(
      'says usage could not be checked for a key, and still shows the ' +
        'page',
      async () => {
        const $ = await getManage({})

        expect($('h1').text().trim()).toBe('Personal access')
        expect($('[data-testid="keys-table-row"]')).toHaveLength(1)
        expect($('[data-testid="key-usage-unavailable"]').text()).toBe(
          'We could not check usage for this key just now.'
        )
        expect(text($, '[data-testid="key-card-today"]')).toContain(
          'Not available Used today Allowance: 100,000 tokens a day'
        )
        expect(text($, '[data-testid="key-card-requests"]')).toContain(
          '60 Requests a minute'
        )
        expect($('[data-testid="key-card-key"]')).toHaveLength(1)
        expect($('[data-testid="key-usage-chart"]')).toHaveLength(0)
      }
    )

    test(
      'says what it will show, and where to get a key, when the person ' +
        'has none',
      async () => {
        const $ = await getManage({ 'GET /v1/credentials': { items: [] } })

        expect($('[data-testid="key-usage-heading"]').text()).toBe(
          'Your allowance and usage'
        )
        expect(text($, '[data-testid="key-usage-empty"]')).toContain(
          'You do not have a key yet'
        )
        expect($('[data-testid="key-usage-empty"] a').attr('href')).toBe(
          '/connect/shared/start'
        )
        expect($('[data-testid="key-usage-cards"]')).toHaveLength(0)
        expect($('[data-testid="filter-bar"]')).toHaveLength(0)
      }
    )

    test(
      'says the key has expired, and shows no allowance, drop-down or ' +
        'usage for it',
      async () => {
        const $ = await getManage({
          'GET /v1/credentials': {
            items: [
              {
                ...key,
                status: 'expired',
                expiresAt: '2026-01-01T00:00:00.000Z'
              }
            ]
          }
        })

        expect(text($, '[data-testid="key-usage-empty"]')).toContain(
          'Your key has expired'
        )
        expect($('[data-testid="key-usage-cards"]')).toHaveLength(0)
        expect($('[data-testid="filter-bar"]')).toHaveLength(0)
        expect($('[data-testid="keys-table-row"]')).toHaveLength(1)
      }
    )
  })

  describe(
    'a team client secret is managed ' + 'on the team’s page, not here',
    () => {
      const teamCredential = {
        ...sampleCredential,
        _id: 'cred-team',
        tier: 'team',
        teamId: 'team-1',
        allowedDeployments: ['gpt-4o']
      }

      function calledWithMethod (method) {
        return fetchMock.mock.calls.some(([, init]) => init?.method === method)
      }

      test('GET /manage/credentials/{id} is not found', async () => {
        const cookies = await signIn(server)

        fetchMock.mockResponseOnce(JSON.stringify(teamCredential))

        const { statusCode, result } = await server.inject({
          method: 'GET',
          url: '/manage/credentials/cred-team',
          headers: { cookie: cookieHeader(cookies) }
        })

        expect(statusCode).toBe(statusCodes.notFound)
        expect(result).toContain('Credential not found')
      })

      test.each(['revoke', 'view'])(
        'GET /manage/credentials/{id}/%s goes back to the access page',
        async (step) => {
          const cookies = await signIn(server)

          fetchMock.mockResponseOnce(JSON.stringify(teamCredential))

          const { statusCode, headers } = await server.inject({
            method: 'GET',
            url: `/manage/credentials/cred-team/${step}`,
            headers: { cookie: cookieHeader(cookies) }
          })

          expect(statusCode).toBe(303)
          expect(headers.location).toBe('/manage')
        }
      )

      test(
        'POST /manage/credentials/' + '{id}/revoke does not revoke it',
        async () => {
          const cookies = await signIn(server)

          fetchMock.mockClear()
          fetchMock.mockResponseOnce(JSON.stringify(teamCredential))

          const { statusCode, headers } = await server.inject({
            method: 'POST',
            url: '/manage/credentials/cred-team/revoke',
            headers: { cookie: cookieHeader(cookies) },
            payload: { crumb: cookies.crumb, confirmRevoke: 'yes' }
          })

          expect(statusCode).toBe(303)
          expect(headers.location).toBe('/manage')
          expect(calledWithMethod('DELETE')).toBe(false)
        }
      )

      test('POST /manage/credentials/{id}/view hides it', async () => {
        const cookies = await signIn(server)

        fetchMock.mockClear()
        fetchMock.mockResponseOnce(JSON.stringify(teamCredential))

        const { statusCode, headers } = await server.inject({
          method: 'POST',
          url: '/manage/credentials/cred-team/view',
          headers: { cookie: cookieHeader(cookies) },
          payload: { crumb: cookies.crumb, reason: 'Debugging a failed call' }
        })

        expect(statusCode).toBe(303)
        expect(headers.location).toBe('/manage')
        expect(calledWithMethod('POST')).toBe(false)
      })

      test.each(['rotate', 'rotated'])(
        'GET /manage/credentials/{id}/%s is no longer a page',
        async (step) => {
          const cookies = await signIn(server)

          const { statusCode } = await server.inject({
            method: 'GET',
            url: `/manage/credentials/cred-team/${step}`,
            headers: { cookie: cookieHeader(cookies) }
          })

          expect(statusCode).toBe(statusCodes.notFound)
        }
      )
    }
  )

  describe('a key that is gone, refused or cannot be read', () => {
    const KEY = '/v1/credentials/cred-1'

    function backend (routes) {
      mockApi(fetchMock, {
        'GET /v1/credentials': { items: [] },
        'GET /v1/models': { items: [] },
        ...routes
      })
    }

    test(
      'does not hide a backend fault ' + 'reading the key behind a redirect',
      async () => {
        const cookies = await signIn(server)

        backend({ [`GET ${KEY}`]: reply(500, { code: 'internal-error' }) })

        const { statusCode } = await server.inject({
          method: 'GET',
          url: '/manage/credentials/cred-1/revoke',
          headers: { cookie: cookieHeader(cookies) }
        })

        expect(statusCode).toBe(statusCodes.internalServerError)
      }
    )

    test.each([
      ['revoke', { confirmRevoke: '' }],
      ['view', { reason: '' }]
    ])(
      'POST %s with a bad answer goes back to Personal access when ' +
        'the key is gone',
      async (step, payload) => {
        const cookies = await signIn(server)

        backend({ [`GET ${KEY}`]: reply(404, { code: 'not-found' }) })

        const { statusCode, headers } = await server.inject({
          method: 'POST',
          url: `/manage/credentials/cred-1/${step}`,
          headers: { cookie: cookieHeader(cookies) },
          payload: { crumb: cookies.crumb, ...payload }
        })

        expect(statusCode).toBe(statusCodes.seeOther)
        expect(headers.location).toBe('/manage')
      }
    )

    test('renew says nothing when the key is gone', async () => {
      const gone = await signIn(server)

      backend({ [`POST ${KEY}/renew`]: reply(404, { code: 'not-found' }) })
      const missing = await server.inject({
        method: 'POST',
        url: '/manage/credentials/cred-1/renew',
        headers: { cookie: cookieHeader(gone) },
        payload: { crumb: gone.crumb }
      })
      const page = await server.inject({
        method: 'GET',
        url: '/manage',
        headers: { cookie: cookieHeader(mergeCookies(gone, missing)) }
      })

      expect(missing.headers.location).toBe('/manage')
      expect(page.result).not.toContain('govuk-notification-banner')
    })

    test(
      'revoke carries on quietly when the key goes between the check ' +
        'and the delete',
      async () => {
        const cookies = await signIn(server)

        backend({
          [`GET ${KEY}`]: { ...sampleCredential, tier: 'research' },
          [`DELETE ${KEY}`]: reply(404, { code: 'not-found' })
        })

        const response = await server.inject({
          method: 'POST',
          url: '/manage/credentials/cred-1/revoke',
          headers: { cookie: cookieHeader(cookies) },
          payload: { crumb: cookies.crumb, confirmRevoke: 'yes' }
        })
        const page = await server.inject({
          method: 'GET',
          url: '/manage',
          headers: { cookie: cookieHeader(mergeCookies(cookies, response)) }
        })

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(page.result).not.toContain('Credential revoked.')
      }
    )

    test(
      'says the key has been revoked when the backend refuses to show ' +
        'a revoked key',
      async () => {
        const cookies = await signIn(server)

        backend({
          [`GET ${KEY}`]: { ...sampleCredential, tier: 'research' },
          [`POST ${KEY}/reveal`]: reply(409, { code: 'credential-revoked' })
        })

        const refused = await server.inject({
          method: 'POST',
          url: '/manage/credentials/cred-1/view',
          headers: { cookie: cookieHeader(cookies) },
          payload: { crumb: cookies.crumb, reason: 'Debugging a failed call' }
        })
        const page = await server.inject({
          method: 'GET',
          url: '/manage',
          headers: { cookie: cookieHeader(mergeCookies(cookies, refused)) }
        })

        expect(refused.headers.location).toBe('/manage')
        expect(page.result).toContain('This credential has been revoked.')
      }
    )
  })
})
