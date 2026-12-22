import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { signInViaOidc } from '../../../../fixtures/oidc-session-helpers.js'
import { expectTeamBar } from '../../../../fixtures/team-bar-helpers.js'
import {
  abroadModel,
  addModelUrl,
  nanoModel,
  sampleModel,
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

const { mockResponse, get, makeRequest } = teamConnectHelpers(fetchMock)

const NOT_FOUND = { statusCode: 404, error: 'Not Found', message: 'Not Found' }
const ENVIRONMENT_URL = '/teams/flood-risk-team/environments/development'
const PROGRESS_URL = addModelUrl('progress/deployment-1')
const READY_URL = addModelUrl('ready?deployment=deployment-1')
const FAILED_URL = addModelUrl('failed?deployment=deployment-1')
const FRAGMENT_URL = `${PROGRESS_URL}?fragment=status`
const TEST_ADD_MODEL_URL =
  '/teams/flood-risk-team/environments/test/add-model'

// The five steps the backend reports for a model being set up.
const STEPS = [
  { label: 'Request recorded', state: 'done', at: '2026-10-21T10:41:00.000Z' },
  { label: 'Change committed', state: 'done', at: '2026-10-21T10:42:00.000Z' },
  {
    label: 'Setting up GPT-4o',
    state: 'current',
    at: '2026-10-21T10:42:30.000Z'
  },
  { label: 'Checking your resources', state: 'pending', at: null },
  { label: 'Preparing your client secret', state: 'pending', at: null }
]

// A deployment as the backend lists it, active in the first environment
// unless overridden.
function deployment (overrides = {}) {
  return {
    _id: 'deployment-1',
    teamId: 'team-1',
    status: 'active',
    modelSlug: 'gpt-4o',
    environment: 'infradev',
    requestedBy: 'user-1',
    operationId: 'op-1234567-7f3k2',
    activatedAt: '2026-10-21T10:45:00.000Z',
    ...overrides
  }
}

function text ($, selector) {
  return $(selector).text().replace(/\s+/g, ' ').trim()
}

function stepsOf ($) {
  return $('[data-testid="step-list-item"]')
    .map((_, item) => ({
      label: $(item)
        .find('.app-step-list__label')
        .text()
        .replace(/^(Done|In progress|Not started|Failed): /, '')
        .trim(),
      state: ['done', 'current', 'failed', 'waiting'].find((state) =>
        $(item).hasClass(`app-step-list__item--${state}`)
      ),
      hint: $(item).find('.app-step-list__hint').text().trim() || undefined
    }))
    .get()
}

describe('the pages that follow a request to add a model', () => {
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

  // What a page reads, in order: the team (and so the person's role in it),
  // its deployments and, unless the page only redirects, the catalogue for
  // the names. Nothing else is read: the client secret is not shown here.
  function mockPage ({
    role = 'admin',
    deployments,
    catalogue = [sampleModel, nanoModel, abroadModel]
  }) {
    mockResponse(teamWithMembers(role))
    mockResponse({ items: deployments })

    if (catalogue) {
      mockResponse({ items: catalogue })
    }
  }

  async function open (url, jar = cookies) {
    const response = await get(server, jar, url)

    return { response, $: load(response.result ?? '') }
  }

  function calledWith (part) {
    return fetchMock.mock.calls.some(([url]) => url.includes(part))
  }

  // The request just made for both models, so the session remembers it.
  async function afterRequest () {
    cookies = await makeRequest(
      server,
      cookies,
      ['gpt-4o', 'gpt-4-1-nano'],
      [
        { _id: 'deployment-1', status: 'requested' },
        { _id: 'deployment-2', status: 'queued' }
      ]
    )
    fetchMock.mockClear()
  }

  const first = (overrides) => deployment(overrides)
  const second = (overrides) =>
    deployment({
      _id: 'deployment-2',
      modelSlug: 'gpt-4-1-nano',
      ...overrides
    })

  describe('the wait (progress/{id})', () => {
    describe('while a model is being set up', () => {
      test(
        'says what is being set up and how long it takes, in one half of ' +
          'the page, with the environment as the caption',
        async () => {
          mockPage({
            deployments: [
              deployment({ status: 'deploying', progressSteps: STEPS })
            ]
          })

          const { response, $ } = await open(PROGRESS_URL)

          expect(response.statusCode).toBe(statusCodes.ok)
          expectTeamBar($)
          expect($('title').text()).toContain(
            'Setting up GPT-4o, Flood Risk Team | AI Platform Portal'
          )
          expect(text($, 'h1')).toBe('Setting up GPT-4o')
          expect(text($, '[data-testid="app-heading-caption"]')).toBe(
            'Development'
          )
          expect(text($, '[data-testid="request-lead"]')).toBe(
            'This usually takes about 2 minutes. You can leave this page ' +
              'and come back.'
          )
          expect($('.govuk-grid-column-one-half h1')).toHaveLength(1)
          expect($('.govuk-grid-column-two-thirds h1')).toHaveLength(0)
        }
      )

      test(
        'shows the five steps the backend reports, in its words, with ' +
          'their markers and times',
        async () => {
          mockPage({
            deployments: [
              deployment({ status: 'deploying', progressSteps: STEPS })
            ]
          })

          const { response, $ } = await open(PROGRESS_URL)

          expect(stepsOf($)).toEqual([
            { label: 'Request recorded', state: 'done', hint: '10:41' },
            { label: 'Change committed', state: 'done', hint: '10:42' },
            {
              label: 'Setting up GPT-4o',
              state: 'current',
              hint: 'In progress'
            },
            {
              label: 'Checking your resources',
              state: 'waiting',
              hint: undefined
            },
            {
              label: 'Preparing your client secret',
              state: 'waiting',
              hint: undefined
            }
          ])
          expect(response.result).toContain('Done: ')
          expect(response.result).toContain('In progress: ')
          expect(response.result).toContain('Not started: ')
        }
      )

      test(
        'stacks the steps in one list, the current one marked for the ' +
          'spinner and said to be in progress',
        async () => {
          mockPage({
            deployments: [
              deployment({ status: 'deploying', progressSteps: STEPS })
            ]
          })

          const { $ } = await open(PROGRESS_URL)

          expect($('ol[data-testid="step-list"] > li')).toHaveLength(5)
          expect($('.app-step-list__item--done')).toHaveLength(2)
          expect($('.app-step-list__item--current')).toHaveLength(1)
          expect($('.app-step-list__item--waiting')).toHaveLength(2)
          expect(
            text($, '.app-step-list__item--current .app-step-list__hint')
          ).toBe('In progress')
        }
      )

      test('has no Back link and no link back to the environment', async () => {
        mockPage({
          deployments: [
            deployment({
              status: 'committed',
              progressSteps: STEPS,
              links: {
                submitRun: 'https://github.com/DEFRA/tenants/actions/runs/7'
              }
            })
          ]
        })

        const { response, $ } = await open(PROGRESS_URL)

        expect($('.govuk-back-link')).toHaveLength(0)
        expect($('main a:contains("Back")')).toHaveLength(0)
        expect($('main').text()).not.toContain('Back to')
        expect(response.result).not.toContain('Stop checking')
        expect(response.result).not.toContain('Check now')
        expect(response.result).not.toContain('govuk-notification-banner')
        expect(response.result).not.toContain('github.com')
      })

      test(
        'checks again by itself in a polite live region, and gives a ' +
          'person without script a Check progress link',
        async () => {
          mockPage({
            deployments: [
              deployment({ status: 'deploying', progressSteps: STEPS })
            ]
          })

          const { response, $ } = await open(PROGRESS_URL)
          const region = $('[data-progress-refresh]')

          expect(region.attr('aria-live')).toBe('polite')
          expect(region.attr('data-progress-refresh')).toBe(FRAGMENT_URL)
          expect(
            region.find('[data-in-progress]').attr('data-in-progress')
          ).toBe('true')
          expect(region.find('[data-testid="step-list"]')).toHaveLength(1)
          expect(
            region.find('[data-testid="check-progress"]').attr('href')
          ).toBe(PROGRESS_URL)
          expect(region.find('[data-testid="check-progress"]').text()).toBe(
            'Check progress'
          )
          expect(response.result).not.toContain('http-equiv="refresh"')
          expect(response.result).not.toContain('Last checked')
        }
      )

      test('shows a queued request as waiting for another change', async () => {
        mockPage({
          deployments: [deployment({ status: 'queued', progressSteps: STEPS })]
        })

        const { response, $ } = await open(PROGRESS_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, 'h1')).toBe(
          'Waiting for another change to Flood Risk Team to finish'
        )
        expect(text($, '[data-testid="request-lead"]')).toBe(
          'Your request starts when the one before it finishes. You can ' +
            'leave this page and come back.'
        )
        expect($('[data-progress-refresh]')).toHaveLength(1)
        expect(stepsOf($)).toEqual([])
        expect(response.result).not.toContain('Setting up GPT-4o')
      })

      test('keeps waiting for a state it does not know', async () => {
        mockPage({ deployments: [deployment({ status: 'something-new' })] })

        const { $ } = await open(PROGRESS_URL)

        expect(text($, 'h1')).toBe('Setting up GPT-4o')
        expect($('[data-progress-refresh]')).toHaveLength(1)
      })

      test('shows no steps, and no error, when none are sent', async () => {
        mockPage({ deployments: [deployment({ status: 'requested' })] })

        const { response, $ } = await open(PROGRESS_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(stepsOf($)).toEqual([])
      })

      test('shows no time for a step that has none', async () => {
        mockPage({
          deployments: [
            deployment({
              status: 'requested',
              progressSteps: [
                { label: 'Request recorded', state: 'current', at: null }
              ]
            })
          ]
        })

        const { $ } = await open(PROGRESS_URL)

        expect(stepsOf($)).toEqual([
          { label: 'Request recorded', state: 'current', hint: 'In progress' }
        ])
      })

      test('names a model by its slug, with no catalogue entry', async () => {
        mockPage({
          catalogue: [],
          deployments: [deployment({ status: 'deploying' })]
        })

        const { $ } = await open(PROGRESS_URL)

        expect(text($, 'h1')).toBe('Setting up gpt-4o')
      })
    })

    describe('for several models', () => {
      test(
        'says "Setting up your models", with a heading and steps for each ' +
          'model',
        async () => {
          await afterRequest()
          mockPage({
            deployments: [
              first({ status: 'deploying', progressSteps: STEPS }),
              second({ status: 'queued', progressSteps: STEPS })
            ]
          })

          const { response, $ } = await open(PROGRESS_URL)

          expect(response.statusCode).toBe(statusCodes.ok)
          expect(text($, 'h1')).toBe('Setting up your models')
          expect(
            $('main h2')
              .map((_, h2) => $(h2).text())
              .get()
          ).toEqual(['GPT-4o', 'GPT-4.1 nano'])
          // The one that is waiting for another change shows no steps.
          expect($('[data-testid="request-operation"]')).toHaveLength(2)
          expect($('[data-testid="step-list"]')).toHaveLength(1)
        }
      )

      test('keeps waiting while any model is still being set up', async () => {
        await afterRequest()
        mockPage({
          deployments: [
            first({ status: 'active', progressSteps: STEPS }),
            second({ status: 'deploying', progressSteps: STEPS })
          ]
        })

        const { response, $ } = await open(PROGRESS_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect($('[data-progress-refresh]')).toHaveLength(1)
      })

      test(
        'follows the whole request from a link that names the team by ' +
          'its id',
        async () => {
          await afterRequest()
          mockPage({
            deployments: [
              first({ status: 'active', progressSteps: STEPS }),
              second({ status: 'deploying', progressSteps: STEPS })
            ]
          })

          const { $ } = await open(
            '/teams/team-1/environments/development/add-model/progress/' +
              'deployment-1'
          )

          expect(text($, 'h1')).toBe('Setting up your models')
        }
      )

      test(
        'follows only the deployment in the address once the session no ' +
          'longer remembers the request',
        async () => {
          mockPage({
            deployments: [
              first({ status: 'deploying', progressSteps: STEPS }),
              second({ status: 'queued', progressSteps: STEPS })
            ]
          })

          const { response, $ } = await open(PROGRESS_URL)

          expect(text($, 'h1')).toBe('Setting up GPT-4o')
          expect(response.result).not.toContain('GPT-4.1 nano')
        }
      )

      test('goes to the ready page when every model is ready', async () => {
        await afterRequest()
        mockPage({ deployments: [first(), second()], catalogue: null })

        const { response } = await open(PROGRESS_URL)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(READY_URL)
      })

      test('goes to the failed page when a model failed', async () => {
        await afterRequest()
        mockPage({
          deployments: [first(), second({ status: 'deploy-failed' })],
          catalogue: null
        })

        const { response } = await open(PROGRESS_URL)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(FAILED_URL)
      })
    })

    describe('once the request has finished', () => {
      test.each([
        ['ready', 'active', READY_URL],
        ['failed', 'deploy-failed', FAILED_URL],
        ['checks failed', 'checks-failed', FAILED_URL],
        ['timed out', 'timed-out', FAILED_URL]
      ])(
        'goes to the page that says how it went when it is %s',
        async (_name, status, location) => {
          mockPage({ deployments: [deployment({ status })], catalogue: null })

          const { response } = await open(PROGRESS_URL)

          expect(response.statusCode).toBe(statusCodes.seeOther)
          expect(response.headers.location).toBe(location)
        }
      )

      test('does not read the catalogue, or any credential', async () => {
        mockPage({ deployments: [deployment()], catalogue: null })

        await open(PROGRESS_URL)

        expect(calledWith('/v1/models')).toBe(false)
        expect(calledWith('/v1/credentials')).toBe(false)
      })
    })

    describe('when the request is not what the address says', () => {
      test('moves to the environment the deployment is in', async () => {
        mockPage({
          deployments: [deployment({ environment: 'qa', status: 'deploying' })],
          catalogue: null
        })

        const { response } = await open(PROGRESS_URL)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(
          `${TEST_ADD_MODEL_URL}/progress/deployment-1`
        )
      })

      test('keeps the query when it moves', async () => {
        mockPage({
          deployments: [deployment({ environment: 'qa', status: 'deploying' })],
          catalogue: null
        })

        const { response } = await open(FRAGMENT_URL)

        expect(response.headers.location).toBe(
          `${TEST_ADD_MODEL_URL}/progress/deployment-1?fragment=status`
        )
      })

      test.each(['removing', 'removed'])(
        'sends a %s model to the environment page, where it is shown',
        async (status) => {
          mockPage({
            deployments: [deployment({ status })],
            catalogue: null
          })

          const { response } = await open(PROGRESS_URL)

          expect(response.statusCode).toBe(statusCodes.seeOther)
          expect(response.headers.location).toBe(ENVIRONMENT_URL)
        }
      )

      test('shows Request not found for another deployment', async () => {
        mockPage({
          deployments: [deployment({ _id: 'another-deployment' })],
          catalogue: null
        })

        const { response, $ } = await open(addModelUrl('progress/unknown'))

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(text($, 'h1')).toBe('Request not found')
      })

      test.each([404, 403])(
        'shows Request not found when the backend refuses the team (%i)',
        async (status) => {
          mockResponse(NOT_FOUND, { status })

          const { response, $ } = await open(PROGRESS_URL)

          expect(response.statusCode).toBe(statusCodes.notFound)
          expect(text($, 'h1')).toBe('Request not found')
          expect(calledWith('/deployments')).toBe(false)
        }
      )

      test('shows Request not found when no deployments exist', async () => {
        mockResponse(teamWithMembers())
        mockResponse(NOT_FOUND, { status: 404 })

        const { response } = await open(PROGRESS_URL)

        expect(response.statusCode).toBe(statusCodes.notFound)
      })

      test('lets a fault in finding the team through', async () => {
        mockResponse({ message: 'Broken', code: 'error' }, { status: 500 })

        const { response } = await open(PROGRESS_URL)

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      })

      test.each(['nowhere', 'qa', 'production', 'a%2Fb%3Fc'])(
        'shows Page not found for the environment address %s, asking nothing',
        async (slug) => {
          const calls = fetchMock.mock.calls.length

          const { response, $ } = await open(
            `/teams/flood-risk-team/environments/${slug}/add-model/` +
              'progress/deployment-1'
          )

          expect(response.statusCode).toBe(statusCodes.notFound)
          expect(text($, 'h1')).toBe('Page not found')
          expect(fetchMock.mock.calls).toHaveLength(calls)
        }
      )

      test('reads the team from whatever the address names', async () => {
        mockResponse(teamWithMembers())
        mockResponse({ items: [deployment({ status: 'deploying' })] })
        mockResponse({ items: [sampleModel] })

        const { response } = await open(
          '/teams/team-1/environments/development/add-model/progress/' +
            'deployment-1'
        )

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(calledWith('/v1/teams/team-1/deployments')).toBe(true)
      })

      test('sends someone who is signed out to sign in', async () => {
        const { statusCode, headers } = await get(server, {}, PROGRESS_URL)

        expect(statusCode).toBe(statusCodes.found)
        expect(headers.location).toContain('/sign-in')
      })
    })

    describe('as a fragment (?fragment=status)', () => {
      function moving () {
        mockPage({
          deployments: [
            deployment({ status: 'deploying', progressSteps: STEPS })
          ]
        })
      }

      test(
        'is only the steps and the Check progress link, with an ETag and ' +
          'no-store',
        async () => {
          moving()

          const { statusCode, result, headers } = await get(
            server,
            cookies,
            FRAGMENT_URL
          )
          const $ = load(result)

          expect(statusCode).toBe(statusCodes.ok)
          expect(headers['content-type']).toContain('text/html')
          expect(headers['cache-control']).toBe('no-store')
          expect(headers.etag).toMatch(/^"[^"]+"$/)
          expect($('[data-in-progress]').attr('data-in-progress')).toBe('true')
          expect($('[data-testid="step-list-item"]')).toHaveLength(5)
          expect($('[data-testid="check-progress"]').attr('href')).toBe(
            PROGRESS_URL
          )
          expect(result).not.toContain('<html')
          expect(result).not.toContain('request-lead')
        }
      )

      test('has the same ETag whenever nothing has moved', async () => {
        moving()
        const one = await get(server, cookies, FRAGMENT_URL)

        moving()
        const two = await get(server, cookies, FRAGMENT_URL)

        expect(two.headers.etag).toBe(one.headers.etag)
      })

      test('answers 304, with no-store, to the same version', async () => {
        moving()
        const one = await get(server, cookies, FRAGMENT_URL)

        moving()
        const two = await get(server, cookies, FRAGMENT_URL, {
          'if-none-match': one.headers.etag
        })

        expect(two.statusCode).toBe(statusCodes.notModified)
        expect(two.headers['cache-control']).toBe('no-store')
      })

      test('answers 200 with a new ETag when a step has moved on', async () => {
        moving()
        const one = await get(server, cookies, FRAGMENT_URL)

        mockPage({
          deployments: [
            deployment({
              status: 'deployed',
              progressSteps: STEPS.map((step) => ({ ...step, state: 'done' }))
            })
          ]
        })
        const two = await get(server, cookies, FRAGMENT_URL, {
          'if-none-match': one.headers.etag
        })

        expect(two.statusCode).toBe(statusCodes.ok)
        expect(two.headers.etag).not.toBe(one.headers.etag)
        expect(
          load(two.result)('[data-in-progress]').attr('data-in-progress')
        ).toBe('true')
      })

      test.each([
        ['ready', 'active'],
        ['failed', 'deploy-failed'],
        ['timed out', 'timed-out']
      ])(
        'says it has finished, and links to the result, once it is %s',
        async (_name, status) => {
          mockPage({ deployments: [deployment({ status })] })

          const { statusCode, result } = await get(
            server,
            cookies,
            FRAGMENT_URL
          )
          const $ = load(result)

          expect(statusCode).toBe(statusCodes.ok)
          expect($('[data-in-progress]').attr('data-in-progress')).toBe(
            'false'
          )
          expect($('[data-testid="check-progress"]').text()).toBe(
            'See the result'
          )
          expect($('[data-testid="check-progress"]').attr('href')).toBe(
            PROGRESS_URL
          )
          expect(result).toContain('This request has finished.')
          expect(calledWith('/v1/credentials')).toBe(false)
        }
      )

      test('sends a removed model to the environment page', async () => {
        mockResponse(teamWithMembers())
        mockResponse({ items: [deployment({ status: 'removed' })] })

        const { statusCode, headers } = await get(server, cookies, FRAGMENT_URL)

        expect(statusCode).toBe(statusCodes.seeOther)
        expect(headers.location).toBe(ENVIRONMENT_URL)
      })

      test('is not found for a deployment the person cannot see', async () => {
        mockResponse(NOT_FOUND, { status: 404 })

        const { statusCode } = await get(server, cookies, FRAGMENT_URL)

        expect(statusCode).toBe(statusCodes.notFound)
      })
    })
  })

  describe('the model is ready (ready)', () => {
    test(
      'has a blue panel, what to do next and the way to the environment, ' +
        'in one half of the page',
      async () => {
        mockPage({ deployments: [deployment()] })

        const { response, $ } = await open(READY_URL)
        const panel = '[data-testid="ready-panel"]'
        const next = '[data-testid="continue-to-connect"]'

        expect(response.statusCode).toBe(statusCodes.ok)
        expectTeamBar($)
        expect($('title').text()).toContain(
          'GPT-4o is ready, Flood Risk Team | AI Platform Portal'
        )
        expect(text($, `${panel} h1`)).toBe('GPT-4o is ready')
        expect($(panel).hasClass('app-panel--blue')).toBe(true)
        expect(text($, `${panel} .govuk-panel__body`)).toBe('in Development')
        expect(text($, 'main h2')).toBe('Next, connect your code')
        expect($('.govuk-grid-column-one-half h2')).toHaveLength(1)
        expect(text($, next)).toBe('Continue')
        expect($(next).attr('href')).toBe(`${ENVIRONMENT_URL}/connect`)
        expect($(next).hasClass('govuk-button')).toBe(true)
        expect(text($, '[data-testid="go-to-environment"]')).toBe(
          'Go to Development'
        )
        expect($('[data-testid="go-to-environment"]').attr('href')).toBe(
          ENVIRONMENT_URL
        )
        expect($('.govuk-back-link')).toHaveLength(0)
      }
    )

    test.each([
      ['an admin', 'admin'],
      ['a member', 'user']
    ])(
      'shows %s no client secret, and reads no credential',
      async (_who, role) => {
        mockPage({ role, deployments: [deployment()] })

        const { response } = await open(READY_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(response.result).not.toContain('client secret')
        expect(response.result).not.toContain('Ask an admin')
        expect(response.result).not.toContain('Show the client secret')
        expect(calledWith('/v1/credentials')).toBe(false)
        expect(calledWith('/reveal')).toBe(false)
      }
    )

    test('says "are ready" for the remembered request', async () => {
      await afterRequest()
      mockPage({ deployments: [first(), second()] })

      const { $ } = await open(addModelUrl('ready'))

      expect(text($, '[data-testid="ready-panel"] h1')).toBe(
        'GPT-4o and GPT-4.1 nano are ready'
      )
    })

    test('says the environment of the address, once it is open', async () => {
      config.set('teamEnvironments', ['infradev', 'qa'])
      mockPage({ deployments: [deployment({ environment: 'qa' })] })

      const { $ } = await open(
        `${TEST_ADD_MODEL_URL}/ready?deployment=deployment-1`
      )

      expect(text($, '[data-testid="ready-panel"] .govuk-panel__body')).toBe(
        'in Test'
      )
      expect($('[data-testid="continue-to-connect"]').attr('href')).toBe(
        '/teams/flood-risk-team/environments/test/connect'
      )
      expect(text($, '[data-testid="go-to-environment"]')).toBe('Go to Test')
    })

    test('goes to the wait while the request is still on its way', async () => {
      mockPage({
        deployments: [deployment({ status: 'deploying' })],
        catalogue: null
      })

      const { response } = await open(READY_URL)

      expect(response.statusCode).toBe(statusCodes.seeOther)
      expect(response.headers.location).toBe(PROGRESS_URL)
    })

    test('goes to the failed page when the model failed', async () => {
      mockPage({
        deployments: [deployment({ status: 'deploy-failed' })],
        catalogue: null
      })

      const { response } = await open(READY_URL)

      expect(response.statusCode).toBe(statusCodes.seeOther)
      expect(response.headers.location).toBe(FAILED_URL)
    })

    test('goes to the environment page with no request named', async () => {
      mockResponse(teamWithMembers())
      mockResponse({ items: [deployment()] })

      const { response } = await open(addModelUrl('ready'))

      expect(response.statusCode).toBe(statusCodes.seeOther)
      expect(response.headers.location).toBe(ENVIRONMENT_URL)
    })

    test(
      'stays in this environment for an ID-less result page, rather than ' +
        'following a different environment’s remembered request',
      async () => {
        config.set('teamEnvironments', ['infradev', 'qa'])
        // Remembers a request made in Development (the default environment).
        await afterRequest()

        mockResponse(teamWithMembers())
        mockResponse({ items: [first(), second()] })

        const { response } = await open(`${TEST_ADD_MODEL_URL}/ready`)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(
          '/teams/flood-risk-team/environments/test'
        )
      }
    )

    test('moves to the environment the deployment is in', async () => {
      mockPage({
        deployments: [deployment({ environment: 'qa' })],
        catalogue: null
      })

      const { response } = await open(READY_URL)

      expect(response.headers.location).toBe(
        `${TEST_ADD_MODEL_URL}/ready?deployment=deployment-1`
      )
    })

    test('sends a removed model to the environment page', async () => {
      mockPage({
        deployments: [deployment({ status: 'removed' })],
        catalogue: null
      })

      const { response } = await open(READY_URL)

      expect(response.headers.location).toBe(ENVIRONMENT_URL)
    })

    test('refuses a deployment that is not an id', async () => {
      const { response } = await open(addModelUrl('ready?deployment=a%20b'))

      expect(response.statusCode).toBe(statusCodes.badRequest)
    })

    test('shows Request not found to a person outside the team', async () => {
      mockResponse(NOT_FOUND, { status: 404 })

      const { response, $ } = await open(READY_URL)

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect(text($, 'h1')).toBe('Request not found')
    })

    test('shows Page not found for an unusable environment', async () => {
      const calls = fetchMock.mock.calls.length

      const { response, $ } = await open(
        '/teams/flood-risk-team/environments/nowhere/add-model/ready'
      )

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect(text($, 'h1')).toBe('Page not found')
      expect(fetchMock.mock.calls).toHaveLength(calls)
    })

    test('has no page of its own for the old credential address', async () => {
      const { response } = await open('/connect/team/credential')

      expect(response.statusCode).toBe(statusCodes.notFound)
    })
  })

  describe('the model could not be set up (failed)', () => {
    function failedPage (overrides, options = {}) {
      mockPage({
        deployments: [
          deployment({
            _id: 'deployment-f',
            modelSlug: 'gpt-5-mini',
            status: 'deploy-failed',
            operationId: 'op-1234567-7f3k2',
            failureReason: 'Apply: gpt-5-mini is not available in eastus',
            links: {
              pullRequest: 'https://github.com/DEFRA/tenants/pull/214',
              applyRun: 'https://github.com/DEFRA/tenants/actions/runs/9',
              submitRun: 'https://github.com/DEFRA/tenants/actions/runs/8'
            },
            ...overrides
          }),
          deployment({ _id: 'deployment-ok', modelSlug: 'gpt-4o' })
        ],
        ...options
      })

      return open(addModelUrl('failed?deployment=deployment-f'))
    }

    test(
      'names the model in the heading, with the environment as the ' +
        'caption, in one half of the page',
      async () => {
        const { response, $ } = await failedPage()

        expect(response.statusCode).toBe(statusCodes.ok)
        expectTeamBar($)
        expect($('title').text()).toContain(
          'GPT-5 mini could not be set up, Flood Risk Team | ' +
            'AI Platform Portal'
        )
        expect(text($, 'h1')).toBe('GPT-5 mini could not be set up')
        expect(text($, '[data-testid="app-heading-caption"]')).toBe(
          'Development'
        )
        expect($('.govuk-grid-column-one-half h1')).toHaveLength(1)
      }
    )

    test('says why in plain words, and what is not affected', async () => {
      const { $ } = await failedPage()

      expect(text($, '[data-testid="failure-reason"]')).toBe(
        'GPT-5 mini is not available to teams in the UK or EU yet, so it ' +
          'could not be set up. It should not have been offered to you. ' +
          'GPT-4o is not affected.'
      )
    })

    test('tells who to contact, and quotes the reference', async () => {
      const { $ } = await failedPage()
      const contact = $('[data-testid="contact-support"]')

      expect(text($, 'main h2')).toBe('If it fails again')
      expect(contact.find('a').text()).toBe('Contact the AI Platform team')
      expect(contact.find('a').attr('href')).toMatch(/^mailto:.+@.+/)
      expect(text($, '[data-testid="contact-support"]')).toBe(
        'Contact the AI Platform team and quote AIP-7F3K2.'
      )
      expect(text($, '[data-testid="support-reference"]')).toBe('AIP-7F3K2')
    })

    test('leaves out the reference when the deployment has none', async () => {
      mockPage({
        deployments: [
          deployment({ status: 'checks-failed', operationId: undefined })
        ]
      })

      const { $ } = await open(FAILED_URL)

      expect(text($, '[data-testid="contact-support"]')).toBe(
        'Contact the AI Platform team.'
      )
      expect($('[data-testid="support-reference"]')).toHaveLength(0)
      expect($('main').text()).not.toContain('AIP-')
    })

    test.each([
      ['an admin', 'admin'],
      ['a member', 'user']
    ])('offers %s no way to try again or remove it', async (_who, role) => {
      mockPage({
        role,
        deployments: [deployment({ status: 'checks-failed' })]
      })

      const { response, $ } = await open(FAILED_URL)

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(response.result).not.toContain('Try again')
      expect(response.result).not.toContain('/remove')
      expect($('main form')).toHaveLength(0)
      expect($('main .govuk-button')).toHaveLength(0)
      expect(text($, '[data-testid="contact-support"]')).toContain('AIP-7F3K2')
    })

    test('shows the reference in the technical details', async () => {
      const { $ } = await failedPage()
      const table = $('[data-testid="technical-details"]')

      expect(table.find('.govuk-summary-list__key').first().text().trim()).toBe(
        'Reference'
      )
      expect(
        table.find('.govuk-summary-list__value').first().text().trim()
      ).toBe('AIP-7F3K2')
    })

    test('keeps the technical details closed, with the failure', async () => {
      const { response, $ } = await failedPage()
      const details = $('[data-testid="technical-details"]')

      expect(text($, '.govuk-details__summary-text')).toBe('Technical details')
      expect(details.attr('open')).toBeUndefined()
      expect(text($, '[data-testid="technical-details"]')).toContain(
        'Apply: gpt-5-mini is not available in eastus'
      )
      expect(
        details
          .find('a')
          .map((_, link) => [[$(link).text(), $(link).attr('href')]])
          .get()
      ).toEqual([
        ['Submit run', 'https://github.com/DEFRA/tenants/actions/runs/8'],
        ['Apply run', 'https://github.com/DEFRA/tenants/actions/runs/9']
      ])
      expect(response.result).not.toContain('tenants/pull/214')
    })

    test('shows only https links', async () => {
      const { response } = await failedPage({
        links: { submitRun: 'javascript:alert(1)' }
      })

      expect(response.result).not.toContain('javascript:alert')
      expect(response.result).not.toContain('Submit run')
    })

    test('logs the support reference with the operation', async () => {
      const warn = []
      let watching = true

      // A call-through spy on the request's real logger.
      server.ext('onRequest', (request, h) => {
        if (watching) {
          warn.push(vi.spyOn(request.logger, 'warn'))
        }

        return h.continue
      })
      mockPage({
        deployments: [
          deployment({ _id: 'deployment-f', status: 'deploy-failed' })
        ]
      })

      await open(addModelUrl('failed?deployment=deployment-f'))
      watching = false

      expect(warn[0]).toHaveBeenCalledWith(
        expect.objectContaining({
          supportReference: 'AIP-7F3K2',
          operationId: 'op-1234567-7f3k2',
          deploymentId: 'deployment-f',
          teamId: 'team-1',
          environment: 'infradev',
          modelSlug: 'gpt-4o',
          status: 'deploy-failed'
        }),
        'Showed the failed setup page, support reference AIP-7F3K2'
      )

      warn.forEach((spy) => spy.mockRestore())
    })

    test('shows a request that timed out as one that failed', async () => {
      mockPage({
        deployments: [
          deployment({
            status: 'timed-out',
            failureReason: 'The operation timed out.'
          })
        ]
      })

      const { response, $ } = await open(FAILED_URL)

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(text($, 'h1')).toBe('GPT-4o could not be set up')
      expect(text($, '[data-testid="technical-details"]')).toContain(
        'The operation timed out.'
      )
      expect(response.result).not.toContain('data-progress-refresh')
    })

    test('does not blame the offer for a model in the UK or EU', async () => {
      mockPage({ deployments: [deployment({ status: 'checks-failed' })] })

      const { $ } = await open(FAILED_URL)

      expect(text($, '[data-testid="failure-reason"]')).toBe(
        'GPT-4o could not be set up for Flood Risk Team.'
      )
    })

    test('says the resources were created when not confirmed', async () => {
      mockPage({
        deployments: [
          deployment({
            status: 'deploy-failed',
            verificationFailure: {
              reason: 'environment-not-configured',
              attempts: 5
            }
          })
        ]
      })

      const { $ } = await open(FAILED_URL)

      expect(text($, '[data-testid="failure-reason"]')).toBe(
        'GPT-4o was created for Flood Risk Team, but we could not confirm ' +
          'it is working.'
      )
    })

    test('names a model by its slug when the catalogue lacks it', async () => {
      mockPage({
        catalogue: [],
        deployments: [deployment({ status: 'checks-failed' })]
      })

      const { $ } = await open(FAILED_URL)

      expect(text($, 'h1')).toBe('gpt-4o could not be set up')
      expect(text($, '[data-testid="failure-reason"]')).toBe(
        'gpt-4o could not be set up for Flood Risk Team.'
      )
    })

    test('names every model that failed, with its reference', async () => {
      await afterRequest()
      mockPage({
        deployments: [
          first({
            status: 'checks-failed',
            operationId: 'op-aaaaaaa-11111',
            failureReason: 'First failed'
          }),
          second({
            status: 'deploy-failed',
            operationId: 'op-bbbbbbb-22222',
            failureReason: 'Second failed'
          })
        ]
      })

      const { $ } = await open(FAILED_URL)

      expect(text($, 'h1')).toBe('GPT-4o and GPT-4.1 nano could not be set up')
      expect(text($, '[data-testid="support-reference"]')).toBe(
        'AIP-11111, AIP-22222'
      )
      expect(
        $('main h3')
          .map((_, h3) => $(h3).text())
          .get()
      ).toEqual(['GPT-4o', 'GPT-4.1 nano'])
      expect(text($, '[data-testid="technical-details"]')).toContain(
        'First failed'
      )
      expect(text($, '[data-testid="technical-details"]')).toContain(
        'Second failed'
      )
      expect(text($, '[data-testid="failure-reason"]')).not.toContain(
        'not affected'
      )
    })

    test('says the model that worked is not affected', async () => {
      await afterRequest()
      mockPage({
        deployments: [
          first(),
          second({ modelSlug: 'gpt-5-mini', status: 'deploy-failed' })
        ]
      })

      const { $ } = await open(addModelUrl('failed?deployment=deployment-2'))

      expect(text($, 'h1')).toBe('GPT-5 mini could not be set up')
      expect(text($, '[data-testid="failure-reason"]')).toContain(
        'GPT-4o is not affected.'
      )
    })

    test('goes to the wait while the request is still on its way', async () => {
      mockPage({
        deployments: [deployment({ status: 'deploying' })],
        catalogue: null
      })

      const { response } = await open(FAILED_URL)

      expect(response.statusCode).toBe(statusCodes.seeOther)
      expect(response.headers.location).toBe(PROGRESS_URL)
    })

    test('goes to the ready page when nothing failed', async () => {
      mockPage({ deployments: [deployment()], catalogue: null })

      const { response } = await open(FAILED_URL)

      expect(response.statusCode).toBe(statusCodes.seeOther)
      expect(response.headers.location).toBe(READY_URL)
    })

    test('moves to the environment the deployment is in', async () => {
      mockPage({
        deployments: [
          deployment({ environment: 'qa', status: 'deploy-failed' })
        ],
        catalogue: null
      })

      const { response } = await open(FAILED_URL)

      expect(response.headers.location).toBe(
        `${TEST_ADD_MODEL_URL}/failed?deployment=deployment-1`
      )
    })

    test('shows Request not found to a person outside the team', async () => {
      mockResponse(NOT_FOUND, { status: 404 })

      const { response, $ } = await open(FAILED_URL)

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect(text($, 'h1')).toBe('Request not found')
    })

    test('shows Page not found for an unusable environment', async () => {
      const calls = fetchMock.mock.calls.length

      const { response, $ } = await open(
        '/teams/flood-risk-team/environments/qa/add-model/failed'
      )

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect(text($, 'h1')).toBe('Page not found')
      expect(fetchMock.mock.calls).toHaveLength(calls)
    })
  })
})
