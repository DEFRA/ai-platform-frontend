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

// Far ahead, so the key works: one that has expired is shown differently.
const EXPIRES_AT = '2099-09-23T00:00:00.000Z'
const ID = '64b7f0a1c2d3e4f5a6b7c8d1'
const OTHER_ID = '64b7f0a1c2d3e4f5a6b7c8d2'
const KEY = `/v1/credentials/${ID}`

const model = {
  slug: 'gpt-4o',
  displayName: 'GPT-4o',
  provider: 'openai',
  deploymentName: 'gpt-4o',
  apiVersion: '2024-05-01-preview'
}

const credential = {
  _id: ID,
  modelSlug: 'gpt-4o',
  tier: 'research',
  status: 'active',
  keyHint: 'ab12',
  expiresAt: EXPIRES_AT,
  renewalCount: 0,
  renewalsRemaining: 3
}

const teamCredential = { ...credential, tier: 'team', teamId: 'team-1' }

const text = ($, selector) => $(selector).text().replace(/\s+/g, ' ').trim()

describe('a key', () => {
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
  })

  function backend (routes = {}) {
    mockApi(fetchMock, {
      [`GET ${KEY}`]: credential,
      'GET /v1/models/gpt-4o': model,
      'GET /v1/credentials': { items: [] },
      'GET /v1/models': { items: [] },
      ...routes
    })
  }

  async function request (method, url, payload) {
    const response = await server.inject({
      method,
      url,
      headers: { cookie: cookieHeader(cookies) },
      payload: payload && { crumb: cookies.crumb, ...payload }
    })

    cookies = mergeCookies(cookies, response)

    return {
      ...response,
      $: typeof response.result === 'string' ? load(response.result) : undefined
    }
  }

  function wasCalled (method) {
    return fetchMock.mock.calls.some(([, init]) => init?.method === method)
  }

  describe('the id in its address', () => {
    // A `/`, `?` or `..` in an id could send the call made with the person's
    // token to another address of the API, so none of them gets as far as it.
    const BAD_IDS = [
      '..%2F..%2Fadmin',
      'abc%3Fx%3D1',
      'a%2Fb',
      'cred-1',
      '64b7f0a1c2d3e4f5a6b7c8',
      '64b7f0a1c2d3e4f5a6b7c8d1%2Frenew'
    ]
    const ROUTES = [
      ['GET', ''],
      ['POST', '/renew'],
      ['GET', '/revoke'],
      ['POST', '/revoke'],
      ['GET', '/view'],
      ['POST', '/view'],
      ['GET', '/revealed']
    ]

    const CASES = BAD_IDS.flatMap((id) =>
      ROUTES.map(([method, step]) => [method, id, step])
    )

    test.each(CASES)(
      'is Page not found, with no call to the API, for %s /keys/%s%s',
      async (method, id, step) => {
        backend()
        fetchMock.mockClear()

        const { $, statusCode } = await request(
          method,
          `/keys/${id}${step}`,
          method === 'POST' ? { reason: 'Debugging' } : undefined
        )

        expect(statusCode).toBe(statusCodes.notFound)
        expect($('h1').text().trim()).toBe('Page not found')
        expect(fetchMock).not.toHaveBeenCalled()
      }
    )

    test('is Page not found, not a form error, for a bad id', async () => {
      backend()
      fetchMock.mockClear()

      const { $, statusCode } = await request('POST', '/keys/a%2Fb/view', {
        reason: ''
      })

      expect(statusCode).toBe(statusCodes.notFound)
      expect($('h1').text().trim()).toBe('Page not found')
      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('accepts the id of a key, in either case', async () => {
      backend({
        [`GET /v1/credentials/${ID.toUpperCase()}`]: credential
      })
      const { statusCode } = await request('GET', `/keys/${ID.toUpperCase()}`)

      expect(statusCode).toBe(statusCodes.ok)
    })
  })

  describe('its page, /keys/{id}', () => {
    test('has the model as the h1 and the rows, dates in words', async () => {
      backend()
      const { $, statusCode } = await request('GET', `/keys/${ID}`)
      const rows = $('.govuk-summary-list__row')
        .map((_, row) => $(row).text().replace(/\s+/g, ' ').trim())
        .get()

      expect(statusCode).toBe(statusCodes.ok)
      expect($('h1').text().trim()).toBe('GPT-4o')
      expect(rows).toEqual([
        'Access On your own',
        'Key …ab12',
        expect.stringMatching(/^Environment (Development|Sandbox)$/),
        `Expires ${formatDate(EXPIRES_AT)}`
      ])
      expect($('main').text()).not.toMatch(/free trial|Runs out|T\d\d:\d\d/)
    })

    test('shows the gateway of the environment the key is in', async () => {
      backend({ [`GET ${KEY}`]: { ...credential, environment: 'infradev' } })
      const { result } = await request('GET', `/keys/${ID}`)

      expect(result).toContain(
        'https://apim-aip-infradev.azure-api.net/research/'
      )
    })

    test('has grey buttons to Renew, View and Revoke, none red', async () => {
      backend()
      const { $ } = await request('GET', `/keys/${ID}`)
      const buttons = $('main .govuk-button')
      const renew = $('[data-testid="key-renew"]')

      const labels = buttons.map((_, button) => $(button).text().trim()).get()

      expect(labels).toEqual([
        'Renew',
        'View full key',
        'Revoke this key'
      ])
      expect($('main .govuk-button--warning')).toHaveLength(0)
      expect($('main .govuk-button--success')).toHaveLength(0)
      expect(
        $('main .govuk-button:not(.govuk-button--secondary)')
      ).toHaveLength(0)
      expect(renew.closest('form').attr('action')).toBe(`/keys/${ID}/renew`)
      expect($('[data-testid="key-view-full"]').attr('href')).toBe(
        `/keys/${ID}/view`
      )
      expect($('[data-testid="key-revoke"]').attr('href')).toBe(
        `/keys/${ID}/revoke`
      )
    })

    test('scrolls the models table in a box of its own', async () => {
      backend()
      const { $ } = await request('GET', `/keys/${ID}`)
      const box = $('.app-table-scroll')

      expect(box).toHaveLength(1)
      expect(box.attr('tabindex')).toBe('0')
      expect(box.attr('role')).toBe('region')
      expect(box.attr('aria-label')).toBe('Models this key can use')
      expect(box.find('table.app-credentials-table')).toHaveLength(1)
    })

    test('says "Models this key can use", with a way back', async () => {
      backend()
      const { $ } = await request('GET', `/keys/${ID}`)

      expect(text($, 'main h2')).toBe('Models this key can use')
      expect($('main a[href="/keys"]').text().trim()).toBe('Back to your keys')
      expect($('main').text()).not.toMatch(/credential|personal access/i)
    })

    test('has no Renew when none are left', async () => {
      backend({ [`GET ${KEY}`]: { ...credential, renewalsRemaining: 0 } })
      const { $ } = await request('GET', `/keys/${ID}`)

      expect($('[data-testid="key-renew"]')).toHaveLength(0)
    })

    test('has only Renew for an expired key, as its row has', async () => {
      backend({
        [`GET ${KEY}`]: { ...credential, expiresAt: '2020-01-01T00:00:00.000Z' }
      })
      const { $ } = await request('GET', `/keys/${ID}`)

      expect($('[data-testid="key-renew"]')).toHaveLength(1)
      expect($('[data-testid="key-view-full"]')).toHaveLength(0)
      expect($('[data-testid="key-revoke"]')).toHaveLength(0)
    })

    test('has no buttons for an expired key, none left', async () => {
      backend({
        [`GET ${KEY}`]: {
          ...credential,
          status: 'expired',
          renewalsRemaining: 0
        }
      })
      const { $ } = await request('GET', `/keys/${ID}`)

      expect($('main .govuk-button')).toHaveLength(0)
      expect($('.app-button-group')).toHaveLength(0)
    })

    test('says who to contact for an expired key, none left', async () => {
      backend({
        [`GET ${KEY}`]: {
          ...credential,
          status: 'expired',
          renewalsRemaining: 0
        }
      })
      const { $ } = await request('GET', `/keys/${ID}`)
      const contact = $('[data-testid="key-contact"]')

      expect(contact).toHaveLength(1)
      expect(contact.attr('href')).toBe(
        'mailto:AICapabilityAndEnablement@defra.gov.uk'
      )
      expect(contact.text().replace(/\s+/g, ' ').trim()).toBe(
        'Contact the AI Platform team about your GPT-4o key'
      )
    })

    test.each([
      ['a key that works', {}],
      ['an expired key that can renew', { status: 'expired' }],
      ['a revoked key', { status: 'revoked', renewalsRemaining: 0 }]
    ])('has no contact link for %s', async (_name, change) => {
      backend({ [`GET ${KEY}`]: { ...credential, ...change } })
      const { $ } = await request('GET', `/keys/${ID}`)

      expect($('[data-testid="key-contact"]')).toHaveLength(0)
    })

    test('has a red tag and no buttons for a revoked key', async () => {
      backend({ [`GET ${KEY}`]: { ...credential, status: 'revoked' } })
      const { $ } = await request('GET', `/keys/${ID}`)

      expect($('.govuk-tag--red').text().trim()).toBe('Revoked')
      expect($('main .govuk-button')).toHaveLength(0)
    })

    test('has no tag for a key that works', async () => {
      backend()
      const { $ } = await request('GET', `/keys/${ID}`)

      expect($('.govuk-tag')).toHaveLength(0)
    })

    test('is Page not found for an unknown key', async () => {
      backend({ [`GET ${KEY}`]: reply(404, { code: 'not-found' }) })
      const { $, statusCode } = await request('GET', `/keys/${ID}`)

      expect(statusCode).toBe(statusCodes.notFound)
      expect($('h1').text().trim()).toBe('Page not found')
    })

    test('is Page not found for a team’s client secret', async () => {
      backend({ [`GET ${KEY}`]: teamCredential })
      const { statusCode } = await request('GET', `/keys/${ID}`)

      expect(statusCode).toBe(statusCodes.notFound)
    })
  })

  describe('renewing it', () => {
    test('shows a banner with the new expiry in words', async () => {
      backend({
        [`POST ${KEY}/renew`]: {
          ...credential,
          renewalCount: 1,
          expiresAt: '2026-10-02T00:00:00.000Z'
        }
      })
      const posted = await request('POST', `/keys/${ID}/renew`, {})

      expect(posted.statusCode).toBe(statusCodes.seeOther)
      expect(posted.headers.location).toBe(`/keys?key=${ID}`)

      backend({
        'GET /v1/credentials': { items: [credential] },
        'GET /v1/models': { items: [model] }
      })
      const { $ } = await request('GET', posted.headers.location)

      expect(text($, '.govuk-notification-banner__content')).toBe(
        'Key renewed. New expiry: 2 October 2026'
      )
    })

    test('shows the reason as an error banner at the cap', async () => {
      backend({
        [`POST ${KEY}/renew`]: reply(403, {
          code: 'renewal-cap-reached',
          message: 'Renewal cap reached for this key'
        })
      })
      const posted = await request('POST', `/keys/${ID}/renew`, {})

      backend({ 'GET /v1/credentials': { items: [credential] } })
      const { $ } = await request('GET', posted.headers.location)

      expect(text($, '.govuk-notification-banner__content')).toBe(
        'Renewal cap reached for this key'
      )
    })

    test('says nothing, going to Your keys, if the key is gone', async () => {
      backend({ [`POST ${KEY}/renew`]: reply(404, { code: 'not-found' }) })
      const posted = await request('POST', `/keys/${ID}/renew`, {})

      backend()
      const { $ } = await request('GET', posted.headers.location)

      expect(posted.headers.location).toBe('/keys')
      expect($('.govuk-notification-banner')).toHaveLength(0)
    })

    test('does not renew a team client secret: Page not found', async () => {
      backend({ [`GET ${KEY}`]: teamCredential })
      fetchMock.mockClear()
      const posted = await request('POST', `/keys/${ID}/renew`, {})

      expect(posted.statusCode).toBe(statusCodes.notFound)
      expect(posted.$('h1').text().trim()).toBe('Page not found')
      expect(wasCalled('POST')).toBe(false)
    })

    test('is Page not found, renewing nothing, for a gone key', async () => {
      backend({ [`GET ${KEY}`]: reply(404, { code: 'not-found' }) })
      fetchMock.mockClear()
      const posted = await request('POST', `/keys/${ID}/renew`, {})

      expect(posted.statusCode).toBe(statusCodes.notFound)
      expect(wasCalled('POST')).toBe(false)
    })

    test('has no GET route, only a form POST', async () => {
      backend()
      const { statusCode } = await request('GET', `/keys/${ID}/renew`)

      expect(statusCode).toBe(statusCodes.notFound)
    })
  })

  describe('revoking it, /keys/{id}/revoke', () => {
    test('asks "Revoke your {model} key?" on the confirm page', async () => {
      backend()
      const { $, statusCode } = await request('GET', `/keys/${ID}/revoke`)

      expect(statusCode).toBe(statusCodes.ok)
      expect($('h1').text().trim()).toBe('Revoke your GPT-4o key?')
      expect($('title').text().trim()).toBe(
        'Revoke your GPT-4o key? | AI Platform Portal'
      )
      expect(text($, '[data-testid="confirm-action-caption"]')).toBe(
        'Your keys'
      )
      expect(text($, '.govuk-warning-text__text')).toBe(
        'Warning Anything using this key stops working straight away.'
      )
    })

    test('has one red "Revoke key", a Cancel and a Back link', async () => {
      backend()
      const { $ } = await request('GET', `/keys/${ID}/revoke`)
      const button = $('[data-testid="confirm-action-button"]')
      const cancel = $('[data-testid="confirm-action-cancel"]')

      expect(button.text().trim()).toBe('Revoke key')
      expect(button.hasClass('govuk-button--warning')).toBe(true)
      expect($('main .govuk-button')).toHaveLength(1)
      expect(cancel.attr('href')).toBe('/keys')
      expect($('.govuk-back-link').attr('href')).toBe('/keys')
      expect($('input[type="radio"], .govuk-summary-list')).toHaveLength(0)
      expect($('main').text()).not.toMatch(/Are you sure|Yes,|No,/)
    })

    test('posts to its own address with the crumb', async () => {
      backend()
      const { $ } = await request('GET', `/keys/${ID}/revoke`)
      const form = $('[data-testid="confirm-action"] form')

      expect(form.attr('method')).toBe('post')
      expect(form.find('input[name="crumb"]').val()).toBe(cookies.crumb)
    })

    test('revokes it and shows "Key revoked." on Your keys', async () => {
      backend({ [`DELETE ${KEY}`]: { body: null } })
      const posted = await request('POST', `/keys/${ID}/revoke`, {})

      expect(posted.statusCode).toBe(statusCodes.seeOther)
      expect(posted.headers.location).toBe('/keys')
      expect(wasCalled('DELETE')).toBe(true)

      backend()
      const { $ } = await request('GET', '/keys')

      expect(text($, '.govuk-notification-banner__content')).toBe(
        'Key revoked.'
      )
    })

    test('is Page not found when the key is gone', async () => {
      backend({ [`GET ${KEY}`]: reply(404, { code: 'not-found' }) })
      const asked = await request('GET', `/keys/${ID}/revoke`)
      const posted = await request('POST', `/keys/${ID}/revoke`, {})

      for (const { $, statusCode } of [asked, posted]) {
        expect(statusCode).toBe(statusCodes.notFound)
        expect($('h1').text().trim()).toBe('Page not found')
      }
      expect(wasCalled('DELETE')).toBe(false)
    })

    test('does not revoke a team’s client secret', async () => {
      backend({ [`GET ${KEY}`]: teamCredential })
      fetchMock.mockClear()
      const posted = await request('POST', `/keys/${ID}/revoke`, {})

      expect(posted.statusCode).toBe(statusCodes.notFound)
      expect(posted.$('h1').text().trim()).toBe('Page not found')
      expect(wasCalled('DELETE')).toBe(false)
    })

    test('carries on quietly if the key goes before the delete', async () => {
      backend({ [`DELETE ${KEY}`]: reply(404, { code: 'not-found' }) })
      const posted = await request('POST', `/keys/${ID}/revoke`, {})

      backend()
      const { $ } = await request('GET', posted.headers.location)

      expect(posted.statusCode).toBe(statusCodes.seeOther)
      expect($('.govuk-notification-banner')).toHaveLength(0)
    })

    test('does not hide a backend fault reading the key', async () => {
      backend({ [`GET ${KEY}`]: reply(500, { code: 'internal-error' }) })
      const { statusCode } = await request('GET', `/keys/${ID}/revoke`)

      expect(statusCode).toBe(statusCodes.internalServerError)
    })

    test('does not hide a backend fault on the delete', async () => {
      backend({ [`DELETE ${KEY}`]: reply(500, { code: 'internal-error' }) })
      const { statusCode } = await request('POST', `/keys/${ID}/revoke`, {})

      expect(statusCode).toBe(statusCodes.internalServerError)
    })
  })

  describe('seeing it again, /keys/{id}/view and /revealed', () => {
    test('asks why, in one-half, with a Back link', async () => {
      backend()
      const { $, statusCode } = await request('GET', `/keys/${ID}/view`)

      expect(statusCode).toBe(statusCodes.ok)
      expect($('h1').text().trim()).toBe('View the full key for GPT-4o')
      expect($('label[for="reason"]').text().trim()).toBe(
        'Why do you need to see this?'
      )
      expect($('#reason-hint').text().trim()).toBe(
        'This is recorded against the key.'
      )
      expect($('.govuk-back-link').attr('href')).toBe('/keys')
      expect($('main .govuk-grid-column-one-half')).toHaveLength(1)
      expect($('main').text()).not.toMatch(
        /shown once|not be shown again|client secret/i
      )
    })

    test('has the heading as its title, as every page has', async () => {
      backend()
      const { $ } = await request('GET', `/keys/${ID}/view`)

      expect($('title').text().trim()).toBe(
        'View the full key for GPT-4o | AI Platform Portal'
      )
    })

    test('has "Error: " and the heading as its title on an error', async () => {
      backend()
      const { $ } = await request('POST', `/keys/${ID}/view`, { reason: '' })

      expect($('title').text().trim()).toBe(
        'Error: View the full key for GPT-4o | AI Platform Portal'
      )
    })

    test('says "Error: " first, the problem above the heading', async () => {
      backend()
      const { $, statusCode } = await request('POST', `/keys/${ID}/view`, {
        reason: ''
      })
      const html = $('main').html()

      expect(statusCode).toBe(statusCodes.badRequest)
      expect($('title').text().trim()).toMatch(/^Error: /)
      expect($('.govuk-error-summary__title').text().trim()).toBe(
        'There is a problem'
      )
      expect(text($, '.govuk-error-summary__list a')).toBe(
        text($, '.govuk-error-message').replace(/^Error: /, '')
      )
      expect(html.indexOf('govuk-error-summary')).toBeLessThan(
        html.indexOf('<h1')
      )
    })

    test('keeps what was typed when the reason is too long', async () => {
      backend()
      const { $ } = await request('POST', `/keys/${ID}/view`, {
        reason: 'x'.repeat(501)
      })

      expect($('#reason').text()).toBe('x'.repeat(501))
    })

    test('shows the key on its own page, never cached, once', async () => {
      backend({ [`POST ${KEY}/reveal`]: { secret: 'full_mock_secret' } })
      const posted = await request('POST', `/keys/${ID}/view`, {
        reason: 'Debugging a failed call'
      })

      expect(posted.statusCode).toBe(statusCodes.seeOther)
      expect(posted.headers.location).toBe(`/keys/${ID}/revealed`)

      const shown = await request('GET', `/keys/${ID}/revealed`)
      const $ = shown.$

      expect(shown.statusCode).toBe(statusCodes.ok)
      expect(shown.headers['cache-control']).toEqual(
        expect.stringContaining('no-store')
      )
      expect($('h1').text().trim()).toBe('Your key')
      expect($('title').text()).not.toContain('full_mock_secret')
      expect($('pre').text()).toBe('full_mock_secret')
      expect(text($, '.govuk-warning-text__text')).toBe(
        'Warning Copy it now. To see it again, you’ll need to give a reason.'
      )
      expect(text($, '[data-testid="show-secret-copy"]')).toBe('Copy key')
      expect(text($, '[data-testid="show-secret-expiry"]')).toBe(
        `It expires on ${formatDate(EXPIRES_AT)}.`
      )
      expect(text($, '[data-testid="show-secret-continue"]')).toBe(
        'Go to your keys'
      )
      expect($('[data-testid="show-secret-continue"]').attr('href')).toBe(
        '/keys'
      )
      expect(shown.result).not.toMatch(/shown once|client secret/i)

      const again = await request('GET', `/keys/${ID}/revealed`)

      expect(again.statusCode).toBe(statusCodes.seeOther)
      expect(again.headers.location).toBe('/keys')
    })

    test('leaves the expiry line out for a key with no expiry', async () => {
      backend({
        [`GET ${KEY}`]: { ...credential, expiresAt: null },
        [`POST ${KEY}/reveal`]: { secret: 'full_mock_secret' }
      })
      await request('POST', `/keys/${ID}/view`, { reason: 'Debugging' })
      const { $ } = await request('GET', `/keys/${ID}/revealed`)

      expect($('[data-testid="show-secret-expiry"]')).toHaveLength(0)
    })

    test('shows a banner on Your keys if it was revoked', async () => {
      backend({
        [`POST ${KEY}/reveal`]: reply(409, { code: 'credential-revoked' })
      })
      const refused = await request('POST', `/keys/${ID}/view`, {
        reason: 'Debugging a failed call'
      })

      backend({ 'GET /v1/credentials': { items: [] } })
      const { $ } = await request('GET', refused.headers.location)

      expect(refused.headers.location).toBe('/keys')
      expect(text($, '.govuk-notification-banner__content')).toBe(
        'This key has been revoked.'
      )
    })

    test('says the key could not be found for any other refusal', async () => {
      backend({ [`POST ${KEY}/reveal`]: reply(404, { code: 'not-found' }) })
      const refused = await request('POST', `/keys/${ID}/view`, {
        reason: 'Debugging'
      })

      backend({ 'GET /v1/credentials': { items: [] } })
      const { $ } = await request('GET', refused.headers.location)

      expect(text($, '.govuk-notification-banner__content')).toBe(
        'This key could not be found.'
      )
    })

    test('is Page not found for a gone key, on a bad answer too', async () => {
      backend({ [`GET ${KEY}`]: reply(404, { code: 'not-found' }) })

      for (const [method, payload] of [
        ['GET'],
        ['POST', { reason: '' }],
        ['POST', { reason: 'Debugging' }]
      ]) {
        const { $, statusCode } = await request(
          method,
          `/keys/${ID}/view`,
          payload
        )

        expect(statusCode).toBe(statusCodes.notFound)
        expect($('h1').text().trim()).toBe('Page not found')
      }
    })

    test('does not show or reveal a team’s client secret', async () => {
      backend({ [`GET ${KEY}`]: teamCredential })
      fetchMock.mockClear()

      const viewed = await request('GET', `/keys/${ID}/view`)
      const posted = await request('POST', `/keys/${ID}/view`, {
        reason: 'Debugging'
      })

      expect(viewed.statusCode).toBe(statusCodes.notFound)
      expect(posted.statusCode).toBe(statusCodes.notFound)
      expect(wasCalled('POST')).toBe(false)
    })

    test('leaves a key just revealed for its own /revealed page', async () => {
      backend({ [`POST ${KEY}/reveal`]: { secret: 'full_mock_secret' } })
      await request('POST', `/keys/${ID}/view`, { reason: 'Debugging' })

      const ready = await request('GET', '/keys/new/ready')
      const own = await request('GET', `/keys/${ID}/revealed`)

      expect(ready.statusCode).toBe(statusCodes.found)
      expect(ready.headers.location).toBe('/keys')
      expect(own.statusCode).toBe(statusCodes.ok)
      expect(own.$('pre').text()).toBe('full_mock_secret')
    })

    test('leaves a key just shown for its own page', async () => {
      backend({ [`POST ${KEY}/reveal`]: { secret: 'full_mock_secret' } })
      await request('POST', `/keys/${ID}/view`, { reason: 'Debugging' })

      const other = await request('GET', `/keys/${OTHER_ID}/revealed`)
      const own = await request('GET', `/keys/${ID}/revealed`)

      expect(other.headers.location).toBe('/keys')
      expect(own.statusCode).toBe(statusCodes.ok)
    })
  })
})
