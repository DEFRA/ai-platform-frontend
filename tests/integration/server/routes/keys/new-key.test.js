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
import {
  addModelUrl,
  teamConnectHelpers,
  teamWithMembers
} from '../../../../fixtures/team-connect-helpers.js'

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

const { reachTeamStep } = teamConnectHelpers(fetchMock)

const model = {
  slug: 'gpt-4o',
  displayName: 'GPT-4o',
  provider: 'openai',
  description: 'Multimodal OpenAI model.',
  eligible: true,
  researchAvailable: true,
  deploymentName: 'gpt-4o',
  apiVersion: '2024-05-01-preview',
  endpoint: 'https://mock-gateway.ai-platform.defra.gov.uk/openai/gpt-4o',
  limitsDefault: { requestsPerMinute: 60, tokensPerDay: 100000 }
}

const EXPIRES_AT = '2026-09-23T00:00:00.000Z'
const issued = {
  credential: {
    _id: 'cred-1',
    tier: 'research',
    environment: 'infradev',
    status: 'active',
    keyHint: 'ab12',
    expiresAt: EXPIRES_AT
  },
  secret: 'mock_test_secret'
}

const text = ($, selector) => $(selector).text().replace(/\s+/g, ' ').trim()

describe('getting a key, /keys/new', () => {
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
      'GET /v1/models': { items: [model] },
      'GET /v1/models/gpt-4o': model,
      'POST /v1/credentials': issued,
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

  async function reachDetails (modelSlug = 'gpt-4o') {
    await request('GET', '/keys/new')
    await request('POST', '/keys/new', { modelSlug })
  }

  async function reachCheck () {
    await reachDetails()
    await request('POST', '/keys/new/details', {
      purpose: 'Evaluating for a pilot',
      agreeToTerms: 'true'
    })
  }

  test.each([
    '/keys/new',
    '/keys/new/details',
    '/keys/new/check',
    '/keys/new/ready'
  ])('sends a signed-out person from %s to sign in', async (url) => {
    const { statusCode, headers } = await server.inject({ method: 'GET', url })

    expect(statusCode).toBe(statusCodes.found)
    expect(headers.location).toBe(
      `/sign-in?returnTo=${encodeURIComponent(url)}`
    )
  })

  describe('the model step', () => {
    test('has a Back link, offers a model, and ticks none', async () => {
      backend()
      const { $, statusCode } = await request('GET', '/keys/new')
      const radio = $('input[name="modelSlug"]')

      expect(statusCode).toBe(statusCodes.ok)
      expect($('.govuk-back-link').attr('href')).toBe('/keys')
      expect($('h1').text().trim()).toBe('Choose a model')
      expect($('main .govuk-grid-column-one-half')).toHaveLength(1)
      expect(radio.attr('value')).toBe('gpt-4o')
      expect(radio.attr('checked')).toBeUndefined()
    })

    test('offers only the models that can be tried on your own', async () => {
      const copy = { ...model, slug: 'gpt-4o-2', displayName: 'GPT-4o (copy)' }
      const nano = {
        ...model,
        slug: 'gpt-5-nano',
        displayName: 'GPT-5 nano',
        researchAvailable: false
      }
      const unknown = {
        ...model,
        slug: 'o3-mini',
        displayName: 'o3-mini',
        researchAvailable: undefined
      }

      backend({ 'GET /v1/models': { items: [model, copy, nano, unknown] } })
      const { result } = await request('GET', '/keys/new')

      expect(result).toContain('value="gpt-4o"')
      expect(result).not.toContain('gpt-4o-2')
      expect(result).not.toContain('GPT-5 nano')
      expect(result).not.toContain('o3-mini')
    })

    test('says "Select a model" when none is chosen', async () => {
      backend()
      await request('GET', '/keys/new')
      const { $, statusCode } = await request('POST', '/keys/new', {})

      expect(statusCode).toBe(statusCodes.badRequest)
      expect($('title').text().trim()).toMatch(/^Error: /)
      expect(text($, '.govuk-error-summary__list a')).toBe('Select a model')
      expect(text($, '.govuk-error-message')).toBe('Error: Select a model')
      expect($('input[name="modelSlug"]')).toHaveLength(1)
    })

    test('goes on to what it is for once a model is chosen', async () => {
      backend()
      await request('GET', '/keys/new')
      const { statusCode, headers } = await request('POST', '/keys/new', {
        modelSlug: 'gpt-4o'
      })

      expect(statusCode).toBe(statusCodes.seeOther)
      expect(headers.location).toBe('/keys/new/details')
    })

    test('skips ahead when a model page names the model', async () => {
      backend()
      const start = await request('GET', '/keys/new?modelSlug=gpt-4o')
      const details = await request('GET', '/keys/new/details')

      expect(start.statusCode).toBe(statusCodes.found)
      expect(start.headers.location).toBe('/keys/new/details')
      expect(details.statusCode).toBe(statusCodes.ok)
      expect(details.$('h1').text().trim()).toBe(
        'What will you use GPT-4o for?'
      )
    })

    test('refuses a model not deployed, starting no journey', async () => {
      backend({
        'GET /v1/models': { items: [{ ...model, researchAvailable: false }] }
      })
      const start = await request('GET', '/keys/new?modelSlug=gpt-4o')
      const details = await request('GET', '/keys/new/details')

      expect(start.statusCode).toBe(statusCodes.notFound)
      expect(start.$('h1').text().trim()).toBe('Page not found')
      expect(start.$('title').text().trim()).toBe(
        'Page not found | AI Platform Portal'
      )
      expect(details.headers.location).toBe('/keys/new')
    })

    test('refuses a model the catalogue does not list', async () => {
      backend()
      const { statusCode } = await request(
        'GET',
        '/keys/new?modelSlug=gpt-5-nano'
      )

      expect(statusCode).toBe(statusCodes.notFound)
    })

    test('does not hide a failed read of what is deployed', async () => {
      backend({
        'GET /v1/models': reply(502, {
          code: 'research-deployments-unavailable'
        })
      })
      const { statusCode } = await request('GET', '/keys/new?modelSlug=gpt-4o')

      expect(statusCode).toBe(statusCodes.internalServerError)
    })

    test.each(['GPT 4o', '../admin', ''])(
      'refuses the model %j that is not a slug',
      async (slug) => {
        backend()
        const { statusCode } = await request(
          'GET',
          `/keys/new?modelSlug=${encodeURIComponent(slug)}`
        )

        expect(statusCode).toBe(statusCodes.badRequest)
      }
    )

    test.each(['gpt-5-nano', 'gpt-4o-2'])(
      'refuses the model %s posted that cannot be tried, as not found',
      async (modelSlug) => {
        backend()
        await request('GET', '/keys/new')
        const posted = await request('POST', '/keys/new', { modelSlug })
        const details = await request('GET', '/keys/new/details')

        expect(posted.statusCode).toBe(statusCodes.notFound)
        expect(posted.$('h1').text().trim()).toBe('Page not found')
        expect(details.headers.location).toBe('/keys/new')
      }
    )

    test.each(['../admin', 'GPT 4o', 'gpt-4o/../x', 'gpt-4o?x=1'])(
      'asks again, calling no model, for the model %j that is not a slug',
      async (modelSlug) => {
        backend()
        await request('GET', '/keys/new')
        fetchMock.mockClear()
        const posted = await request('POST', '/keys/new', { modelSlug })
        const modelCalls = fetchMock.mock.calls.filter(([url]) =>
          String(url).includes('/v1/models/')
        )

        expect(posted.statusCode).toBe(statusCodes.badRequest)
        expect(text(posted.$, '.govuk-error-summary__list a')).toBe(
          'Select a model'
        )
        expect(modelCalls).toHaveLength(0)
      }
    )

    test('refuses any other query', async () => {
      backend()
      const { statusCode } = await request('GET', '/keys/new?nonsense=1')

      expect(statusCode).toBe(statusCodes.badRequest)
    })

    test('ticks the model chosen when the person comes back', async () => {
      backend()
      await reachDetails()
      const { $ } = await request('GET', '/keys/new')

      expect($('input[name="modelSlug"][checked]').attr('value')).toBe(
        'gpt-4o'
      )
    })

    test('drops a team’s request left in the session', async () => {
      cookies = await reachTeamStep(server, cookies, { modelSlug: 'gpt-4o' })
      backend({ 'GET /v1/teams/flood-risk-team': teamWithMembers() })

      const { $ } = await request('GET', '/keys/new')
      const team = await request('GET', addModelUrl('details'))

      expect($('input[name="modelSlug"][checked]')).toHaveLength(0)
      expect(team.headers.location).toBe(addModelUrl())
    })

    test('does not carry on a team’s request on the later steps', async () => {
      cookies = await reachTeamStep(server, cookies, { modelSlug: 'gpt-4o' })
      backend()

      for (const url of ['/keys/new/details', '/keys/new/check']) {
        const { statusCode, headers } = await request('GET', url)

        expect(statusCode).toBe(statusCodes.found)
        expect(headers.location).toBe('/keys/new')
      }
    })
  })

  describe('with no journey started', () => {
    test.each(['/keys/new/details', '/keys/new/check'])(
      'sends GET %s back to the model step',
      async (url) => {
        backend()
        const { statusCode, headers } = await request('GET', url)

        expect(statusCode).toBe(statusCodes.found)
        expect(headers.location).toBe('/keys/new')
      }
    )

    test.each([
      ['/keys/new', { modelSlug: 'gpt-4o' }],
      ['/keys/new/details', { purpose: 'Evaluating', agreeToTerms: 'true' }],
      ['/keys/new/check', {}]
    ])('sends a valid POST %s back to the model step', async (url, body) => {
      backend()
      const { statusCode, headers } = await request('POST', url, body)

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe('/keys/new')
    })

    test('asks what the model is for on a bad details POST', async () => {
      backend()
      const { statusCode, result } = await request(
        'POST',
        '/keys/new/details',
        {}
      )

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(result).toContain('What will you use this model for?')
    })

    test('goes to Your keys, not an error, with nothing issued', async () => {
      backend()
      const { statusCode, headers } = await request('GET', '/keys/new/ready')

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe('/keys')
    })
  })

  describe('what it is for', () => {
    test('has a Back link, the limits and the terms, in one-half', async () => {
      backend()
      await reachDetails()
      const { $, statusCode } = await request('GET', '/keys/new/details')

      expect(statusCode).toBe(statusCodes.ok)
      expect($('.govuk-back-link').attr('href')).toBe('/keys/new')
      expect($('main .govuk-grid-column-one-half')).toHaveLength(1)
      expect(text($, 'main')).toContain(
        'A key for using a model on your own comes with limits:'
      )
      expect(text($, 'main')).toContain(
        'you can renew it 3 times, then you need a team client secret'
      )
    })

    test('has "Before you continue" as an h2 under the h1', async () => {
      backend()
      await reachDetails()
      const { $ } = await request('GET', '/keys/new/details')
      const levels = $('main h1, main h2, main h3')
        .map((_, heading) => `${heading.tagName} ${$(heading).text().trim()}`)
        .get()

      expect(levels).toEqual([
        'h1 What will you use GPT-4o for?',
        'h2 Before you continue'
      ])
    })

    test('names the model in the message, above the heading', async () => {
      backend()
      await reachDetails()
      const { $, statusCode } = await request('POST', '/keys/new/details', {
        purpose: '',
        agreeToTerms: 'true'
      })
      const html = $('main').html()

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(text($, '.govuk-error-summary__list a')).toBe(
        'Enter what you will use GPT-4o for'
      )
      expect(html.indexOf('govuk-error-summary')).toBeLessThan(
        html.indexOf('<h1')
      )
    })

    test('says to confirm the limits, and calls no backend', async () => {
      backend()
      await reachDetails()
      fetchMock.mockClear()
      const { statusCode, $ } = await request('POST', '/keys/new/details', {
        purpose: 'Testing'
      })
      const credentialCalls = fetchMock.mock.calls.filter(([url]) =>
        String(url).includes('/v1/credentials')
      )

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(text($, '.govuk-error-summary__list a')).toBe(
        'Confirm that you understand the limits'
      )
      expect(credentialCalls).toHaveLength(0)
    })

    test('keeps what was typed, and goes on when it is right', async () => {
      backend()
      await reachDetails()
      const bad = await request('POST', '/keys/new/details', {
        purpose: 'Testing'
      })
      const good = await request('POST', '/keys/new/details', {
        purpose: 'Testing',
        agreeToTerms: 'true'
      })

      expect(bad.$('#purpose').text()).toBe('Testing')
      expect(good.statusCode).toBe(statusCodes.seeOther)
      expect(good.headers.location).toBe('/keys/new/check')
    })
  })

  describe('the check page', () => {
    test('has a Back link, the answers with Change links', async () => {
      backend()
      await reachCheck()
      const { $, statusCode } = await request('GET', '/keys/new/check')
      const rows = $('.govuk-summary-list__row')
        .map((_, row) => $(row).find('dt').text().trim())
        .get()
      const changes = $('.govuk-summary-list__actions a')
        .map((_, a) => $(a).attr('href'))
        .get()

      expect(statusCode).toBe(statusCodes.ok)
      expect($('h1').text().trim()).toBe('Check your answers')
      expect($('.govuk-back-link').attr('href')).toBe('/keys/new/details')
      expect(rows).toEqual([
        'Model',
        'Access for',
        'What you will use it for',
        'Environment',
        'Limit',
        'Daily allowance',
        'Expires'
      ])
      expect(changes).toEqual(['/keys/new', '/keys/new/details'])
      expect(text($, 'main')).toContain('Evaluating for a pilot')
      expect(text($, 'main')).toContain('60 requests a minute')
      expect($('main .govuk-button')).toHaveLength(1)
      expect($('main .govuk-button').text().trim()).toBe(
        'Confirm and get my key'
      )
      expect($('main').text()).not.toMatch(/shown once|research/i)
    })

    test('says Development, and "Just me, on your own"', async () => {
      backend()
      await reachCheck()
      const { result } = await request('GET', '/keys/new/check')

      expect(result).toMatch(/Environment\s*<\/dt>\s*<dd[^>]*>\s*Development/)
      expect(result).toMatch(
        /Access for\s*<\/dt>\s*<dd[^>]*>\s*Just me, on your own/
      )
    })

    test('says the allowance with a thousands comma', async () => {
      backend()
      await reachCheck()
      const { $ } = await request('GET', '/keys/new/check')
      const row = $('.govuk-summary-list__row').filter(
        (_, element) =>
          $(element).find('dt').text().trim() === 'Daily allowance'
      )

      expect(row.find('dd').text().trim()).toBe('100,000 tokens')
    })

    test('reads the model once, before the key is made', async () => {
      backend()
      await reachCheck()
      fetchMock.mockClear()
      await request('POST', '/keys/new/check', {})
      const calls = fetchMock.mock.calls.map(
        ([url, init]) => `${init?.method ?? 'GET'} ${new URL(url).pathname}`
      )

      expect(calls.indexOf('GET /v1/models/gpt-4o')).toBeLessThan(
        calls.indexOf('POST /v1/credentials')
      )
      expect(calls.filter((call) => call.startsWith('GET /v1/models'))).toEqual(
        ['GET /v1/models/gpt-4o']
      )
    })

    test('makes no key when the model cannot be read', async () => {
      backend()
      await reachCheck()
      backend({
        'GET /v1/models/gpt-4o': reply(500, { code: 'internal-error' })
      })
      fetchMock.mockClear()
      const { statusCode } = await request('POST', '/keys/new/check', {})
      const made = fetchMock.mock.calls.some(
        ([url, init]) =>
          init?.method === 'POST' && String(url).includes('/v1/credentials')
      )

      expect(statusCode).toBe(statusCodes.internalServerError)
      expect(made).toBe(false)
    })

    test('reads the model only once when the key is refused', async () => {
      backend()
      await reachCheck()
      backend({
        'POST /v1/credentials': reply(409, { code: 'active-credential-exists' })
      })
      fetchMock.mockClear()
      const { statusCode } = await request('POST', '/keys/new/check', {})
      const modelReads = fetchMock.mock.calls.filter(([url]) =>
        String(url).includes('/v1/models/gpt-4o')
      )

      expect(statusCode).toBe(409)
      expect(modelReads).toHaveLength(1)
    })

    test.each([
      [
        'active-credential-exists',
        409,
        'You already have an active key for this model',
        true
      ],
      [
        'credential-expired-use-renew',
        409,
        'Your key for this model has expired. Renew it instead of ' +
          'requesting a new one.',
        true
      ],
      [
        'model-not-eligible',
        422,
        'This model is not available to try on your own',
        false
      ],
      [
        'model-not-deployed',
        403,
        'GPT-4o is not available to try on your own yet',
        false
      ],
      [
        'model-not-granted',
        403,
        'You do not have access to this model',
        false
      ],
      [
        'upstream-unavailable',
        502,
        'We could not issue a key right now. Try again.',
        false
      ],
      [
        'research-deployments-unavailable',
        502,
        'We could not issue a key right now. Try again.',
        false
      ]
    ])('says in words that %s', async (code, status, message, link) => {
      backend()
      await reachCheck()
      backend({
        'POST /v1/credentials': reply(status, {
          code,
          message: 'Backend wording that must not be shown'
        })
      })
      const { $, statusCode, result } = await request(
        'POST',
        '/keys/new/check',
        {}
      )

      expect(statusCode).toBe(status)
      expect(text($, '.govuk-error-summary__list')).toBe(message)
      expect($('title').text().trim()).toMatch(/^Error: /)
      expect($('main a[href="/keys"]')).toHaveLength(link ? 1 : 0)
      expect(result).not.toContain('Backend wording')
      expect(result).not.toMatch(/please|credential/i)
    })

    test('links to "Go to your keys" when a key already exists', async () => {
      backend()
      await reachCheck()
      backend({
        'POST /v1/credentials': reply(409, { code: 'active-credential-exists' })
      })
      const { $ } = await request('POST', '/keys/new/check', {})

      expect($('main a[href="/keys"]').text().trim()).toBe('Go to your keys')
    })

    test('shows the service problem page for any other fault', async () => {
      backend()
      await reachCheck()
      fetchMock.mockRejectOnce(new Error('the network went away'))
      fetchMock.mockResponseOnce('<html>not json</html>')
      const { statusCode, result } = await request(
        'POST',
        '/keys/new/check',
        {}
      )

      expect(statusCode).toBe(statusCodes.internalServerError)
      expect(result).toContain('Sorry, there is a problem with the service')
    })

    test('sends a person whose session ended to sign in', async () => {
      backend()
      await reachCheck()
      await request('POST', '/sign-out', {})
      const { statusCode, headers } = await request(
        'POST',
        '/keys/new/check',
        {}
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe('/sign-in?returnTo=%2Fkeys%2Fnew%2Fcheck')
    })
  })

  describe('Your key is ready, /keys/new/ready', () => {
    async function getReady () {
      backend()
      await reachCheck()
      const posted = await request('POST', '/keys/new/check', {})

      expect(posted.statusCode).toBe(statusCodes.seeOther)
      expect(posted.headers.location).toBe('/keys/new/ready')

      return request('GET', '/keys/new/ready')
    }

    test('is never cached, and keeps the key out of the title', async () => {
      const { $, statusCode, headers } = await getReady()

      expect(statusCode).toBe(statusCodes.ok)
      expect(headers['cache-control']).toEqual(
        expect.stringContaining('no-store')
      )
      expect($('title').text().trim()).toBe(
        'Your key is ready | AI Platform Portal'
      )
      expect($('title').text()).not.toContain('mock_test_secret')
      expect($('pre#show-secret-value').text()).toBe('mock_test_secret')
    })

    test('opens with a blue panel that is the one h1', async () => {
      const { $ } = await getReady()
      const panel = $('h1').closest('.govuk-panel')

      expect($('h1')).toHaveLength(1)
      expect($('h1').text().trim()).toBe('Your key is ready')
      expect(panel.hasClass('app-panel--blue')).toBe(true)
      expect(panel.hasClass('govuk-panel--confirmation')).toBe(true)
      expect(text($, '.govuk-panel__body')).toBe('GPT-4o')
    })

    test('warns to copy it now, and never says "shown once"', async () => {
      const { $, result } = await getReady()

      expect(text($, '.govuk-warning-text__text')).toBe(
        'Warning Copy it now. To see it again, you’ll need to give a reason.'
      )
      expect(result).not.toMatch(/shown once|Runs out|Rate limit/i)
    })

    test('has the Copy key control, hidden until script runs', async () => {
      const { $ } = await getReady()
      const copy = $('[data-testid="show-secret-copy"]')

      expect(copy.text().trim()).toBe('Copy key')
      expect(copy.attr('hidden')).toBeDefined()
      expect(copy.attr('data-copy-target')).toBe('show-secret-value')
    })

    test('lists Endpoint, Deployment name, API version, Limit', async () => {
      const { $ } = await getReady()
      const rows = $('.govuk-summary-list__row')
        .map((_, row) => $(row).text().replace(/\s+/g, ' ').trim())
        .get()

      expect(rows).toEqual([
        'Endpoint https://apim-aip-infradev.azure-api.net/research/openai/' +
          'deployments/gpt-4o/chat/completions?api-version=2024-05-01-preview',
        'Deployment name gpt-4o',
        'API version 2024-05-01-preview',
        'Limit 60 requests a minute',
        `Expires ${formatDate(EXPIRES_AT)}`
      ])
    })

    test('leaves out Limit and Expires when there are none', async () => {
      backend({
        'GET /v1/models/gpt-4o': { ...model, limitsDefault: undefined },
        'POST /v1/credentials': {
          ...issued,
          credential: { ...issued.credential, expiresAt: null }
        }
      })
      await reachCheck()
      await request('POST', '/keys/new/check', {})
      const { $ } = await request('GET', '/keys/new/ready')
      const keys = $('.govuk-summary-list__key')
        .map((_, key) => $(key).text().trim())
        .get()

      expect(keys).toEqual(['Endpoint', 'Deployment name', 'API version'])
    })

    test('shows the real gateway, not the model’s mock one', async () => {
      const { result } = await getReady()

      expect(result).toContain(
        'https://apim-aip-infradev.azure-api.net/research/openai/' +
          'deployments/gpt-4o/chat/completions'
      )
      expect(result).not.toContain('deploytestdefra')
      expect(result).not.toContain('mock-gateway.ai-platform.defra.gov.uk')
      expect(result).not.toContain('undefined')
    })

    test('has "Try it now", then one green "Go to your keys"', async () => {
      const { $ } = await getReady()
      const order = $(
        'main h2.govuk-heading-m, main [data-testid="show-secret-continue"]'
      )
        .map((_, element) => $(element).text().trim())
        .get()
      const green = $('main .govuk-button:not(.govuk-button--secondary)')

      expect(order).toEqual(['Try it now', 'Go to your keys'])
      expect($('[data-testid="code-examples"]')).toHaveLength(1)
      expect($('[data-testid="show-secret-continue"]').attr('href')).toBe(
        '/keys'
      )
      expect(green).toHaveLength(1)
    })

    test('has no inset, "What next" or guide links to nowhere', async () => {
      const { $ } = await getReady()

      expect($('.govuk-inset-text')).toHaveLength(0)
      expect($('main').text()).not.toMatch(/What next|quick start|Tell us how/)
      expect($('main a[href="#"]')).toHaveLength(0)
    })

    test('sits in the one-half column', async () => {
      const { $ } = await getReady()
      const column = $(
        '[data-testid="show-secret"] .govuk-grid-column-one-half'
      )

      expect(column).toHaveLength(1)
    })

    test('goes to Your keys on a second visit, then starts clean', async () => {
      await getReady()
      const again = await request('GET', '/keys/new/ready')
      const next = await request('GET', '/keys/new')

      expect(again.statusCode).toBe(statusCodes.found)
      expect(again.headers.location).toBe('/keys')
      expect(next.$('input[name="modelSlug"][checked]')).toHaveLength(0)
    })
  })
})
