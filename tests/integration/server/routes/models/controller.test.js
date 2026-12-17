import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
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

const sampleModel = {
  slug: 'gpt-4o',
  displayName: 'GPT-4o',
  provider: 'openai',
  family: 'gpt-4o',
  version: '2024-08-06',
  description: 'Multimodal OpenAI model.',
  region: 'uksouth',
  regions: ['uksouth'],
  dataZone: 'uk',
  eligible: true,
  researchAvailable: true,
  tiers: ['research', 'team'],
  skus: [
    { name: 'Standard', tiers: ['team'], regions: ['uksouth'] },
    { name: 'Standard', tiers: ['research'], regions: ['uksouth'] }
  ],
  useCases: ['Chat assistants', 'Summarising documents', 'Reading images'],
  deploymentName: 'gpt-4o',
  apiVersion: '2024-05-01-preview',
  limitsDefault: { requestsPerMinute: 60, tokensPerDay: 100000 }
}

const researchOnlyModel = {
  ...sampleModel,
  slug: 'gpt-5-mini',
  displayName: 'GPT-5 mini',
  tiers: ['research'],
  regions: ['swedencentral'],
  skus: [
    {
      name: 'DataZoneStandard',
      tiers: ['research'],
      regions: ['swedencentral']
    }
  ],
  useCases: ['Chat assistants', 'Writing code']
}

// Only a worldwide deployment, so it is never usable, even in a UK region.
const worldwideOnlyModel = {
  ...sampleModel,
  slug: 'gpt-5-nano',
  displayName: 'GPT-5 nano',
  researchAvailable: false,
  skus: [
    {
      name: 'GlobalStandard',
      tiers: ['research', 'team'],
      regions: ['uksouth']
    }
  ],
  useCases: ['Simple chat']
}

const swedenModel = {
  ...sampleModel,
  slug: 'gpt-4-1-nano',
  displayName: 'GPT-4.1 nano',
  researchAvailable: false,
  tiers: ['team'],
  skus: [{ name: 'Standard', tiers: ['team'], regions: ['swedencentral'] }],
  regions: ['swedencentral'],
  useCases: ['Prototyping', 'Simple chat']
}

const usModel = {
  ...sampleModel,
  slug: 'gpt-4-1-mini',
  displayName: 'GPT-4.1 mini',
  researchAvailable: false,
  tiers: ['team'],
  skus: [{ name: 'Standard', tiers: ['team'], regions: ['eastus'] }],
  regions: ['eastus'],
  useCases: ['Summarising documents']
}

const teamOnlyModel = {
  ...sampleModel,
  slug: 'team-only',
  displayName: 'Team only model',
  researchAvailable: false,
  tiers: ['team']
}

// Offered to research by the catalogue, in the UK, but research has not
// deployed it.
const notDeployedModel = {
  ...sampleModel,
  slug: 'o3-mini',
  displayName: 'o3-mini',
  researchAvailable: false,
  useCases: ['Reasoning']
}

const duplicateModel = {
  ...sampleModel,
  slug: 'gpt-4o-2',
  displayName: 'GPT-4o (capacity 2)'
}

const embeddingModel = {
  ...sampleModel,
  slug: 'text-embedding-ada-002',
  displayName: 'text-embedding-ada-002',
  eligible: false,
  researchAvailable: false,
  eligibilityReason: 'Embeddings are not supported on the platform yet.',
  tiers: [],
  skus: [],
  useCases: []
}

const catalogue = {
  items: [
    sampleModel,
    researchOnlyModel,
    worldwideOnlyModel,
    swedenModel,
    usModel,
    notDeployedModel,
    duplicateModel,
    embeddingModel
  ]
}

function rowFor (result, displayName) {
  const rows = result.split('data-testid="model-table-row"').slice(1)

  return rows.find((row) => row.includes(`>${displayName}</a>`))
}

describe('the models page', () => {
  const researchEnvironment = config.get('researchEnvironment')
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

  afterEach(() => {
    config.set('researchEnvironment', researchEnvironment)
  })

  async function getModels (url = '/models', cookies) {
    fetchMock.mockResponseOnce(JSON.stringify(catalogue))

    return server.inject({
      method: 'GET',
      url,
      headers: cookies ? { cookie: cookieHeader(cookies) } : {}
    })
  }

  describe('GET /models, 10 to a page', () => {
    const many = (count, prefix, extra) =>
      Array.from({ length: count }, (_, index) => ({
        ...sampleModel,
        slug: `${prefix.toLowerCase()}-${String(index + 1).padStart(2, '0')}`,
        displayName: `${prefix} ${String(index + 1).padStart(2, '0')}`,
        ...extra
      }))
    const big = {
      items: [
        ...many(23, 'Chat', {}),
        ...many(14, 'Later', { eligible: false, eligibilityReason: 'Soon' })
      ]
    }
    const get = (url) => {
      fetchMock.mockResponseOnce(JSON.stringify(big))

      return server.inject({ method: 'GET', url })
    }
    const names = (html) =>
      [
        ...html.matchAll(
          /data-testid="model-table-row"[\s\S]*?>(Chat \d\d)<\/a>/g
        )
      ].map((match) => match[1])

    test(
      'shows the first 10 available models with a count, and the ' +
        'pagination to the rest',
      async () => {
        const { result } = await get('/models')
        const $ = load(result)

        expect(names(result)).toHaveLength(10)
        expect(names(result)[0]).toBe('Chat 01')
        expect(
          $('[data-testid="table-pagination-summary"]').first().text()
        ).toBe('Showing 1 to 10 of 23 models')
        expect($('.govuk-pagination__next a').first().attr('href')).toBe(
          '/models?page=2#models-table'
        )
      }
    )

    test(
      'shows the page asked for, and ' + 'ignores a Show choice in the links',
      async () => {
        const { result } = await get('/models?page=3')
        const second = load((await get('/models?show=team&page=2')).result)

        expect(names(result)).toEqual(['Chat 21', 'Chat 22', 'Chat 23'])
        expect(
          second('.govuk-pagination__next a').first().attr('href')
        ).toBe('/models?page=3#models-table')
      }
    )

    test(
      'pages the not available list on its own, 10 to a page, without ' +
        'moving the models',
      async () => {
        const first = load((await get('/models')).result)
        const second = load((await get('/models?notAvailablePage=2')).result)
        const rows = ($) =>
          $('[data-testid="models-not-available"] .govuk-summary-list__row')

        expect(rows(first)).toHaveLength(10)
        expect(rows(second)).toHaveLength(4)
        expect(
          first('[data-testid="table-pagination-summary"]').last().text()
        ).toBe('Showing 1 to 10 of 14 models that are not available yet')
        expect(first('.govuk-pagination__next a').last().attr('href')).toBe(
          '/models?notAvailablePage=2#models-not-available-heading'
        )
        expect(names(second.html())).toHaveLength(10)
      }
    )

    test('shows the first page for a page that is not a number', async () => {
      const { result } = await get('/models?page=abc')

      expect(names(result)[0]).toBe('Chat 01')
    })
  })

  describe('GET /models', () => {
    test('is public and has the heading and the lead', async () => {
      const { statusCode, result } = await getModels()
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('>Model catalogue</h1>')
      expect($('title').text().trim()).toBe(
        'Model catalogue | AI Platform Portal'
      )
      expect($('main .govuk-body-l').text()).toBe(
        'Models approved for use at Defra.'
      )
    })

    test('has no buttons at the top and no filter', async () => {
      const { result } = await getModels()
      const $ = load(result)

      expect($('main .govuk-button')).toHaveLength(0)
      expect($('main form')).toHaveLength(0)
      expect($('main select')).toHaveLength(0)
      expect(result).not.toContain('Add models to a team')
      expect(result).not.toMatch(/Try a model on your own for \d+ days/)
      expect(result).not.toContain('Apply')
      expect(result).not.toContain('models-clear-filters')
    })

    test('says every model runs in the UK or the EU, in grey', async () => {
      const { result } = await getModels()
      const $ = load(result)
      const note = $('[data-testid="models-region-note"]')

      expect(note.text()).toBe('Every model runs in the UK or the EU.')
      expect(note.hasClass('app-secondary-text')).toBe(true)
      expect(
        note.prevAll('table, #models-table, [data-testid="model-table"]').length
      ).toBeGreaterThan(0)
    })

    test(
      'asks the backend for the whole catalogue, ineligible models ' +
        'included, with no tier or provider, and makes no other call',
      async () => {
        await getModels()

        expect(fetchMock).toHaveBeenCalledWith(
          expect.stringMatching(/\/v1\/models\?includeIneligible=true$/),
          expect.anything()
        )
        expect(fetchMock).toHaveBeenCalledTimes(1)
      }
    )

    test(
      'has the columns Model, Good for, For a team and On your own, and ' +
        'no tags',
      async () => {
        const { result } = await getModels()
        const $ = load(result)

        expect(
          $('[data-testid="model-table"] th[scope="col"]')
            .map((_, th) => $(th).text().trim())
            .get()
        ).toEqual(['Model', 'Good for', 'For a team', 'On your own'])
        expect(result).not.toContain('govuk-tag--')
      }
    )

    test('says what each model is good for', async () => {
      const { result } = await getModels()

      expect(rowFor(result, 'GPT-4o')).toContain(
        'Chat assistants, summarising documents, reading images'
      )
    })

    // The cells after the name, as "good for", "for a team" and "on your own".
    function cellsOf (result, displayName) {
      const $ = load(`<table><tbody><tr data-testid="model-table-row">${rowFor(
        result,
        displayName
      )}`)

      return $('td')
        .map((_, cell) => $(cell).text().trim())
        .get()
        .slice(1)
    }

    test(
      'says Yes for a team and Yes on your own for a model that runs in ' +
        'the UK or EU and can be tried',
      async () => {
        const { result } = await getModels()

        expect(cellsOf(result, 'GPT-4o')).toEqual(['Yes', 'Yes'])
      }
    )

    test('says Yes for a team for a team SKU in Sweden Central', async () => {
      const { result } = await getModels()

      expect(cellsOf(result, 'GPT-4.1 nano')).toEqual(['Yes', 'Not yet'])
    })

    test(
      'says Not yet for a team for a model with no team SKU, and Yes ' +
        'to try it in Sweden Central',
      async () => {
        const { result } = await getModels()

        expect(cellsOf(result, 'GPT-5 mini')).toEqual(['Not yet', 'Yes'])
      }
    )

    test('says Not yet for a team whose team SKU is in the US', async () => {
      const { result } = await getModels()

      expect(cellsOf(result, 'GPT-4.1 mini')).toEqual(['Not yet', 'Not yet'])
    })

    test('says Not yet to both for a worldwide-only model', async () => {
      const { result } = await getModels()

      expect(cellsOf(result, 'GPT-5 nano')).toEqual(['Not yet', 'Not yet'])
    })

    test('has the model as the only link in a row, no region', async () => {
      const { result } = await getModels()
      const row = rowFor(result, 'GPT-4o')

      expect(row.match(/<a /g)).toHaveLength(1)
      expect(row).toContain('href="/models/gpt-4o"')
      expect(row).not.toContain('/connect/')
      expect(row).not.toContain('/keys/new')
      expect(result).not.toContain('Runs in the UK or EU')
      expect(result).not.toContain('Not for teams yet')
    })

    test('hides a capacity duplicate', async () => {
      const { result } = await getModels()

      expect(result).not.toContain('GPT-4o (capacity 2)')
    })

    test(
      'puts an ineligible model under "Not available yet", in bold, ' +
        'with its reason',
      async () => {
        const { result } = await getModels()

        expect(result).toContain('>Not available yet</h2>')
        expect(result).toMatch(
          new RegExp(
            /govuk-summary-list__key[^>]*>\s*text-embedding-ada-002\s*/.source +
              /<\/dt>\s*<dd[^>]*>\s*/.source +
              /Embeddings are not supported on the platform yet\./.source
          )
        )
        expect(result).not.toContain('>text-embedding-ada-002</a>')
      }
    )

    test(
      'falls back to "Not approved yet" when the catalogue gives no ' +
        'reason',
      async () => {
        fetchMock.mockResponseOnce(
          JSON.stringify({
            items: [{ ...embeddingModel, eligibilityReason: undefined }]
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url: '/models'
        })

        expect(result).toContain('Not approved yet')
      }
    )

    test('says Retired for a retired model', async () => {
      fetchMock.mockResponseOnce(
        JSON.stringify({
          items: [
            {
              ...embeddingModel,
              eligibilityReason: undefined,
              lifecycle: { status: 'retired' }
            }
          ]
        })
      )

      const { result } = await server.inject({ method: 'GET', url: '/models' })

      expect(result).toMatch(/govuk-summary-list__value[^>]*>\s*Retired\s*</)
    })

    test('says "Not yet" to try a model that is not deployed', async () => {
      const { result } = await getModels()

      expect(cellsOf(result, 'o3-mini')).toEqual(['Yes', 'Not yet'])
    })

    test(
      'does not work research ' + 'availability out from the catalogue',
      async () => {
        fetchMock.mockResponseOnce(
          JSON.stringify({
            items: [{ ...sampleModel, researchAvailable: undefined }]
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url: '/models'
        })

        expect(cellsOf(result, 'GPT-4o')).toEqual(['Yes', 'Not yet'])
      }
    )

    test(
      'follows the existing error handling when the backend cannot ' +
        'read what research has deployed (502)',
      async () => {
        fetchMock.mockResponseOnce(
          JSON.stringify({
            code: 'research-deployments-unavailable',
            message: 'Cannot read'
          }),
          { status: 502 }
        )

        const { statusCode, result } = await server.inject({
          method: 'GET',
          url: '/models'
        })

        expect(statusCode).toBe(statusCodes.internalServerError)
        expect(result).toContain('Sorry, there is a problem with the service')
      }
    )

    test('says "None yet." in place of an empty table', async () => {
      fetchMock.mockResponseOnce(JSON.stringify({ items: [] }))

      const { result } = await server.inject({ method: 'GET', url: '/models' })
      const $ = load(result)

      expect($('[data-testid="model-table-empty"]').text()).toBe('None yet.')
      expect($('table')).toHaveLength(0)
    })

    test('ignores a "show" and the old provider and tier filters', async () => {
      const { statusCode, result } = await getModels(
        '/models?show=team&provider=openai&tier=research'
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('>GPT-5 mini</a>')
      expect(result).toContain('>GPT-4o</a>')
    })

    // The page offers what a model can do, not what a person may do, so a
    // person with only their own keys, a team member and a team admin all see
    // the same page and make no team lookup: who is in which team is the next
    // step's business (choosing a team).
    test(
      'is the same signed in as ' + 'signed out, and looks up no team',
      async () => {
        const cookies = await signInViaOidc(server, fetchMock)
        const signedOut = await getModels()
        const signedIn = await getModels('/models', cookies)

        expect(signedIn.statusCode).toBe(statusCodes.ok)
        expect(cellsOf(signedIn.result, 'GPT-4o')).toEqual(['Yes', 'Yes'])
        expect(rowFor(signedIn.result, 'GPT-4.1 nano')).toBe(
          rowFor(signedOut.result, 'GPT-4.1 nano')
        )
        expect(fetchMock).not.toHaveBeenCalledWith(
          expect.stringContaining('/v1/teams'),
          expect.anything()
        )
      }
    )
  })

  describe('GET /models/{slug}', () => {
    // The model's page reads the model, then the list. The real single-model
    // answer has no `researchAvailable`; only the list carries it.
    async function getDetail (model = sampleModel, cookies) {
      const { researchAvailable, ...detail } = model

      fetchMock.mockResponseOnce(JSON.stringify(detail))
      fetchMock.mockResponseOnce(JSON.stringify({ items: [model] }))

      return server.inject({
        method: 'GET',
        url: `/models/${model.slug}`,
        headers: cookies ? { cookie: cookieHeader(cookies) } : {}
      })
    }

    test(
      'is public, with a back link, the provider above the name, and ' +
        'what it is good for',
      async () => {
        const { statusCode, result } = await getDetail()

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toMatch(/href="\/models"[^>]*>\s*Back\s*<\/a>/)
        expect(result).toMatch(
          /govuk-caption-xl[^>]*>OpenAI<\/span>\s*<h1[^>]*>GPT-4o<\/h1>/
        )
        expect(result).toContain(
          'Good for chat assistants, summarising documents and reading images.'
        )
      }
    )

    test(
      'offers "Add to a team" and "Try it on your own" with the model ' +
        'for one that runs in the UK or EU',
      async () => {
        const { result } = await getDetail()

        expect(result).toMatch(
          new RegExp(
            /href="\/connect\/team\/start\?modelSlug=gpt-4o"[^>]*>/.source +
              /\s*Add to a team\s*<\/a>/.source
          )
        )
        expect(result).toMatch(
          new RegExp(
            /href="\/keys\/new\?modelSlug=gpt-4o"[^>]*>/.source +
              /Try it on your own<\/a>/.source
          )
        )
      }
    )

    test('puts the lead in two-thirds, as reading text', async () => {
      const { result } = await getDetail()
      const $ = load(result)

      expect(
        $('[data-testid="model-good-for"]').closest(
          '.govuk-grid-column-two-thirds'
        )
      ).toHaveLength(1)
    })

    test('puts the actions before "How you can use it"', async () => {
      const { result } = await getDetail()

      expect(result.indexOf('Add to a team')).toBeGreaterThan(-1)
      expect(result.indexOf('Add to a team')).toBeLessThan(
        result.indexOf('How you can use it')
      )
    })

    test(
      'says what each kind of access means, and that the version will ' +
        'not change',
      async () => {
        const { result } = await getDetail()
        const $ = load(result)
        const rows = $(
          '[data-testid="model-use-rows"] .govuk-summary-list__row'
        )
          .map((_, row) => $(row).text().replace(/\s+/g, ' ').trim())
          .get()

        expect(result).toContain('>How you can use it</h2>')
        expect(rows).toEqual([
          'In a team A deployment for your team, in UK South.',
          'On your own A key for 7 days. Calls may run in the UK or the ' +
            'EU, so do not send OFFICIAL-SENSITIVE data.',
          'Version 2024-08-06. It will not change.'
        ])
        expect($('[data-testid="model-use-rows"] a')).toHaveLength(0)
        expect(result).not.toMatch(
          /client secret through|Shared by the team|Pinned/
        )
      }
    )

    test('says only "It will not change." with no known version', async () => {
      const { result } = await getDetail({ ...sampleModel, version: undefined })

      expect(result).toMatch(
        /Version\s*<\/dt>\s*<dd[^>]*>\s*It will not change\./
      )
    })

    test.each([
      ['swedencentral', 'Sweden Central'],
      ['northeurope', 'North Europe'],
      ['westeurope', 'West Europe'],
      ['ukwest', 'UK West'],
      ['SwedenCentral', 'Sweden Central']
    ])(
      'names the region, %s, a team deployment would run in',
      async (region, label) => {
        const { result } = await getDetail({
          ...swedenModel,
          regions: undefined,
          skus: [
            { name: 'DataZoneStandard', tiers: ['team'], regions: [region] }
          ]
        })

        expect(result).toContain(
          `A deployment for your team, in ${label}.`
        )
        expect(result).toMatch(
          new RegExp(
            /href="\/connect\/team\/start\?modelSlug=gpt-4-1-nano"[^>]*>/
              .source + /\s*Add to a team\s*<\/a>/.source
          )
        )
      }
    )

    test(
      'has no "Add to a team" button, and says "Not for teams yet", ' +
        'for a model with no team SKU',
      async () => {
        const { result } = await getDetail(researchOnlyModel)

        expect(result).not.toContain('/connect/team/start')
        expect(result).toContain('Not for teams yet')
        expect(result).toContain('Try it on your own')
      }
    )

    test(
      'has no "Add to a team" button, and says "Not in the UK or EU ' +
        'yet", for a model whose team SKU is in the US',
      async () => {
        const { result } = await getDetail(usModel)

        expect(result).not.toContain('/connect/team/start')
        expect(result).toContain('Not in the UK or EU yet')
      }
    )

    test(
      'offers neither action for a ' + 'model with only a worldwide SKU',
      async () => {
        const { result } = await getDetail(worldwideOnlyModel)

        expect(result).not.toContain('/connect/team/start')
        expect(result).not.toContain('/keys/new')
        expect(result).not.toContain('Try it on your own')
        expect(result).toContain('Not in the UK or EU yet')
        expect(result).toContain('Not available to try on your own yet.')
      }
    )

    test(
      'has no "Try it on your own" link for a model that cannot be ' + 'tried',
      async () => {
        const { result } = await getDetail(teamOnlyModel)

        expect(result).not.toContain('/keys/new')
        expect(result).toContain('Add to a team')
        expect(result).toContain('Not available to try on your own yet.')
      }
    )

    test(
      'has no "Try it on your own" link for an eligible model research ' +
        'has not deployed',
      async () => {
        const { statusCode, result } = await getDetail(notDeployedModel)

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).not.toContain('/keys/new')
        expect(result).not.toContain('Try it on your own')
        expect(result).toContain('Not available to try on your own yet.')
        expect(result).toContain('/connect/team/start?modelSlug=o3-mini')
      }
    )

    test('asks the list for whether the model can be tried', async () => {
      await getDetail()

      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/v1\/models\?includeIneligible=true$/),
        expect.anything()
      )
    })

    test(
      'does not hide a failed read ' + 'of the list, whatever its code',
      async () => {
        fetchMock.mockResponseOnce(JSON.stringify(sampleModel))
        fetchMock.mockResponseOnce(
          JSON.stringify({
            code: 'research-deployments-unavailable',
            message: 'Cannot read'
          }),
          { status: 502 }
        )

        const { statusCode } = await server.inject({
          method: 'GET',
          url: '/models/gpt-4o'
        })

        expect(statusCode).toBe(statusCodes.internalServerError)
      }
    )

    test(
      'has neither action, and says why, for a model that is not ' +
        'available',
      async () => {
        const { statusCode, result } = await getDetail(embeddingModel)

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).not.toContain('/connect/team/start')
        expect(result).not.toContain('/keys/new')
        expect(result).toContain(
          'Not available yet. Embeddings are not supported on the platform yet.'
        )
      }
    )

    test(
      'does not promise a team deployment for an ineligible model that ' +
        'keeps its team SKU',
      async () => {
        const { result } = await getDetail({
          ...sampleModel,
          eligible: false,
          eligibilityReason: 'Withdrawn for review.'
        })

        expect(result).toContain('Not available yet. Withdrawn for review.')
        expect(result).not.toContain('A deployment just for your team')
        expect(result).toContain('Not available to add to a team yet.')
        expect(result).toContain('Not available to try on your own yet.')
        expect(result).not.toContain('/connect/team/start')
      }
    )

    test('leaves out the lead when the model has no use cases', async () => {
      const { result } = await getDetail({ ...sampleModel, useCases: [] })

      expect(result).not.toContain('Good for')
    })

    test(
      'shows the real gateway request with the code tabs, then one ' +
        'line on what is needed',
      async () => {
        const { result } = await getDetail({
          ...sampleModel,
          apiProfile: 'chat-completions'
        })

        expect(result).toContain('>Call it from your code</h2>')
        expect(result).toContain(
          'https://apim-aip-infradev.azure-api.net/research/openai/deployments/gpt-4o/chat/completions'
        )
        expect(result).toContain('Copy code')
        expect(result).toContain(
          'You need a client secret or a key before this will work.'
        )
        expect(result).not.toContain('request shape for the research tier')
      }
    )

    test(
      'follows the configured research ' + 'environment for the host',
      async () => {
        config.set('researchEnvironment', 'sandbox')

        const { result } = await getDetail()

        expect(result).toContain(
          'https://deploytestdefra.azure-api.net/research/'
        )
      }
    )

    test(
      'does not show the old summary, ' + 'tags or best-practice links',
      async () => {
        const { result } = await getDetail({
          ...sampleModel,
          links: [{ text: 'Best practice guide', href: '/help/best-practice' }]
        })

        expect(result).not.toContain('Requests per minute')
        expect(result).not.toContain('Tokens per day')
        expect(result).not.toContain('Connect to this model')
        expect(result).not.toContain('Best practice')
        expect(result).not.toContain('hosted by')
      }
    )

    test('is the same, with the same actions, when signed in', async () => {
      const cookies = await signInViaOidc(server, fetchMock)

      const { statusCode, result } = await getDetail(sampleModel, cookies)

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('/connect/team/start?modelSlug=gpt-4o')
      expect(result).toContain('/keys/new?modelSlug=gpt-4o')
    })

    test('shows a not found page for a model that does not exist', async () => {
      fetchMock.mockResponseOnce(
        JSON.stringify({ code: 'not-found', message: 'No such model' }),
        { status: 404 }
      )

      const { statusCode, result } = await server.inject({
        method: 'GET',
        url: '/models/nope'
      })

      const $ = load(result)

      expect(statusCode).toBe(statusCodes.notFound)
      expect($('h1').text().trim()).toBe('Page not found')
      expect($('main p').first().text()).toBe(
        'If you typed the web address, check it is correct.'
      )
      expect($('main p a').attr('href')).toBe(
        'mailto:AICapabilityAndEnablement@defra.gov.uk'
      )
      expect($('main p a').text()).toBe('contact the AI Platform team')
      expect(result).not.toContain('Model not found')
    })

    test('does not hide any other backend failure as not found', async () => {
      fetchMock.mockResponseOnce(
        JSON.stringify({ code: 'server-error', message: 'Broken' }),
        { status: 500 }
      )

      const { statusCode } = await server.inject({
        method: 'GET',
        url: '/models/gpt-4o'
      })

      expect(statusCode).toBe(statusCodes.internalServerError)
    })

    test('refuses a slug that is not one', async () => {
      const { statusCode } = await server.inject({
        method: 'GET',
        url: '/models/Not_A_Slug'
      })

      expect(statusCode).toBe(statusCodes.badRequest)
    })
  })
})
