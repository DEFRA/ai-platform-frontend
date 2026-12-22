import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi } from '../../../../fixtures/api-mock.js'
import { OVERVIEW_URL, TEAM_PATH, detail } from
  '../../../../fixtures/environments-helpers.js'
import {
  signInViaOidc,
  mergeCookies,
  cookieHeader
} from '../../../../fixtures/oidc-session-helpers.js'
import { expectTeamBar } from '../../../../fixtures/team-bar-helpers.js'
import {
  abroadModel,
  addModelUrl,
  nanoModel,
  sampleModel,
  sampleTeam,
  swedenModel,
  teamConnectHelpers,
  teamWithMembers,
  worldwideModel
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

const {
  mockResponse,
  mockTeam,
  mockModelChoices,
  post,
  get,
  reachDetails,
  reachCheckStep,
  lastRequest
} = teamConnectHelpers(fetchMock)

const MODELS_URL = addModelUrl()
const DETAILS_URL = addModelUrl('details')
const CHECK_URL = addModelUrl('check')
const ENVIRONMENT_URL = `${OVERVIEW_URL}/development`
const TEST_ADD_MODEL_URL = `${OVERVIEW_URL}/test/add-model`
const TEST_SET_UP_URL = `${OVERVIEW_URL}/test/set-up`

const NOT_FOUND = { statusCode: 404, error: 'Not Found', message: 'Not Found' }
const CONFLICT = {
  statusCode: 409,
  error: 'Conflict',
  message: 'A deployment already exists for this team and model',
  code: 'deployment-exists',
  existingId: 'deployment-1'
}

const otherTeam = {
  ...sampleTeam,
  _id: 'team-2',
  slug: 'plant-health-data',
  name: 'Plant health data'
}

function pageOf (response) {
  return load(response.result ?? '')
}

function text ($, selector) {
  return $(selector).text().replace(/\s+/g, ' ').trim()
}

function titleOf ($, heading) {
  return `${heading}, Flood Risk Team | AI Platform Portal`
}

function checkedValues ($) {
  return $('input[name="modelSlugs"][checked]')
    .map((_, input) => $(input).attr('value'))
    .get()
}

function offeredValues ($) {
  return $('input[name="modelSlugs"]')
    .map((_, input) => $(input).attr('value'))
    .get()
}

// The summary rows of the check page: what it says, and where Change leads.
function summaryRows ($) {
  const within = (row, selector) =>
    row.find(selector).text().replace(/\s+/g, ' ').trim()

  return $('.govuk-summary-list__row')
    .map((_, row) => ({
      key: within($(row), '.govuk-summary-list__key'),
      value: within($(row), '.govuk-summary-list__value'),
      change: $(row).find('.govuk-summary-list__actions a').attr('href')
    }))
    .get()
}

function isDeploymentPost ([url, init]) {
  return (
    url.endsWith('/v1/teams/flood-risk-team/deployments') &&
    init.method === 'POST'
  )
}

function keyOf ([, init]) {
  return init.headers['idempotency-key']
}

function calledPaths () {
  return fetchMock.mock.calls.map(([url]) => new URL(url).pathname)
}

describe('adding a model to a team', () => {
  let server
  let cookies
  const configured = config.get('teamEnvironments')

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

  afterEach(() => {
    config.set('teamEnvironments', configured)
  })

  async function modelsPage (options, url = MODELS_URL, jar = cookies) {
    mockTeam()
    mockModelChoices(options)

    const response = await get(server, jar, url)

    return { response, $: pageOf(response) }
  }

  async function checkPage (models = [sampleModel], jar = cookies) {
    mockTeam()
    models.forEach((model) => mockResponse(model))

    const response = await get(server, jar, CHECK_URL)

    return { response, $: pageOf(response) }
  }

  describe('the models step', () => {
    test(
      'asks which models, in one half of the page, with the environment ' +
        'as the caption and the team bar',
      async () => {
        const { response, $ } = await modelsPage({
          models: [sampleModel, nanoModel]
        })

        expect(response.statusCode).toBe(statusCodes.ok)
        expectTeamBar($)
        expect($('title').text()).toContain(
          titleOf($, 'Which models do you need?')
        )
        expect(text($, 'legend h1')).toBe('Which models do you need?')
        expect(text($, '[data-testid="app-heading-caption"]')).toBe(
          'Development'
        )
        expect(
          $('.govuk-grid-column-one-half [name="modelSlugs"]')
        ).toHaveLength(2)
        expect($('main .govuk-grid-column-two-thirds')).toHaveLength(0)
        expect(text($, '#modelSlugs-hint')).toBe('Select all that apply.')
        expect($('.govuk-back-link').attr('href')).toBe(ENVIRONMENT_URL)
        expect(text($, 'main form .govuk-button')).toBe('Continue')
      }
    )

    test('offers a checkbox and the use cases of each model', async () => {
      const { $ } = await modelsPage({ models: [sampleModel, nanoModel] })

      expect(offeredValues($)).toEqual(['gpt-4o', 'gpt-4-1-nano'])
      expect(checkedValues($)).toEqual([])
      expect(text($, '#modelSlugs-item-hint')).toContain(
        'Chat assistants, summarising documents'
      )
      expect(text($, '#modelSlugs-2-item-hint')).toBe('Classifying text')
      expect($('input[disabled]')).toHaveLength(0)
    })

    test('has none of the words of the old question', async () => {
      const { response } = await modelsPage({ models: [sampleModel] })

      expect(response.result).not.toContain('Which models does your team need?')
      expect(response.result).not.toContain('Your team gets its own deployment')
      expect(response.result).not.toContain('already set up for this team')
    })

    test('asks the backend, in order, for what it needs', async () => {
      const calls = fetchMock.mock.calls.length

      await modelsPage({ models: [sampleModel] })

      expect(
        fetchMock.mock.calls
          .slice(calls, calls + 4)
          .map(([url]) => url.replace(/^https?:\/\/[^/]+/, ''))
      ).toEqual([
        '/v1/teams/flood-risk-team',
        '/v1/models?tier=team&environment=infradev',
        '/v1/models',
        '/v1/teams/flood-risk-team/deployments'
      ])
    })

    test(
      'leaves out a model the environment has, and says so in a grey ' +
        'line with its name',
      async () => {
        const { $ } = await modelsPage({
          models: [sampleModel, nanoModel],
          deployments: [
            { modelSlug: 'gpt-4o', status: 'active', environment: 'infradev' }
          ]
        })

        expect(offeredValues($)).toEqual(['gpt-4-1-nano'])
        expect(text($, '[data-testid="already-has"]')).toBe(
          'Development already has GPT-4o.'
        )
        expect($('[data-testid="already-has"]').hasClass('govuk-hint')).toBe(
          true
        )
      }
    )

    test.each(['checks-failed', 'deploy-failed', 'timed-out'])(
      'does not say the environment has a model that is %s, nor offer it',
      async (status) => {
        const { $ } = await modelsPage({
          models: [sampleModel, nanoModel],
          deployments: [
            { modelSlug: 'gpt-4o', status: 'active', environment: 'infradev' },
            { modelSlug: 'gpt-4-1-nano', status, environment: 'infradev' }
          ]
        })

        expect(offeredValues($)).toEqual([])
        expect($('[data-testid="every-model-added"]')).toHaveLength(0)
        expect(text($, '[data-testid="already-has"]')).toBe(
          'Development already has GPT-4o.'
        )
        // G-chunk-1d user check (Gx.1, F67): it says why nothing is offered.
        expect(text($, '[data-testid="could-not-be-set-up"]')).toBe(
          'GPT-4.1 nano could not be set up.'
        )
        expect($('[data-testid="nothing-on-offer"]')).toHaveLength(0)
        expect($('main a:contains("Go to Development")').attr('href')).toBe(
          ENVIRONMENT_URL
        )
      }
    )

    test(
      'names every model that could not be set up when it holds nothing ' +
        'else, and does not say it has any',
      async () => {
        const { $ } = await modelsPage({
          models: [sampleModel, nanoModel],
          deployments: [
            {
              modelSlug: 'gpt-4o',
              status: 'checks-failed',
              environment: 'infradev'
            },
            {
              modelSlug: 'gpt-4-1-nano',
              status: 'timed-out',
              environment: 'infradev'
            }
          ]
        })

        expect($('[data-testid="already-has"]')).toHaveLength(0)
        expect(text($, '[data-testid="could-not-be-set-up"]')).toBe(
          'GPT-4o and GPT-4.1 nano could not be set up.'
        )
      }
    )

    test('names the models it has, not one that failed', async () => {
      const { $ } = await modelsPage({
        models: [sampleModel, nanoModel, swedenModel],
        deployments: [
          { modelSlug: 'gpt-4o', status: 'active', environment: 'infradev' },
          {
            modelSlug: 'gpt-4-1-nano',
            status: 'deploy-failed',
            environment: 'infradev'
          }
        ]
      })

      expect(text($, '[data-testid="already-has"]')).toBe(
        'Development already has GPT-4o.'
      )
      expect(offeredValues($)).toEqual(['gpt-4-1-mini'])
    })
    test('names every model the environment has, in one line', async () => {
      const { $ } = await modelsPage({
        models: [sampleModel, nanoModel, swedenModel],
        deployments: [
          { modelSlug: 'gpt-4o', status: 'active', environment: 'infradev' },
          {
            modelSlug: 'gpt-4-1-nano',
            status: 'deploying',
            environment: 'infradev'
          }
        ]
      })

      expect(text($, '[data-testid="already-has"]')).toBe(
        'Development already has GPT-4o and GPT-4.1 nano.'
      )
      expect(offeredValues($)).toEqual(['gpt-4-1-mini'])
    })

    test('says nothing of what it has when it has no model', async () => {
      const { $ } = await modelsPage({ models: [sampleModel] })

      expect($('[data-testid="already-has"]')).toHaveLength(0)
    })

    test(
      'offers a model the team has only in another environment, and one ' +
        'it removed',
      async () => {
        const { $ } = await modelsPage({
          models: [sampleModel, nanoModel],
          deployments: [
            { modelSlug: 'gpt-4o', status: 'active', environment: 'qa' },
            {
              modelSlug: 'gpt-4-1-nano',
              status: 'removed',
              environment: 'infradev'
            }
          ]
        })

        expect(offeredValues($)).toEqual(['gpt-4o', 'gpt-4-1-nano'])
        expect($('[data-testid="already-has"]')).toHaveLength(0)
      }
    )

    describe('when the environment already has every model', () => {
      const deployments = [
        { modelSlug: 'gpt-4o', status: 'active', environment: 'infradev' }
      ]

      test(
        'says so, with no checkbox and no button, and a way to the ' +
          'environment',
        async () => {
          const { response, $ } = await modelsPage({
            models: [sampleModel],
            deployments
          })

          expect(response.statusCode).toBe(statusCodes.ok)
          expectTeamBar($)
          expect(text($, 'h1')).toBe('Which models do you need?')
          expect(text($, '[data-testid="every-model-added"]')).toBe(
            'Development already has every model.'
          )
          expect($('input[name="modelSlugs"]')).toHaveLength(0)
          expect($('main button, main .govuk-button')).toHaveLength(0)
          expect(response.result).not.toContain('Select all that apply.')
          expect($('main a:contains("Go to Development")').attr('href')).toBe(
            ENVIRONMENT_URL
          )
        }
      )

      test('does not name the models in a second line', async () => {
        const { $ } = await modelsPage({ models: [sampleModel], deployments })

        expect($('[data-testid="already-has"]')).toHaveLength(0)
      })
    })

    describe('when it has a model that is no longer on offer', () => {
      test(
        'does not say it has every model: only the models on offer count',
        async () => {
          const { response, $ } = await modelsPage({
            models: [sampleModel],
            catalogue: [sampleModel, nanoModel],
            deployments: [
              {
                modelSlug: 'gpt-4-1-nano',
                status: 'active',
                environment: 'infradev'
              }
            ]
          })

          // GPT-4o is on offer and not had, so it is chosen.
          expect(response.statusCode).toBe(statusCodes.ok)
          expect(offeredValues($)).toEqual(['gpt-4o'])
          expect($('[data-testid="every-model-added"]')).toHaveLength(0)
        }
      )

      test('does not say it either when nothing is on offer', async () => {
        const { $ } = await modelsPage({
          models: [],
          catalogue: [nanoModel],
          deployments: [
            {
              modelSlug: 'gpt-4-1-nano',
              status: 'active',
              environment: 'infradev'
            }
          ]
        })

        expect($('input[name="modelSlugs"]')).toHaveLength(0)
        expect($('main button, main .govuk-button')).toHaveLength(0)
        expect($('[data-testid="every-model-added"]')).toHaveLength(0)
        expect($('main a:contains("Go to Development")')).toHaveLength(1)
        // G-chunk-1d user check (Gx.1): the page says why, not only "Go to".
        expect(text($, '[data-testid="already-has"]')).toBe(
          'Development already has GPT-4.1 nano.'
        )
        expect(text($, '[data-testid="nothing-on-offer"]')).toBe(
          'No other models can be added in Development yet.'
        )
      })
    })
    describe('when the environment has no model on offer and none held', () => {
      test(
        'has no checkbox and no button, does not say it has every model, ' +
          'and names what is not available yet',
        async () => {
          const { response, $ } = await modelsPage({
            models: [],
            catalogue: [abroadModel]
          })

          expect(response.statusCode).toBe(statusCodes.ok)
          expect($('input[name="modelSlugs"]')).toHaveLength(0)
          expect($('main button, main .govuk-button')).toHaveLength(0)
          expect($('[data-testid="every-model-added"]')).toHaveLength(0)
          expect(text($, '[data-testid="nothing-on-offer"]')).toBe(
            'No models can be added in Development yet.'
          )
          expect(text($, '[data-testid="not-in-regions"]')).toContain(
            'GPT-5 mini is not available to teams in the UK or EU yet.'
          )
          expect($('main a:contains("Go to Development")').attr('href')).toBe(
            ENVIRONMENT_URL
          )
        }
      )

      test('still says why with nothing in the catalogue to name', async () => {
        const { $ } = await modelsPage({ models: [], catalogue: [] })

        expect($('input[name="modelSlugs"]')).toHaveLength(0)
        expect($('[data-testid="not-in-regions"]')).toHaveLength(0)
        expect(text($, '[data-testid="nothing-on-offer"]')).toBe(
          'No models can be added in Development yet.'
        )
      })
    })

    test(
      'leaves out a model that does not run in the UK or EU, and names it ' +
        'in an inset with a link to all models',
      async () => {
        const { $ } = await modelsPage({
          models: [sampleModel, abroadModel],
          catalogue: [sampleModel, abroadModel]
        })

        expect(offeredValues($)).toEqual(['gpt-4o'])
        expect(text($, '[data-testid="not-in-regions"]')).toBe(
          'GPT-5 mini is not available to teams in the UK or EU yet. ' +
            'See all models'
        )
        expect(
          $('[data-testid="not-in-regions"] a[href="/models"]')
        ).toHaveLength(1)
      }
    )

    test(
      'offers a model that runs in Sweden Central, and leaves out one with ' +
        'only a worldwide SKU',
      async () => {
        const { $ } = await modelsPage({
          models: [sampleModel, swedenModel, worldwideModel],
          catalogue: [sampleModel, swedenModel, worldwideModel]
        })

        expect(offeredValues($)).toEqual(['gpt-4o', 'gpt-4-1-mini'])
        expect(text($, '[data-testid="not-in-regions"]')).toContain(
          'GPT-5 nano is not available to teams in the UK or EU yet.'
        )
        expect(text($, '[data-testid="not-in-regions"]')).not.toContain(
          'GPT-4.1 mini'
        )
      }
    )

    test('names several models together in the inset', async () => {
      const another = { ...abroadModel, slug: 'gpt-5', displayName: 'GPT-5' }
      const { $ } = await modelsPage({
        models: [sampleModel],
        catalogue: [sampleModel, abroadModel, another]
      })

      expect(text($, '[data-testid="not-in-regions"]')).toContain(
        'GPT-5 mini and GPT-5 are not available to teams in the UK or EU yet.'
      )
    })

    test('shows no inset when every model runs in the UK or EU', async () => {
      const { $ } = await modelsPage({ models: [sampleModel] })

      expect($('[data-testid="not-in-regions"]')).toHaveLength(0)
    })

    describe('coming from a model page (?model=)', () => {
      test('ticks the model, and only that one', async () => {
        const { $ } = await modelsPage(
          { models: [sampleModel, nanoModel] },
          `${MODELS_URL}?model=gpt-4-1-nano`
        )

        expect(checkedValues($)).toEqual(['gpt-4-1-nano'])
      })

      test('asks the question even when it is the only model', async () => {
        const { response, $ } = await modelsPage(
          { models: [sampleModel] },
          `${MODELS_URL}?model=gpt-4o`
        )

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(checkedValues($)).toEqual(['gpt-4o'])
      })

      test('ticks nothing for a model the environment has', async () => {
        const { $ } = await modelsPage(
          {
            models: [sampleModel, nanoModel],
            deployments: [
              {
                modelSlug: 'gpt-4o',
                status: 'active',
                environment: 'infradev'
              }
            ]
          },
          `${MODELS_URL}?model=gpt-4o`
        )

        expect(checkedValues($)).toEqual([])
      })

      test('ticks nothing for a model that is not on offer', async () => {
        const { $ } = await modelsPage(
          { models: [sampleModel] },
          `${MODELS_URL}?model=not-a-model`
        )

        expect(checkedValues($)).toEqual([])
      })

      test('refuses a model that is not a slug', async () => {
        const response = await get(
          server,
          cookies,
          `${MODELS_URL}?model=GPT%204o`
        )

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(fetchMock.mock.calls.map(([url]) => url)).not.toContainEqual(
          expect.stringContaining('/v1/teams/flood-risk-team')
        )
      })

      test(
        'resets a stale draft when the catalogue names a different model, ' +
          'rather than keeping an old one still under way',
        async () => {
          const jar = await reachDetails(server, cookies, ['gpt-4o'])
          const { $ } = await modelsPage(
            { models: [sampleModel, nanoModel] },
            `${MODELS_URL}?model=gpt-4-1-nano`,
            jar
          )

          expect(checkedValues($)).toEqual(['gpt-4-1-nano'])
        }
      )

      test(
        'keeps the journey when the catalogue names the same model',
        async () => {
          const jar = await reachDetails(server, cookies, ['gpt-4o'])
          const { $ } = await modelsPage(
            { models: [sampleModel, nanoModel] },
            `${MODELS_URL}?model=gpt-4o`,
            jar
          )

          expect(checkedValues($)).toEqual(['gpt-4o'])
        }
      )
    })

    describe('opened from Change on the check page (?change=check)', () => {
      test('goes back to the check page, with the answers', async () => {
        const jar = await reachCheckStep(server, cookies, ['gpt-4o'])
        const { $ } = await modelsPage(
          { models: [sampleModel, nanoModel] },
          `${MODELS_URL}?change=check`,
          jar
        )

        expect($('.govuk-back-link').attr('href')).toBe(CHECK_URL)
        expect(checkedValues($)).toEqual(['gpt-4o'])
      })

      test(
        'goes back to the environment, not to a check page that cannot ' +
          'be reached, when the answers are not complete',
        async () => {
          const { $ } = await modelsPage(
            { models: [sampleModel] },
            `${MODELS_URL}?change=check`
          )

          expect($('.govuk-back-link').attr('href')).toBe(ENVIRONMENT_URL)
        }
      )

      test('refuses anything else in the address after change', async () => {
        const response = await get(
          server,
          cookies,
          `${MODELS_URL}?change=elsewhere`
        )

        expect(response.statusCode).toBe(statusCodes.badRequest)
      })

      test('asks again, on the change, when nothing is ticked', async () => {
        const jar = await reachCheckStep(server, cookies)
        mockTeam()
        mockModelChoices({ models: [sampleModel, nanoModel] })

        const response = await post(
          server,
          jar,
          `${MODELS_URL}?change=check`,
          {}
        )

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(pageOf(response)('.govuk-back-link').attr('href')).toBe(
          CHECK_URL
        )
      })
    })

    describe('answering', () => {
      test.each([
        ['a list of models', { modelSlugs: ['gpt-4o', 'gpt-4-1-nano'] }],
        ['a single model sent as a string', { modelSlugs: 'gpt-4o' }]
      ])('accepts %s and goes on to the details', async (_name, payload) => {
        mockTeam()
        mockModelChoices({ models: [sampleModel, nanoModel] })

        const { statusCode, headers } = await post(
          server,
          cookies,
          MODELS_URL,
          payload
        )

        expect(statusCode).toBe(statusCodes.seeOther)
        expect(headers.location).toBe(DETAILS_URL)
      })

      test('accepts several models sent as a form, one each', async () => {
        mockTeam()
        mockModelChoices({ models: [sampleModel, nanoModel] })

        const { statusCode } = await server.inject({
          method: 'POST',
          url: MODELS_URL,
          headers: {
            cookie: cookieHeader(cookies),
            'content-type': 'application/x-www-form-urlencoded'
          },
          payload:
            `crumb=${cookies.crumb}&modelSlugs=gpt-4o&` +
            'modelSlugs=gpt-4-1-nano'
        })

        expect(statusCode).toBe(statusCodes.seeOther)
      })

      test('accepts a model the team has in another environment', async () => {
        mockTeam()
        mockModelChoices({
          deployments: [
            { modelSlug: 'gpt-4o', status: 'active', environment: 'qa' }
          ]
        })

        const { statusCode } = await post(server, cookies, MODELS_URL, {
          modelSlugs: ['gpt-4o']
        })

        expect(statusCode).toBe(statusCodes.seeOther)
      })

      test(
        'says what is wrong, with an Error title, a summary linking to the ' +
          'field and a message beside it, when nothing is chosen',
        async () => {
          mockTeam()
          mockModelChoices({ models: [sampleModel, nanoModel] })

          const response = await post(server, cookies, MODELS_URL, {})
          const $ = pageOf(response)

          expect(response.statusCode).toBe(statusCodes.badRequest)
          expectTeamBar($)
          expect($('title').text()).toContain(
            titleOf($, 'Error: Which models do you need?')
          )
          expect(text($, '.govuk-error-summary__title')).toBe(
            'There is a problem'
          )
          expect(
            text($, '.govuk-error-summary__list a')
          ).toBe('Select at least one model')
          expect($('.govuk-error-summary__list a').attr('href')).toBe(
            '#modelSlugs'
          )
          expect(text($, '#modelSlugs-error')).toBe(
            'Error: Select at least one model'
          )
          expect(offeredValues($)).toEqual(['gpt-4o', 'gpt-4-1-nano'])
        }
      )

      test.each([
        [
          'the same model twice',
          ['gpt-4o', 'gpt-4o'],
          'Select each model only once'
        ],
        ['a name that is not a slug', ['GPT 4o'], 'Select models'],
        [
          'too many models',
          Array.from({ length: 21 }, (_, index) => `model-${index}`),
          'Select no more than 20 models'
        ]
      ])('refuses %s', async (_name, modelSlugs, message) => {
        mockTeam()
        mockModelChoices()

        const response = await post(server, cookies, MODELS_URL, {
          modelSlugs
        })
        const $ = pageOf(response)

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '.govuk-error-summary__list a')).toBe(message)
        expect($('title').text()).toContain('Error: Which models')
      })

      test('refuses a model that is not on offer', async () => {
        mockTeam()
        mockModelChoices({ deployments: [] })

        const response = await post(server, cookies, MODELS_URL, {
          modelSlugs: ['gpt-4o', 'not-a-model']
        })
        const $ = pageOf(response)

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '.govuk-error-summary__list a')).toBe('Select models')
        expect($('.govuk-error-summary__list a').attr('href')).toBe(
          '#modelSlugs'
        )
        expect($('title').text()).toContain('Error: Which models')
      })

      test(
        'says nothing is left to add, without a link to a field that no ' +
          'longer renders, when the only model has been given since the ' +
          'page was shown',
        async () => {
          mockTeam()
          mockModelChoices({
            deployments: [
              { modelSlug: 'gpt-4o', status: 'active', environment: 'infradev' }
            ]
          })

          const response = await post(server, cookies, MODELS_URL, {
            modelSlugs: ['gpt-4o']
          })
          const $ = pageOf(response)

          expect(response.statusCode).toBe(statusCodes.badRequest)
          expect(text($, '.govuk-error-summary__list')).toBe(
            'There is nothing left to add'
          )
          expect($('.govuk-error-summary__list a')).toHaveLength(0)
          expect($('input[name="modelSlugs"]')).toHaveLength(0)
        }
      )

      test('keeps what was ticked when it refuses a stale one', async () => {
        mockTeam()
        mockModelChoices({ models: [sampleModel, nanoModel] })

        const response = await post(server, cookies, MODELS_URL, {
          modelSlugs: ['gpt-4-1-nano', 'not-a-model']
        })

        expect(checkedValues(pageOf(response))).toEqual(['gpt-4-1-nano'])
      })

      test(
        'returns to the check page, with a new key, when the models are ' +
          'changed from there',
        async () => {
          const jar = await reachCheckStep(server, cookies)
          mockTeam()
          mockResponse(CONFLICT, { status: 409 })
          mockResponse(sampleModel)
          await post(server, jar, CHECK_URL, {})
          const first = keyOf(fetchMock.mock.calls.find(isDeploymentPost))

          mockTeam()
          mockModelChoices({ models: [sampleModel, nanoModel] })
          const changed = await post(
            server,
            jar,
            `${MODELS_URL}?change=check`,
            { modelSlugs: ['gpt-4-1-nano'] }
          )

          expect(changed.statusCode).toBe(statusCodes.seeOther)
          expect(changed.headers.location).toBe(CHECK_URL)
          const next = mergeCookies(jar, changed)

          mockTeam()
          mockResponse(CONFLICT, { status: 409 })
          mockResponse(nanoModel)
          await post(server, next, CHECK_URL, {})
          const second = fetchMock.mock.calls.findLast(isDeploymentPost)

          expect(JSON.parse(second[1].body).modelSlugs).toEqual([
            'gpt-4-1-nano'
          ])
          expect(keyOf(second)).not.toBe(first)
        }
      )

      test('does not keep the purpose from one team for another', async () => {
        const jar = await reachCheckStep(server, cookies)

        mockTeam('admin', otherTeam)
        mockModelChoices()
        const other = await post(
          server,
          jar,
          '/teams/plant-health-data/environments/development/add-model',
          { modelSlugs: 'gpt-4o' }
        )
        mockTeam('admin', otherTeam)
        const details = await get(
          server,
          mergeCookies(jar, other),
          '/teams/plant-health-data/environments/development/add-model/details'
        )

        expect(pageOf(details)('#purpose').text().trim()).toBe('')
      })
    })
  })

  describe('the details step', () => {
    test(
      'asks what the team will use it for, with the environment as the ' +
        'caption, in one half of the page',
      async () => {
        const jar = await reachDetails(server, cookies)
        mockTeam()

        const response = await get(server, jar, DETAILS_URL)
        const $ = pageOf(response)

        expect(response.statusCode).toBe(statusCodes.ok)
        expectTeamBar($)
        expect($('title').text()).toContain(
          titleOf($, 'What will your team use it for? (optional)')
        )
        expect(text($, 'label.govuk-label--xl')).toBe(
          'What will your team use it for? (optional)'
        )
        expect(text($, '[data-testid="app-heading-caption"]')).toBe(
          'Development'
        )
        expect($('.govuk-grid-column-one-half #purpose')).toHaveLength(1)
        expect(text($, '#purpose-hint')).toBe(
          'For example, the service or piece of work it supports. This ' +
            'helps us plan capacity.'
        )
        expect($('[data-maxlength]').attr('data-maxlength')).toBe('500')
        expect(text($, '[data-testid="environment-inset"]')).toContain(
          'It will be set up in Development.'
        )
        expect(text($, '[data-testid="environment-inset"]')).toContain(
          'you can set it up in Test and other environments from your ' +
            'team'
        )
        expect($('input[name="environment"]')).toHaveLength(0)
        expect($('.govuk-back-link').attr('href')).toBe(MODELS_URL)
        expect(text($, 'main form .govuk-button')).toBe('Continue')
      }
    )

    test('says the environment of the address, not the first one', async () => {
      config.set('teamEnvironments', ['infradev', 'qa'])
      mockTeam()
      mockModelChoices()
      const jar = mergeCookies(
        cookies,
        await post(server, cookies, TEST_ADD_MODEL_URL, {
          modelSlugs: 'gpt-4o'
        })
      )
      mockTeam()

      const response = await get(server, jar, `${TEST_ADD_MODEL_URL}/details`)
      const $ = pageOf(response)

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(text($, '[data-testid="environment-inset"]')).toContain(
        'It will be set up in Test.'
      )
      expect(text($, '[data-testid="app-heading-caption"]')).toBe('Test')
    })

    test('goes back to the models question', async () => {
      const jar = await reachDetails(server, cookies)
      mockTeam()

      const { result } = await get(server, jar, DETAILS_URL)

      expect(pageOf({ result })('.govuk-back-link').attr('href')).toBe(
        MODELS_URL
      )
    })

    describe('opened from Change on the check page (?change=check)', () => {
      test('goes back to the check page, with the purpose given', async () => {
        const jar = await reachCheckStep(server, cookies)
        mockTeam()

        const response = await get(
          server,
          jar,
          `${DETAILS_URL}?change=check`
        )
        const $ = pageOf(response)

        expect($('.govuk-back-link').attr('href')).toBe(CHECK_URL)
        expect($('#purpose').text().trim()).toBe('Journey test')
      })

      test('goes back to the models while the answers are open', async () => {
        const jar = await reachDetails(server, cookies)
        mockTeam()

        const response = await get(
          server,
          jar,
          `${DETAILS_URL}?change=check`
        )

        expect(pageOf(response)('.govuk-back-link').attr('href')).toBe(
          MODELS_URL
        )
      })

      test('returns to the check page when answered', async () => {
        const jar = await reachCheckStep(server, cookies)
        mockTeam()

        const { headers } = await post(
          server,
          jar,
          `${DETAILS_URL}?change=check`,
          { purpose: 'Changed' }
        )

        expect(headers.location).toBe(CHECK_URL)
      })

      test('refuses anything else in the address after change', async () => {
        const jar = await reachDetails(server, cookies)

        const response = await get(
          server,
          jar,
          `${DETAILS_URL}?change=elsewhere`
        )

        expect(response.statusCode).toBe(statusCodes.badRequest)
      })
    })

    test('goes on to the check page', async () => {
      const jar = await reachDetails(server, cookies)
      mockTeam()

      const { statusCode, headers } = await post(server, jar, DETAILS_URL, {
        purpose: 'Mapping'
      })

      expect(statusCode).toBe(statusCodes.seeOther)
      expect(headers.location).toBe(CHECK_URL)
    })

    test('accepts no answer, as it is optional', async () => {
      const jar = await reachDetails(server, cookies)
      mockTeam()

      const { statusCode } = await post(server, jar, DETAILS_URL, {
        purpose: ''
      })

      expect(statusCode).toBe(statusCodes.seeOther)
    })

    test(
      'says what is wrong, with an Error title and the environment again, ' +
        'when the purpose is too long',
      async () => {
        const jar = await reachDetails(server, cookies)
        mockTeam()

        const response = await post(server, jar, DETAILS_URL, {
          purpose: 'x'.repeat(501)
        })
        const $ = pageOf(response)

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect($('title').text()).toContain(
          titleOf($, 'Error: What will your team use it for? (optional)')
        )
        expect(text($, '.govuk-error-summary__list a')).toBe(
          'Purpose must be 500 characters or fewer'
        )
        expect($('.govuk-error-summary__list a').attr('href')).toBe(
          '#purpose'
        )
        expect(text($, '[data-testid="environment-inset"]')).toContain(
          'It will be set up in Development.'
        )
      }
    )

    test('refuses an environment posted from the form', async () => {
      const jar = await reachDetails(server, cookies)
      mockTeam()

      const { statusCode } = await post(server, jar, DETAILS_URL, {
        purpose: 'x',
        environment: 'prod'
      })

      expect(statusCode).toBe(statusCodes.badRequest)
    })

    test('sends someone with no models chosen back to the models', async () => {
      mockTeam()
      const page = await get(server, cookies, DETAILS_URL)
      mockTeam()
      const posted = await post(server, cookies, DETAILS_URL, { purpose: 'x' })
      mockTeam()
      const invalid = await post(server, cookies, DETAILS_URL, {
        purpose: 'x'.repeat(501)
      })

      expect(page.statusCode).toBe(statusCodes.seeOther)
      expect(page.headers.location).toBe(MODELS_URL)
      expect(posted.headers.location).toBe(MODELS_URL)
      expect(invalid.headers.location).toBe(MODELS_URL)
    })
  })

  describe('the check step', () => {
    test(
      'summarises the answers: team, environment, models and what it is ' +
        'for, with Change on the last two only',
      async () => {
        const jar = await reachCheckStep(server, cookies, [
          'gpt-4o',
          'gpt-4-1-nano'
        ])

        const { response, $ } = await checkPage([sampleModel, nanoModel], jar)

        expect(response.statusCode).toBe(statusCodes.ok)
        expectTeamBar($)
        expect($('title').text()).toContain(
          titleOf($, 'Check your answers')
        )
        expect(text($, 'h1')).toBe('Check your answers')
        expect(summaryRows($)).toEqual([
          { key: 'Team', value: 'Flood Risk Team', change: undefined },
          { key: 'Environment', value: 'Development', change: undefined },
          {
            key: 'Models',
            value: 'GPT-4o and GPT-4.1 nano',
            change: `${MODELS_URL}?change=check`
          },
          {
            key: 'What it is for',
            value: 'Journey test',
            change: `${DETAILS_URL}?change=check`
          }
        ])
        expect(
          $('.govuk-grid-column-one-half .govuk-summary-list')
        ).toHaveLength(1)
        expect($('.govuk-back-link').attr('href')).toBe(DETAILS_URL)
      }
    )

    test('has no Change link for the team', async () => {
      const jar = await reachCheckStep(server, cookies)
      const { response, $ } = await checkPage([sampleModel], jar)

      expect($('main a[href*="/start/team"]')).toHaveLength(0)
      expect($('main a:contains("Change")')).toHaveLength(2)
      expect(response.result).not.toContain('/connect/team/select')
    })

    test.each([
      ['one model', ['gpt-4o'], [sampleModel], 'Add model'],
      [
        'several models',
        ['gpt-4o', 'gpt-4-1-nano'],
        [sampleModel, nanoModel],
        'Add models'
      ]
    ])('has the button for %s', async (_name, slugs, models, label) => {
      const jar = await reachCheckStep(server, cookies, slugs)
      const { $ } = await checkPage(models, jar)

      expect(text($, 'main form .govuk-button')).toBe(label)
    })

    test('has none of the words of the old check page', async () => {
      const jar = await reachCheckStep(server, cookies)
      const { response } = await checkPage([sampleModel], jar)

      expect(response.result).not.toContain('Now add the model')
      expect(response.result).not.toContain('We will set up a deployment')
      expect(response.result).not.toContain('Request access')
    })

    test('says "Not given" when no purpose was given', async () => {
      const jar = await reachDetails(server, cookies)
      mockTeam()
      const answered = mergeCookies(
        jar,
        await post(server, jar, DETAILS_URL, { purpose: '' })
      )

      const { $ } = await checkPage([sampleModel], answered)

      expect(summaryRows($).at(-1)).toEqual({
        key: 'What it is for',
        value: 'Not given',
        change: `${DETAILS_URL}?change=check`
      })
    })

    describe('confirming', () => {
      test(
        'asks the backend, in order, for the team then the deployments, ' +
          'and follows the first model\u2019s progress',
        async () => {
          const jar = await reachCheckStep(server, cookies, [
            'gpt-4o',
            'gpt-4-1-nano'
          ])
          mockTeam()
          mockResponse({
            deployments: [
              { _id: 'deployment-1', status: 'requested' },
              { _id: 'deployment-2', status: 'queued' }
            ]
          })
          const calls = fetchMock.mock.calls.length

          const { statusCode, headers } = await post(
            server,
            jar,
            CHECK_URL,
            {}
          )
          const { url, init, body } = lastRequest()

          expect(statusCode).toBe(statusCodes.seeOther)
          expect(headers.location).toBe(addModelUrl('progress/deployment-1'))
          expect(
            fetchMock.mock.calls
              .slice(calls)
              .map(([called]) => new URL(called).pathname)
          ).toEqual([
            '/v1/teams/flood-risk-team',
            '/v1/teams/flood-risk-team/deployments'
          ])
          expect(url).toContain('/v1/teams/flood-risk-team/deployments')
          expect(body).toEqual({
            modelSlugs: ['gpt-4o', 'gpt-4-1-nano'],
            environment: 'infradev',
            purpose: 'Journey test'
          })
          expect(init.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/)
        }
      )

      test('sends the purpose, with any marker the mock reads', async () => {
        const jar = await reachDetails(server, cookies)
        mockTeam()
        const answered = mergeCookies(
          jar,
          await post(server, jar, DETAILS_URL, {
            purpose: 'Flood alerts [mock:checks-failed]'
          })
        )

        mockTeam()
        mockResponse({
          deployments: [{ _id: 'deployment-1', status: 'requested' }]
        })
        await post(server, answered, CHECK_URL, {})

        expect(lastRequest().body.purpose).toBe(
          'Flood alerts [mock:checks-failed]'
        )
      })

      test('sends no purpose when none was given', async () => {
        const jar = await reachDetails(server, cookies)
        mockTeam()
        const answered = mergeCookies(
          jar,
          await post(server, jar, DETAILS_URL, { purpose: '' })
        )

        mockTeam()
        mockResponse({
          deployments: [{ _id: 'deployment-1', status: 'requested' }]
        })
        await post(server, answered, CHECK_URL, {})

        expect(lastRequest().body).toEqual({
          modelSlugs: ['gpt-4o'],
          environment: 'infradev'
        })
      })

      test('asks for the environment of the address, by its code', async () => {
        config.set('teamEnvironments', ['infradev', 'qa'])
        mockTeam()
        mockModelChoices()
        let jar = mergeCookies(
          cookies,
          await post(server, cookies, TEST_ADD_MODEL_URL, {
            modelSlugs: 'gpt-4o'
          })
        )
        mockTeam()
        jar = mergeCookies(
          jar,
          await post(server, jar, `${TEST_ADD_MODEL_URL}/details`, {
            purpose: ''
          })
        )
        mockTeam()
        mockResponse({
          deployments: [{ _id: 'deployment-5', status: 'requested' }]
        })

        const { headers } = await post(
          server,
          jar,
          `${TEST_ADD_MODEL_URL}/check`,
          {}
        )

        expect(lastRequest().body.environment).toBe('qa')
        expect(headers.location).toBe(
          `${TEST_ADD_MODEL_URL}/progress/deployment-5`
        )
      })

      test('is cleared once the request is made', async () => {
        const jar = await reachCheckStep(server, cookies)
        mockTeam()
        mockResponse({
          deployments: [{ _id: 'deployment-1', status: 'requested' }]
        })
        const next = mergeCookies(
          jar,
          await post(server, jar, CHECK_URL, {})
        )

        mockTeam()
        const checkAgain = await get(server, next, CHECK_URL)
        mockTeam()
        const detailsAgain = await get(server, next, DETAILS_URL)
        const { $ } = await modelsPage(
          { models: [sampleModel] },
          MODELS_URL,
          next
        )

        expect(checkAgain.headers.location).toBe(MODELS_URL)
        expect(detailsAgain.headers.location).toBe(MODELS_URL)
        expect(checkedValues($)).toEqual([])
      })

      test('replays one request when the same answers are sent', async () => {
        const jar = await reachCheckStep(server, cookies)

        mockTeam()
        mockResponse(CONFLICT, { status: 409 })
        mockResponse(sampleModel)
        await post(server, jar, CHECK_URL, {})
        const first = keyOf(fetchMock.mock.calls.find(isDeploymentPost))

        mockTeam()
        mockResponse(CONFLICT, { status: 409 })
        mockResponse(sampleModel)
        await post(server, jar, CHECK_URL, {})
        const second = keyOf(fetchMock.mock.calls.findLast(isDeploymentPost))

        expect(first).toBeTruthy()
        expect(second).toBe(first)
      })

      test('uses a new key once the answers are given again', async () => {
        const jar = await reachCheckStep(server, cookies)

        mockTeam()
        mockResponse(CONFLICT, { status: 409 })
        mockResponse(sampleModel)
        await post(server, jar, CHECK_URL, {})
        const first = keyOf(fetchMock.mock.calls.find(isDeploymentPost))

        mockTeam()
        const next = mergeCookies(
          jar,
          await post(server, jar, DETAILS_URL, { purpose: 'Changed my mind' })
        )
        mockTeam()
        mockResponse(CONFLICT, { status: 409 })
        mockResponse(sampleModel)
        await post(server, next, CHECK_URL, {})
        const second = keyOf(fetchMock.mock.calls.findLast(isDeploymentPost))

        expect(second).not.toBe(first)
      })
    })

    describe('when the backend refuses', () => {
      test(
        'on a 409 shows the message, and a link to the progress page of ' +
          'the existing request',
        async () => {
          const jar = await reachCheckStep(server, cookies)
          mockTeam()
          mockResponse(CONFLICT, { status: 409 })
          mockResponse(sampleModel)

          const response = await post(server, jar, CHECK_URL, {})
          const $ = pageOf(response)

          expect(response.statusCode).toBe(statusCodes.conflict)
          expect(text($, '.govuk-error-summary__list')).toBe(
            'Your team already has one of these models.'
          )
          expect(
            $('main a:contains("View the existing request")').attr('href')
          ).toBe(addModelUrl('progress/deployment-1'))
          expect(text($, 'h1')).toBe('Check your answers')
        }
      )

      test('leaves out the link when no request is named', async () => {
        const jar = await reachCheckStep(server, cookies)
        mockTeam()
        mockResponse(
          { ...CONFLICT, existingId: undefined },
          { status: 409 }
        )
        mockResponse(sampleModel)

        const { result } = await post(server, jar, CHECK_URL, {})

        expect(result).not.toContain('View the existing request')
      })

      test.each([
        [
          'model-not-eligible',
          'One of these models is not available for your team.'
        ],
        [
          'model-not-granted',
          'Your team does not have access to one of these models.'
        ],
        ['environment-not-available', 'This environment is not available yet.'],
        ['something-new', 'The backend said so']
      ])('words the backend code %s in plain English', async (code, said) => {
        const jar = await reachCheckStep(server, cookies)
        mockTeam()
        mockResponse(
          {
            statusCode: 422,
            error: 'Unprocessable',
            message: 'The backend said so',
            code
          },
          { status: 422 }
        )
        mockResponse(sampleModel)

        const response = await post(server, jar, CHECK_URL, {})
        const $ = pageOf(response)

        expect(response.statusCode).toBe(422)
        expect(text($, '.govuk-error-summary__list')).toBe(said)
      })

      test('shows the page of a disabled team', async () => {
        const jar = await reachCheckStep(server, cookies)
        mockTeam()
        mockResponse(
          {
            statusCode: 409,
            error: 'Conflict',
            message: 'This team is disabled',
            code: 'team-disabled'
          },
          { status: 409 }
        )

        const response = await post(server, jar, CHECK_URL, {})
        const $ = pageOf(response)

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text($, 'h1')).toBe('You cannot change this team')
        expect(response.result).not.toContain('Check your answers')
      })

      test('says so, on the check page, when it is unreachable', async () => {
        const jar = await reachCheckStep(server, cookies)
        mockTeam()
        fetchMock.mockRejectOnce(new Error('boom'))
        mockResponse(sampleModel)

        const response = await post(server, jar, CHECK_URL, {})
        const $ = pageOf(response)

        expect(response.statusCode).toBe(502)
        expect(text($, '.govuk-error-summary__title')).toBe(
          'There is a problem'
        )
        expect(text($, 'h1')).toBe('Check your answers')
      })
    })

    test('sends an unfinished journey back to the models', async () => {
      const jar = await reachDetails(server, cookies)

      mockTeam()
      const checkPageResponse = await get(server, jar, CHECK_URL)
      mockTeam()
      const confirm = await post(server, jar, CHECK_URL, {})

      expect(checkPageResponse.headers.location).toBe(MODELS_URL)
      expect(confirm.headers.location).toBe(MODELS_URL)
      expect(fetchMock.mock.calls.filter(isDeploymentPost)).toHaveLength(0)
    })

    describe('for an environment being set up from another', () => {
      const SET_UP_PATH = TEAM_PATH

      // The set-up page puts the journey in the session with its answers.
      async function setUpJourney () {
        config.set('teamEnvironments', ['infradev', 'qa'])
        mockApi(fetchMock, {
          [`GET ${SET_UP_PATH}`]: {
            ...teamWithMembers('admin'),
            environments: []
          },
          [`GET ${SET_UP_PATH}/deployments`]: {
            items: [
              {
                _id: 'deployment-1',
                modelSlug: 'gpt-4o',
                environment: 'infradev',
                status: 'active'
              }
            ]
          },
          [`GET ${SET_UP_PATH}/environments/infradev`]: detail(),
          [`GET ${SET_UP_PATH}/environments/qa`]: detail({
            environment: 'qa'
          }),
          'GET /v1/models': { items: [sampleModel] },
          'GET /v1/models?tier=team&environment=qa': { items: [sampleModel] },
          'GET /v1/models/gpt-4o': sampleModel
        })

        return mergeCookies(
          cookies,
          await post(server, cookies, TEST_SET_UP_URL, {
            modelSlugs: 'gpt-4o'
          })
        )
      }

      test(
        'goes back to the set-up page, and changes the models there, ' +
          'not on the models question',
        async () => {
          const jar = await setUpJourney()

          const response = await get(
            server,
            jar,
            `${TEST_ADD_MODEL_URL}/check`
          )
          const $ = pageOf(response)

          expect(response.statusCode).toBe(statusCodes.ok)
          expect($('.govuk-back-link').attr('href')).toBe(TEST_SET_UP_URL)
          expect(summaryRows($)).toEqual([
            { key: 'Team', value: 'Flood Risk Team', change: undefined },
            { key: 'Environment', value: 'Test', change: undefined },
            { key: 'Models', value: 'GPT-4o', change: TEST_SET_UP_URL },
            {
              key: 'What it is for',
              value: 'Not given',
              change: `${TEST_ADD_MODEL_URL}/details?change=check`
            }
          ])
        }
      )

      test(
        'does not carry a set-up draft’s services into a standalone entry ' +
          'at the models question',
        async () => {
          const jar = await setUpJourney()

          // Abandons the set-up hand-off and answers the standalone models
          // and details questions directly, as someone opening "Add a
          // model" (not continuing from "Set up this environment") would.
          const afterModels = mergeCookies(
            jar,
            await post(server, jar, TEST_ADD_MODEL_URL, {
              modelSlugs: 'gpt-4o'
            })
          )
          const afterDetails = mergeCookies(
            afterModels,
            await post(server, afterModels, `${TEST_ADD_MODEL_URL}/details`, {
              purpose: ''
            })
          )

          const response = await get(
            server,
            afterDetails,
            `${TEST_ADD_MODEL_URL}/check`
          )
          const $ = pageOf(response)

          expect(response.statusCode).toBe(statusCodes.ok)
          expect($('.govuk-back-link').attr('href')).toBe(
            `${TEST_ADD_MODEL_URL}/details`
          )
          expect(summaryRows($)).toEqual([
            { key: 'Team', value: 'Flood Risk Team', change: undefined },
            { key: 'Environment', value: 'Test', change: undefined },
            {
              key: 'Models',
              value: 'GPT-4o',
              change: `${TEST_ADD_MODEL_URL}?change=check`
            },
            {
              key: 'What it is for',
              value: 'Not given',
              change: `${TEST_ADD_MODEL_URL}/details?change=check`
            }
          ])
        }
      )
    })
  })

  describe('what a journey leaves in the session', () => {
    test('is not used for another team', async () => {
      const jar = await reachCheckStep(server, cookies)
      const otherUrl =
        '/teams/plant-health-data/environments/development/add-model'

      mockTeam('admin', otherTeam)
      const details = await get(server, jar, `${otherUrl}/details`)
      mockTeam('admin', otherTeam)
      const check = await get(server, jar, `${otherUrl}/check`)
      mockTeam('admin', otherTeam)
      mockModelChoices()
      const models = await get(server, jar, otherUrl)

      expect(details.headers.location).toBe(otherUrl)
      expect(check.headers.location).toBe(otherUrl)
      expect(checkedValues(pageOf(models))).toEqual([])
    })

    test('is not used for another environment', async () => {
      config.set('teamEnvironments', ['infradev', 'qa'])
      const jar = await reachCheckStep(server, cookies)

      mockTeam()
      const details = await get(server, jar, `${TEST_ADD_MODEL_URL}/details`)
      mockTeam()
      const check = await get(server, jar, `${TEST_ADD_MODEL_URL}/check`)
      const { $ } = await modelsPage(
        { models: [sampleModel] },
        TEST_ADD_MODEL_URL,
        jar
      )

      expect(details.headers.location).toBe(TEST_ADD_MODEL_URL)
      expect(check.headers.location).toBe(TEST_ADD_MODEL_URL)
      expect(checkedValues($)).toEqual([])
    })

    test('is dropped when someone else signs in on the session', async () => {
      let jar = await reachCheckStep(server, cookies)

      mockResponse({
        user: {
          _id: 'user-2',
          email: 'someone.else@defra.gov.uk',
          displayName: 'Someone Else'
        },
        team: null
      })
      jar = mergeCookies(
        jar,
        await server.inject({
          method: 'GET',
          url: '/auth/login',
          headers: { cookie: cookieHeader(jar) }
        })
      )
      jar = mergeCookies(
        jar,
        await server.inject({
          method: 'GET',
          url: '/auth/callback?code=abc&state=state-123',
          headers: { cookie: cookieHeader(jar) }
        })
      )

      mockTeam()
      const details = await get(server, jar, DETAILS_URL)
      mockTeam()
      const check = await get(server, jar, CHECK_URL)
      const { $ } = await modelsPage({ models: [sampleModel] }, MODELS_URL, jar)

      expect(details.headers.location).toBe(MODELS_URL)
      expect(check.headers.location).toBe(MODELS_URL)
      expect(checkedValues($)).toEqual([])
    })
  })

  describe('every step', () => {
    const STEPS = [
      ['models', '', { modelSlugs: 'gpt-4o' }],
      ['details', '/details', { purpose: 'x' }],
      ['check', '/check', {}]
    ]

    function stepUrl (slug, environment, step) {
      return `/teams/${slug}/environments/${environment}/add-model${step}`
    }

    describe.each([
      'nowhere',
      'qa',
      'infradev',
      'test',
      'production',
      'a%2Fb%3Fc'
    ])('for the environment address %s, which no team can use', (slug) => {
      describe.each(STEPS)('the %s step', (_name, step, payload) => {
        test('answers Page not found to a GET, and asks nothing', async () => {
          const calls = fetchMock.mock.calls.length

          const response = await get(
            server,
            cookies,
            stepUrl('flood-risk-team', slug, step)
          )

          expect(response.statusCode).toBe(statusCodes.notFound)
          expect(text(pageOf(response), 'h1')).toBe('Page not found')
          expect(fetchMock.mock.calls).toHaveLength(calls)
        })

        test('answers Page not found to a POST, and asks nothing', async () => {
          const calls = fetchMock.mock.calls.length

          const response = await post(
            server,
            cookies,
            stepUrl('flood-risk-team', slug, step),
            payload
          )

          expect(response.statusCode).toBe(statusCodes.notFound)
          expect(text(pageOf(response), 'h1')).toBe('Page not found')
          expect(fetchMock.mock.calls).toHaveLength(calls)
        })
      })
    })

    test('answers an environment once it is configured', async () => {
      config.set('teamEnvironments', ['infradev', 'qa'])
      const { response } = await modelsPage({}, TEST_ADD_MODEL_URL)

      expect(response.statusCode).toBe(statusCodes.ok)
    })

    describe.each(STEPS)(
      'the %s step for a person not in the team',
      (_name, step, payload) => {
        test.each([404, 403])(
          'answers Page not found to a GET when the backend says %i',
          async (status) => {
            mockResponse(NOT_FOUND, { status })
            const calls = fetchMock.mock.calls.length

            const response = await get(server, cookies, addModelUrl() + step)

            expect(response.statusCode).toBe(statusCodes.notFound)
            expect(text(pageOf(response), 'h1')).toBe('Page not found')
            expect(fetchMock.mock.calls).toHaveLength(calls + 1)
          }
        )

        test('answers Page not found to a POST, and does nothing', async () => {
          mockResponse(NOT_FOUND, { status: 404 })
          const calls = fetchMock.mock.calls.length

          const response = await post(
            server,
            cookies,
            addModelUrl() + step,
            payload
          )

          expect(response.statusCode).toBe(statusCodes.notFound)
          expect(text(pageOf(response), 'h1')).toBe('Page not found')
          expect(fetchMock.mock.calls).toHaveLength(calls + 1)
          expect(fetchMock.mock.calls.filter(isDeploymentPost)).toHaveLength(0)
        })

        test('does not hide a fault in finding the team', async () => {
          mockResponse({ message: 'Broken', code: 'error' }, { status: 500 })

          const response = await get(server, cookies, addModelUrl() + step)

          expect(response.statusCode).toBe(statusCodes.internalServerError)
        })
      }
    )

    test('encodes the team of the address on the backend path', async () => {
      mockResponse(NOT_FOUND, { status: 404 })

      await get(
        server,
        cookies,
        '/teams/a%2Fb%3Fc/environments/development/add-model'
      )

      expect(calledPaths().at(-1)).toBe('/v1/teams/a%2Fb%3Fc')
    })

    describe.each(STEPS)(
      'the %s step in a disabled environment',
      (_name, step, payload) => {
        const locked = teamWithMembers('admin', {
          ...sampleTeam,
          disabledEnvironments: ['infradev']
        })

        test.each(['GET', 'POST'])(
          'answers the 409 page to a %s, with a way back',
          async (method) => {
            mockResponse(locked)
            const calls = fetchMock.mock.calls.length

            const response =
              method === 'GET'
                ? await get(server, cookies, addModelUrl() + step)
                : await post(server, cookies, addModelUrl() + step, payload)
            const $ = pageOf(response)

            expect(response.statusCode).toBe(statusCodes.conflict)
            expect(text($, 'h1')).toBe('You cannot change this team')
            expect($(`main a[href="${ENVIRONMENT_URL}"]`)).toHaveLength(1)
            expect(fetchMock.mock.calls).toHaveLength(calls + 1)
          }
        )
      }
    )

    test('lets a disabled team add a model where it is open', async () => {
      mockResponse(
        teamWithMembers('admin', { ...sampleTeam, status: 'disabled' })
      )
      mockModelChoices()

      const response = await get(server, cookies, MODELS_URL)

      expect(response.statusCode).toBe(statusCodes.ok)
    })

    test('lets a member of the team add a model, like an admin', async () => {
      mockTeam('user')
      mockModelChoices()

      const response = await get(server, cookies, MODELS_URL)

      expect(response.statusCode).toBe(statusCodes.ok)
    })

    test('sends a signed-out person to sign in, keeping the page', async () => {
      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url: `${MODELS_URL}?model=gpt-4o`
      })

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(
        `/sign-in?returnTo=${encodeURIComponent(`${MODELS_URL}?model=gpt-4o`)}`
      )
    })
  })
})
