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
import { expectTeamBar } from '../../../../fixtures/team-bar-helpers.js'
import {
  sampleTeam,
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

const USAGE_URL = `/teams/${sampleTeam.slug}/usage`
const USAGE_PATH = `${TEAM_PATH}/environments/infradev/usage`
const MODELS_PATH = '/v1/models?includeIneligible=true'

function usage (overrides = {}) {
  return {
    teamId: 'team-1',
    environment: 'infradev',
    source: 'log-analytics',
    period: { from: '2026-10-28', to: '2026-11-27', days: 30 },
    costBasis: { estimate: true, currency: 'USD', priceVersion: 'v1' },
    totals: {
      requests: 1234,
      promptTokens: 2_000_000,
      completionTokens: 300_000,
      totalTokens: 2_300_000,
      estimatedCost: 8.5
    },
    byDay: [
      {
        day: '2026-11-25',
        requests: 4,
        promptTokens: 100,
        completionTokens: 20,
        totalTokens: 120
      },
      {
        day: '2026-11-26',
        requests: 10,
        promptTokens: 400,
        completionTokens: 80,
        totalTokens: 480
      }
    ],
    byModel: [
      {
        modelSlug: 'gpt-4o',
        requests: 14,
        promptTokens: 500,
        completionTokens: 100,
        totalTokens: 600,
        estimatedCost: 8.5
      }
    ],
    unpricedModels: [],
    ...overrides
  }
}

function text ($, selector) {
  return $(selector).text().replace(/\s+/g, ' ').trim()
}

describe('the team’s Usage page (sheet 06)', () => {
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
      [`GET ${USAGE_PATH}?days=30`]: usage(),
      [`GET ${MODELS_PATH}`]: {
        items: [{ slug: 'gpt-4o', displayName: 'GPT-4o' }]
      },
      ...routes
    })
  }

  function get (url = USAGE_URL) {
    return server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(cookies) }
    })
  }

  test('has a plain Usage heading, with the team bar and menu', async () => {
    backend()

    const response = await get()
    const $ = load(response.result)

    expect(response.statusCode).toBe(statusCodes.ok)
    expect($('h1').text().trim()).toBe('Usage')
    expectTeamBar($)
    expect(
      $('nav[aria-label="Team"] [aria-current="page"]').text().trim()
    ).toBe('Usage')
  })

  test('says the tokens and the period, and names the model', async () => {
    backend()

    const $ = load((await get()).result)

    expect(text($, '[data-testid="usage-tokens-sentence"]')).toBe(
      '2,300,000 tokens from 28 October 2026 to 26 November 2026.'
    )
    expect(text($, '[data-testid="usage-by-model"]')).toContain('GPT-4o')
    expect(text($, '[data-testid="usage-by-model"]')).not.toContain('gpt-4o')
  })

  test('keeps a model’s slug when the catalogue cannot be read', async () => {
    backend({ [`GET ${MODELS_PATH}`]: reply(502, {}) })

    const $ = load((await get()).result)

    expect(text($, '[data-testid="usage-by-model"]')).toContain('gpt-4o')
  })

  test('shows the day chart, hidden from assistive technology', async () => {
    backend()

    const $ = load((await get()).result)

    expect($('[data-testid="usage-day-chart"] svg').length).toBe(1)
    expect(
      $('[data-testid="usage-day-chart"] svg').attr('aria-hidden')
    ).toBe('true')
  })

  test(
    'gives a table of the same day numbers, behind "Show tokens each ' +
      'day as a table"',
    async () => {
      backend()

      const $ = load((await get()).result)
      const details = $('[data-testid="usage-day-table-details"]')

      expect(details.find('summary').text().trim()).toBe(
        'Show tokens each day as a table'
      )
      expect($('[data-testid="usage-day-table"] tbody tr')).toHaveLength(2)
      expect(
        text($, '[data-testid="usage-day-table"] tbody tr').replace(/\s/g, '')
      ).toContain('120')
    }
  )

  test(
    'gives the model table Model, Tokens, Calls and Estimated cost',
    async () => {
      backend()

      const $ = load((await get()).result)
      const headers = $('[data-testid="usage-by-model"] th[scope="col"]')
        .map((_, cell) => $(cell).text().trim())
        .get()

      expect(headers).toEqual(['Model', 'Tokens', 'Calls', 'Estimated cost'])
      expect(text($, '[data-testid="usage-by-model"] tbody tr')).toContain(
        '14'
      )
      expect(text($, '[data-testid="usage-by-model"] tbody tr')).toContain(
        '$8.50'
      )
    }
  )

  test('says the cost, with no month name and no forecast', async () => {
    backend()

    const $ = load((await get()).result)

    expect(text($, '[data-testid="usage-cost-sentence"]')).toBe(
      'About $8.50 in the last 30 days.'
    )
    expect(text($, '[data-testid="usage-cost-note"]')).toBe(
      'Estimates from list prices. Your team is not charged.'
    )
  })

  test(
    'says a cost with no price is not available, never 0, and names ' +
      'the model',
    async () => {
      backend({
        [`GET ${USAGE_PATH}?days=30`]: usage({
          totals: { ...usage().totals, estimatedCost: null },
          byModel: [{ ...usage().byModel[0], estimatedCost: null }],
          unpricedModels: ['gpt-4o']
        })
      })

      const $ = load((await get()).result)

      expect(text($, '[data-testid="usage-cost-sentence"]')).toBe(
        'The estimated cost for the last 30 days is not available.'
      )
      expect(text($, '[data-testid="usage-unpriced"]')).toContain('GPT-4o')
      expect(text($, '[data-testid="usage-unpriced"]')).toContain(
        'the total estimated cost is not available'
      )
    }
  )

  test(
    'keeps an unpriced model’s slug when the catalogue cannot be read',
    async () => {
      backend({
        [`GET ${MODELS_PATH}`]: reply(502, {}),
        [`GET ${USAGE_PATH}?days=30`]: usage({
          totals: { ...usage().totals, estimatedCost: null },
          byModel: [{ ...usage().byModel[0], estimatedCost: null }],
          unpricedModels: ['gpt-4o']
        })
      })

      const $ = load((await get()).result)

      expect(text($, '[data-testid="usage-unpriced"]')).toContain('gpt-4o')
    }
  )

  test('says there was no usage, and shows no chart or tables', async () => {
    backend({
      [`GET ${USAGE_PATH}?days=30`]: usage({
        totals: {
          requests: 0,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          estimatedCost: 0
        },
        byModel: [],
        byDay: []
      })
    })

    const $ = load((await get()).result)

    expect(text($, '[data-testid="usage-empty"]')).toBe(
      'No usage in the last 30 days.'
    )
    expect($('[data-testid="usage-day-chart"]')).toHaveLength(0)
    expect($('[data-testid="usage-by-model"]')).toHaveLength(0)
    expect($('[data-testid="usage-tokens-sentence"]')).toHaveLength(0)
    expect($('[data-testid="usage-cost-sentence"]')).toHaveLength(0)
  })

  test('says so when the figures are examples, and not otherwise', async () => {
    backend({ [`GET ${USAGE_PATH}?days=30`]: usage({ source: 'mock' }) })

    expect(
      load((await get()).result)('[data-testid="usage-mock-notice"]')
    ).toHaveLength(1)

    backend()

    expect(
      load((await get()).result)('[data-testid="usage-mock-notice"]')
    ).toHaveLength(0)
  })

  test(
    'offers the period as a titled drop-down and an always-shown grey ' +
      'Show button, no auto-submit',
    async () => {
      backend()

      const $ = load((await get()).result)
      const form = $('[data-testid="usage-period-form"]')

      expect(form.attr('action')).toBe(USAGE_URL)
      expect(form.attr('method')).toBe('get')
      expect(form.find('label[for="days"]').text().trim()).toBe('Period')
      expect(
        form
          .find('option')
          .map((_, option) => $(option).text())
          .get()
      ).toEqual(['Last 7 days', 'Last 30 days', 'Last 90 days'])
      expect(form.find('option[selected]').text()).toBe('Last 30 days')

      const button = $('[data-testid="usage-period-show"]')

      expect(button.closest('noscript')).toHaveLength(0)
      expect(button.hasClass('govuk-button--secondary')).toBe(true)
      expect(form.attr('data-auto-submit')).toBeUndefined()
    }
  )

  test.each([
    ['?days=7', 7],
    ['?days=90', 90]
  ])('asks the backend for the period in %s', async (query, days) => {
    backend({
      [`GET ${TEAM_PATH}/environments/infradev/usage?days=${days}`]: usage()
    })

    const response = await get(`${USAGE_URL}${query}`)

    expect(response.statusCode).toBe(statusCodes.ok)
    expect(
      fetchMock.mock.calls.some(([request]) =>
        String(request.url ?? request).endsWith(
          `/environments/infradev/usage?days=${days}`
        )
      )
    ).toBe(true)
  })

  test('asks for 30 days when the address asks for anything else', async () => {
    backend()

    const response = await get(`${USAGE_URL}?days=999%3B%20drop`)

    expect(response.statusCode).toBe(statusCodes.ok)
  })

  test(
    'keeps each table in a labelled, focusable region that scrolls on ' +
      'its own',
    async () => {
      backend()

      const $ = load((await get()).result)

      for (const testId of ['usage-by-model', 'usage-day-table']) {
        const region = $(`[data-testid="${testId}"]`).closest(
          '.app-table-scroll'
        )

        expect(region).toHaveLength(1)
        expect(region.attr('role')).toBe('region')
        expect(region.attr('tabindex')).toBe('0')
        expect(region.attr('aria-label')).toBeTruthy()
      }
    }
  )

  test('remembers the team for the old chooser and Environments', async () => {
    backend({
      'GET /v1/teams': { items: [sampleTeam] }
    })

    await get()

    const response = await server.inject({
      method: 'GET',
      url: '/usage',
      headers: { cookie: cookieHeader(cookies) }
    })

    expect(response.headers.location).toBe(USAGE_URL)
  })

  test(
    'is the same 404 for a team that is not the person’s as for one ' +
      'that does not exist',
    async () => {
      backend({ [`GET ${TEAM_PATH}`]: reply(404, { code: 'not-a-member' }) })

      const response = await get()

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect(load(response.result)('h1').text()).toContain('Page not found')
    }
  )

  test('says usage is not available for a team with no source', async () => {
    backend({
      [`GET ${USAGE_PATH}?days=30`]: reply(404, {
        code: 'usage-not-available'
      })
    })

    const response = await get()
    const $ = load(response.result)

    expect(response.statusCode).toBe(statusCodes.notFound)
    expect($('h1').text()).toContain('Usage is not available yet')
    expect($('a.govuk-button').attr('href')).toBe(`/teams/${sampleTeam.slug}`)
  })

  test(
    'shows the shared not-found page when the usage read returns another 404',
    async () => {
      backend({
        [`GET ${USAGE_PATH}?days=30`]: reply(404, {
          code: 'environment-not-available'
        })
      })

      const response = await get()
      const $ = load(response.result)

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect($('h1').text()).toContain('Page not found')
    }
  )

  test(
    'says usage is not available just now when the backend fails, with ' +
      'a way to try again, keeping the period chosen',
    async () => {
      backend({
        [`GET ${USAGE_PATH}?days=90`]: reply(502, {
          code: 'upstream-unavailable'
        })
      })

      const response = await get(`${USAGE_URL}?days=90`)
      const $ = load(response.result)

      expect(response.statusCode).toBe(statusCodes.serviceUnavailable)
      expect($('h1').text()).toContain('not available right now')
      expect($('a.govuk-button').attr('href')).toBe(`${USAGE_URL}?days=90`)
    }
  )

  test(
    'is a fault the page explains, not the generic error page, when the ' +
      'team itself cannot be read just now',
    async () => {
      backend({
        [`GET ${TEAM_PATH}`]: reply(502, { code: 'upstream-unavailable' })
      })

      const response = await get(`${USAGE_URL}?days=7`)
      const $ = load(response.result)

      expect(response.statusCode).toBe(statusCodes.serviceUnavailable)
      expect($('h1').text()).toContain('not available right now')
      expect($('a.govuk-button').attr('href')).toBe(`${USAGE_URL}?days=7`)
    }
  )

  test(
    'shows the service problem page, not a refusal, for a fault the ' +
      'page cannot explain',
    async () => {
      backend({
        [`GET ${USAGE_PATH}?days=30`]: reply(400, { code: 'bad-request' })
      })

      const response = await get()
      const $ = load(response.result)

      expect(response.statusCode).toBe(statusCodes.internalServerError)
      expect($('h1').text()).toContain(
        'Sorry, there is a problem with the service'
      )
    }
  )

  test(
    'is also the generic error page, not a refusal, when the team ' +
      'itself cannot be read for a reason the page cannot explain',
    async () => {
      backend({
        [`GET ${TEAM_PATH}`]: reply(403, { code: 'forbidden' })
      })

      const response = await get()
      const $ = load(response.result)

      expect(response.statusCode).toBe(statusCodes.internalServerError)
      expect($('h1').text()).toContain(
        'Sorry, there is a problem with the service'
      )
    }
  )

  test('needs a signed-in person', async () => {
    const response = await server.inject({ method: 'GET', url: USAGE_URL })

    expect(response.statusCode).toBe(statusCodes.found)
  })
})
