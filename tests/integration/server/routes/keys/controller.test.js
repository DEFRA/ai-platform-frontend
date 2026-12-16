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

const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000
const NOW = new Date('2026-10-22T12:00:00.000Z')

const model = {
  slug: 'gpt-4o',
  displayName: 'GPT-4o',
  provider: 'openai',
  limitsDefault: { tokensPerDay: 100000, requestsPerMinute: 60 }
}
const secondModel = {
  slug: 'gpt-5-mini',
  displayName: 'GPT-5 mini',
  limitsDefault: { tokensPerDay: 50000, requestsPerMinute: 30 }
}
const USAGE_7 = 'GET /v1/credentials/cred-1/usage?days=7'

function inDays (days) {
  return new Date(NOW.getTime() + days * DAY_MS).toISOString()
}

function ownKey (overrides = {}) {
  return {
    _id: 'cred-1',
    modelSlug: 'gpt-4o',
    tier: 'research',
    status: 'active',
    keyHint: 'ab12',
    expiresAt: inDays(5),
    renewalCount: 0,
    renewalsRemaining: 3,
    ...overrides
  }
}

function keyUsage (overrides = {}) {
  return {
    credentialId: 'cred-1',
    source: 'log-analytics',
    totals: { requests: 42, totalTokens: 250000 },
    byDay: [
      { day: '2026-10-20', totalTokens: 50000 },
      { day: '2026-10-21', totalTokens: 80000 },
      { day: '2026-10-22', totalTokens: 25000 }
    ],
    ...overrides
  }
}

function manyKeys (count) {
  return Array.from({ length: count }, (_, index) =>
    ownKey({ _id: `cred-${index + 1}` })
  )
}

const text = ($, selector) => $(selector).text().replace(/\s+/g, ' ').trim()
const texts = ($, selector) =>
  $(selector)
    .map((_, element) => $(element).text().trim())
    .get()

describe('Your keys', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  // Only Date is frozen, so the sign-in and request timers stay real and the
  // day counts cannot change under the test (even near midnight).
  beforeEach(() => {
    fetchMock.resetMocks()
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function getKeys (routes, url = '/keys') {
    const cookies = await signInViaOidc(server, fetchMock)

    fetchMock.mockClear()
    mockApi(fetchMock, {
      'GET /v1/credentials': { items: [ownKey()], renewalCap: 3 },
      'GET /v1/models': { items: [model, secondModel] },
      [USAGE_7]: keyUsage(),
      ...routes
    })

    const response = await server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(cookies) }
    })

    return { ...response, $: load(response.result) }
  }

  function usageCalls () {
    return fetchMock.mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.includes('/usage'))
  }

  test('sends a signed-out person to sign in, and back', async () => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: '/keys'
    })

    expect(statusCode).toBe(statusCodes.found)
    expect(headers.location).toBe('/sign-in?returnTo=%2Fkeys')
  })

  describe('the page', () => {
    test('has the title and h1 "Your keys"', async () => {
      const { $, statusCode } = await getKeys()

      expect(statusCode).toBe(statusCodes.ok)
      expect($('h1').text().trim()).toBe('Your keys')
      expect($('title').text().trim()).toBe('Your keys | AI Platform Portal')
    })

    test('says the days and renewals from the platform', async () => {
      const { $ } = await getKeys({
        'GET /v1/credentials': { items: [ownKey()], renewalCap: 5 }
      })

      expect(text($, '[data-testid="access-lead"]')).toBe(
        'Keys for trying models on your own. A key works for 7 days. ' +
          'You can renew it 5 times.'
      )
    })

    test('has the lead in two-thirds and the table full width', async () => {
      const { $ } = await getKeys()
      const lead = $('[data-testid="access-lead"]')
      const table = $('[data-testid="keys-table"]')

      expect(lead.closest('.govuk-grid-column-two-thirds')).toHaveLength(1)
      expect(table.closest('.govuk-grid-column-full')).toHaveLength(1)
    })

    test('has no tag, tiles, chart, period select or Teams inset', async () => {
      const { $ } = await getKeys()

      expect($('.govuk-tag')).toHaveLength(0)
      expect($('.app-stat-card, .app-chart, svg')).toHaveLength(0)
      expect($('#days')).toHaveLength(0)
      expect($('.govuk-inset-text a[href="/teams"]')).toHaveLength(0)
      expect($('main').text()).not.toMatch(
        /Choosing a key or a period|Personal access|Go to Teams/
      )
    })
  })

  describe('the table of keys', () => {
    test('has Model, Expires, Renewals left and the row links', async () => {
      const expiresAt = inDays(5)
      const { $ } = await getKeys({
        'GET /v1/credentials': {
          items: [ownKey({ expiresAt, renewalsRemaining: 2 })],
          renewalCap: 3
        }
      })
      const row = $('[data-testid="keys-table-row"]')
      const action = (name) =>
        row.find(`[data-testid="credential-action-${name}"]`)

      expect(texts($, '[data-testid="keys-table"] th[scope="col"]')).toEqual([
        'Model',
        'Expires',
        'Renewals left',
        'Actions'
      ])
      expect(row).toHaveLength(1)
      expect(row.find('th[scope="row"]').text().trim()).toBe('GPT-4o')
      expect(row.find('td').eq(0).text().trim()).toBe(
        `${formatDate(expiresAt)}, in 5 days`
      )
      expect(row.find('td').eq(1).text().trim()).toBe('2')
      expect(action('view').attr('href')).toBe('/keys/cred-1')
      expect(action('renew')).toHaveLength(1)
      expect(action('revoke').attr('href')).toBe('/keys/cred-1/revoke')
      expect(row.find('.govuk-tag')).toHaveLength(0)
    })

    test('scrolls the table in a box of its own, not the page', async () => {
      const { $ } = await getKeys()
      const box = $('.app-table-scroll').first()

      expect(box.attr('role')).toBe('region')
      expect(box.attr('tabindex')).toBe('0')
      expect(box.attr('aria-label')).toBe('Your keys')
      expect(box.find('[data-testid="keys-table"]')).toHaveLength(1)
    })

    test('names the key in hidden text on each row link', async () => {
      const { $ } = await getKeys()
      const row = $('[data-testid="keys-table-row"]')
      const hidden = (testid) =>
        row
          .find(`[data-testid="${testid}"] .govuk-visually-hidden`)
          .text()

      expect(hidden('credential-action-view')).toBe(' GPT-4o key')
      expect(hidden('credential-action-revoke')).toBe(' GPT-4o key')
    })

    test('says "in 1 day" and "today" at the end of a key’s life', async () => {
      const { $ } = await getKeys({
        'GET /v1/credentials': {
          items: [
            ownKey({ _id: 'cred-1', expiresAt: inDays(1) }),
            ownKey({
              _id: 'cred-2',
              expiresAt: new Date(NOW.getTime() + HOUR_MS).toISOString()
            })
          ]
        }
      })
      const cells = $('[data-testid="keys-table-row"]').find('td:nth-child(2)')

      expect(cells.eq(0).text()).toContain(', in 1 day')
      expect(cells.eq(0).text()).not.toContain('days')
      expect(cells.eq(1).text()).toContain(', today')
    })

    test('says "Expired on {date}", with View and Renew only', async () => {
      const expiresAt = inDays(-2)
      const { $ } = await getKeys({
        'GET /v1/credentials': {
          items: [
            ownKey({
              status: 'expired',
              expiresAt,
              renewalCount: 1,
              renewalsRemaining: 2
            })
          ]
        }
      })
      const row = $('[data-testid="keys-table-row"]')
      const link = (name) =>
        row.find(`[data-testid="credential-action-${name}"]`)

      expect(row.find('td').eq(0).text().trim()).toBe(
        `Expired on ${formatDate(expiresAt)}`
      )
      expect(link('view')).toHaveLength(1)
      expect(link('renew')).toHaveLength(1)
      expect(link('revoke')).toHaveLength(0)
    })

    test('offers View and the team to contact, none left', async () => {
      const { $, result } = await getKeys({
        'GET /v1/credentials': {
          items: [
            ownKey({
              status: 'expired',
              expiresAt: inDays(-1),
              renewalCount: 3,
              renewalsRemaining: 0
            })
          ]
        }
      })
      const row = $('[data-testid="keys-table-row"]')
      const action = (name) =>
        row.find(`[data-testid="credential-action-${name}"]`)

      expect(row.find('td').eq(1).text().trim()).toBe('0')
      expect(action('view')).toHaveLength(1)
      expect(action('renew')).toHaveLength(0)
      expect(action('revoke')).toHaveLength(0)
      expect(row.find('[data-testid="key-get-new"]')).toHaveLength(0)
      expect(result).not.toContain('Get a new key')
      const contact = row.find('[data-testid="key-contact"]')

      expect(contact.attr('href')).toBe(
        'mailto:AICapabilityAndEnablement@defra.gov.uk'
      )
      expect(contact.text().replace(/\s+/g, ' ').trim()).toBe(
        'Contact the AI Platform team about your GPT-4o key'
      )
    })

    test('has no contact link for a key that can renew or works', async () => {
      const { $ } = await getKeys({
        'GET /v1/credentials': {
          items: [
            ownKey({
              _id: 'a',
              status: 'expired',
              expiresAt: inDays(-1),
              renewalsRemaining: 2
            }),
            ownKey({ _id: 'b', renewalsRemaining: 0 })
          ]
        }
      })

      expect($('[data-testid="key-contact"]')).toHaveLength(0)
    })

    test('shows no Renew for an active key with none left', async () => {
      const { $ } = await getKeys({
        'GET /v1/credentials': {
          items: [ownKey({ renewalCount: 3, renewalsRemaining: 0 })]
        }
      })
      const row = $('[data-testid="keys-table-row"]')
      const action = (name) =>
        row.find(`[data-testid="credential-action-${name}"]`)

      expect(action('renew')).toHaveLength(0)
      expect(action('revoke')).toHaveLength(1)
    })

    test('shows no date for a key with no expiry, not an error', async () => {
      const { $, statusCode } = await getKeys({
        'GET /v1/credentials': { items: [ownKey({ expiresAt: null })] }
      })
      const cell = $('[data-testid="keys-table-row"] td').eq(0)

      expect(statusCode).toBe(statusCodes.ok)
      expect(cell.text().trim()).toBe('')
    })

    test('falls back to the slug when the catalogue lacks it', async () => {
      const { $ } = await getKeys({ 'GET /v1/models': { items: [] } })
      const name = $('[data-testid="keys-table-row"] th[scope="row"]')

      expect(name.text().trim()).toBe('gpt-4o')
    })

    test('hides failed, pending and revoked keys', async () => {
      const { $ } = await getKeys({
        'GET /v1/credentials': {
          items: [
            ownKey({ _id: 'a', status: 'failed' }),
            ownKey({ _id: 'b', status: 'pending' }),
            ownKey({ _id: 'c', status: 'revoked' })
          ]
        }
      })

      expect($('[data-testid="keys-table-row"]')).toHaveLength(0)
      expect($('[data-testid="keys-empty"]')).toHaveLength(1)
    })

    test.each(['member', 'admin'])(
      'for a team %s, lists only their own key and reads no team',
      async (role) => {
        const { $, result } = await getKeys({
          'GET /v1/credentials': {
            items: [
              ownKey(),
              ownKey({
                _id: `cred-team-${role}`,
                tier: 'team',
                teamId: 'team-1',
                expiresAt: null
              })
            ]
          }
        })

        expect($('[data-testid="keys-table-row"]')).toHaveLength(1)
        expect(result).not.toContain(`cred-team-${role}`)
        expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
          expect.stringContaining('/v1/credentials'),
          expect.stringContaining('/v1/models'),
          expect.stringContaining('/v1/credentials/cred-1/usage?days=7')
        ])
      }
    )

    test('keeps a research key personal when its team is gone', async () => {
      const { $ } = await getKeys({
        'GET /v1/credentials': { items: [ownKey({ teamId: 'team-old' })] }
      })

      expect($('[data-testid="keys-table-row"]')).toHaveLength(1)
    })

    test('lists 10 to a page, keeping the key in the page links', async () => {
      const { $ } = await getKeys({
        'GET /v1/credentials': { items: manyKeys(12) }
      })

      expect($('[data-testid="keys-table-row"]')).toHaveLength(10)
      expect(text($, '[data-testid="table-pagination-summary"]')).toBe(
        'Showing 1 to 10 of 12 keys'
      )
      expect($('.govuk-pagination__next a').attr('href')).toBe(
        '/keys?key=cred-1&page=2'
      )
    })

    test('shows the rest on page 2, the select keeping the page', async () => {
      const { $ } = await getKeys(
        { 'GET /v1/credentials': { items: manyKeys(12) } },
        '/keys?page=2'
      )
      const page = $('[data-testid="key-select-form"] input[name="page"]')

      expect($('[data-testid="keys-table-row"]')).toHaveLength(2)
      expect($('.govuk-pagination__prev a').attr('href')).toBe(
        '/keys?key=cred-1&page=1'
      )
      expect(page.val()).toBe('2')
    })
  })

  describe('with no keys', () => {
    const none = { 'GET /v1/credentials': { items: [] } }

    test('says "You have no keys." with a green button', async () => {
      const { $, statusCode } = await getKeys(none)
      const button = $('[data-testid="access-try-another"]')

      expect(statusCode).toBe(statusCodes.ok)
      expect(text($, '[data-testid="keys-empty"]')).toBe('You have no keys.')
      expect(button.text().trim()).toBe('Try a model on your own')
      expect(button.attr('href')).toBe('/keys/new')
      expect(button.hasClass('govuk-button--secondary')).toBe(false)
    })

    test('shows no table, no usage and no select', async () => {
      const { $ } = await getKeys(none)

      expect($('table')).toHaveLength(0)
      expect($('[data-testid="key-usage-heading"]')).toHaveLength(0)
      expect($('#key')).toHaveLength(0)
    })

    test('reads no usage', async () => {
      await getKeys(none)

      expect(usageCalls()).toHaveLength(0)
    })
  })

  describe('Try another model', () => {
    test('is one grey button to /keys/new, after the table', async () => {
      const { $ } = await getKeys()
      const button = $('[data-testid="access-try-another"]')

      expect(button.text().trim()).toBe('Try another model')
      expect(button.attr('href')).toBe('/keys/new')
      expect(button.hasClass('govuk-button--secondary')).toBe(true)
      expect(
        $('main .govuk-button:not(.govuk-button--secondary)')
      ).toHaveLength(0)
    })
  })

  describe('what the key has used', () => {
    test('has the h2 and the allowance line', async () => {
      const { $ } = await getKeys()

      expect(text($, '[data-testid="key-usage-heading"]')).toBe(
        'What your GPT-4o key has used'
      )
      expect(text($, '[data-testid="key-allowance"]')).toBe(
        'You can use 100,000 tokens a day and make 60 calls a minute.'
      )
    })

    test('has a table of Day, Tokens and the share of use', async () => {
      const { $ } = await getKeys()
      const table = '[data-testid="key-usage-table"]'

      expect(texts($, `${table} th[scope="col"]`)).toEqual([
        'Day',
        'Tokens',
        'Share of your daily allowance'
      ])
      expect(
        $(`${table} tbody tr`)
          .map((_, tr) => $(tr).text().replace(/\s+/g, ' ').trim())
          .get()
      ).toEqual([
        '20 Oct 50,000 50%',
        '21 Oct 80,000 80%',
        '22 Oct, today 25,000 25%'
      ])
    })

    test('reads 7 days of the first key that works', async () => {
      await getKeys()

      expect(usageCalls()).toEqual([
        expect.stringContaining('/v1/credentials/cred-1/usage?days=7')
      ])
    })

    test('has no allowance line or share when the model has none', async () => {
      const { $ } = await getKeys({
        'GET /v1/models': { items: [{ slug: 'gpt-4o', displayName: 'GPT-4o' }] }
      })

      expect($('[data-testid="key-allowance"]')).toHaveLength(0)
      expect(
        texts($, '[data-testid="key-usage-table"] th[scope="col"]')
      ).toEqual(['Day', 'Tokens'])
    })

    test('says when the figures are examples', async () => {
      const { $ } = await getKeys({
        [USAGE_7]: keyUsage({ source: 'mock' })
      })

      expect(text($, '[data-testid="key-usage-example"]')).toBe(
        'These figures are examples. They are made up for testing and ' +
          'are not what your key used.'
      )
    })

    test('says usage could not be checked, with the allowance', async () => {
      const { $, statusCode } = await getKeys({
        [USAGE_7]: reply(502, { code: 'upstream-unavailable' })
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(text($, '[data-testid="key-usage-unavailable"]')).toBe(
        'We could not check usage for this key just now.'
      )
      expect($('[data-testid="key-allowance"]')).toHaveLength(1)
      expect($('[data-testid="key-usage-table"]')).toHaveLength(0)
      expect($('[data-testid="keys-table-row"]')).toHaveLength(1)
    })

    test('shows no usage when the only key has expired', async () => {
      const { $ } = await getKeys({
        'GET /v1/credentials': {
          items: [ownKey({ status: 'expired', expiresAt: inDays(-3) })]
        }
      })

      expect($('[data-testid="key-usage-heading"]')).toHaveLength(0)
      expect($('[data-testid="keys-table-row"]')).toHaveLength(1)
    })

    test('has no select for a single key', async () => {
      const { $ } = await getKeys()

      expect($('#key')).toHaveLength(0)
      expect($('[data-testid="key-select-form"]')).toHaveLength(0)
    })
  })

  describe('with more than one key', () => {
    const second = ownKey({ _id: 'cred-2', modelSlug: 'gpt-5-mini' })
    const two = { 'GET /v1/credentials': { items: [ownKey(), second] } }

    test('has a Key select above the section, and a grey Show', async () => {
      const { $ } = await getKeys(two)
      const form = $('[data-testid="key-select-form"]')
      const selected = (_, option) =>
        `${$(option).text()}:${$(option).attr('selected') ?? ''}`
      const options = form.find('#key option').map(selected).get()

      expect(form.attr('method')).toBe('get')
      expect(form.attr('action')).toBe('/keys#your-usage')
      expect(form.find('label[for="key"]').text().trim()).toBe('Key')
      expect(options).toEqual(['GPT-4o:selected', 'GPT-5 mini:'])
      expect(form.find('button').text().trim()).toBe('Show')
      expect(form.find('button').hasClass('govuk-button--secondary')).toBe(true)
      expect(
        $('#your-usage')
          .children()
          .first()
          .is('[data-testid="key-select-form"]')
      ).toBe(true)
    })

    test('never submits on change', async () => {
      const { $ } = await getKeys(two)

      expect($('[data-auto-submit]')).toHaveLength(0)
      expect($('[data-testid="key-select-form"] noscript')).toHaveLength(0)
      expect($('main').text()).not.toMatch(/press Enter|updates the usage/)
    })

    test('shows the key asked for, with its allowance, one read', async () => {
      const { $ } = await getKeys(
        {
          ...two,
          'GET /v1/credentials/cred-2/usage?days=7': keyUsage({
            byDay: [{ day: '2026-10-22', totalTokens: 10000 }]
          })
        },
        '/keys?key=cred-2'
      )

      expect($('#key option[selected]').text()).toBe('GPT-5 mini')
      expect(text($, '[data-testid="key-usage-heading"]')).toBe(
        'What your GPT-5 mini key has used'
      )
      expect(text($, '[data-testid="key-allowance"]')).toContain(
        '50,000 tokens a day and make 30 calls a minute'
      )
      expect(text($, '[data-testid="key-usage-table"] tbody')).toBe(
        '22 Oct, today 10,000 20%'
      )
      expect(usageCalls()).toEqual([
        expect.stringContaining('/cred-2/usage?days=7')
      ])
    })

    test('lists only the keys that still work', async () => {
      const expired = ownKey({
        _id: 'cred-expired',
        status: 'expired',
        expiresAt: inDays(-2)
      })
      const { $ } = await getKeys({
        'GET /v1/credentials': {
          items: [
            ownKey(),
            expired,
            ownKey({ _id: 'cred-revoked', status: 'revoked' }),
            second
          ]
        }
      })
      const values = $('#key option')
        .map((_, option) => $(option).attr('value'))
        .get()

      expect(values).toEqual(['cred-1', 'cred-2'])
      expect($('[data-testid="keys-table-row"]')).toHaveLength(3)
    })

    test('shows the first working key if the one asked for ended', async () => {
      const expired = ownKey({
        _id: 'cred-2',
        modelSlug: 'gpt-5-mini',
        status: 'expired',
        expiresAt: inDays(-2)
      })
      const { $ } = await getKeys(
        { 'GET /v1/credentials': { items: [ownKey(), expired] } },
        '/keys?key=cred-2'
      )

      expect(text($, '[data-testid="key-usage-heading"]')).toContain('GPT-4o')
    })

    test('tells two keys for one model apart in the select', async () => {
      const { $ } = await getKeys({
        'GET /v1/credentials': {
          items: [
            ownKey({ environment: 'infradev', keyHint: 'aaaa' }),
            ownKey({ _id: 'cred-2', environment: 'sandbox', keyHint: 'bbbb' })
          ]
        }
      })

      expect(texts($, '#key option')).toEqual([
        'GPT-4o (Development, ending aaaa)',
        'GPT-4o (Sandbox, ending bbbb)'
      ])
    })
  })

  test('shows no banner when there was no action', async () => {
    const { $ } = await getKeys()

    expect($('.govuk-notification-banner')).toHaveLength(0)
  })
})
