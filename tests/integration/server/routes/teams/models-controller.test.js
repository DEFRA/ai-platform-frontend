import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi, reply } from '../../../../fixtures/api-mock.js'
import {
  INFRADEV_URL,
  OVERVIEW_URL,
  detail,
  operationsAnswer
} from '../../../../fixtures/environments-helpers.js'
import {
  signInViaOidc,
  mergeCookies,
  cookieHeader
} from '../../../../fixtures/oidc-session-helpers.js'
import {
  sampleModel,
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

const TEAM_PATH = `/v1/teams/${sampleTeam.slug}`
const TEAM_URL = `/teams/${sampleTeam.slug}`
const ENVIRONMENT_URL = INFRADEV_URL
const REMOVE_URL = `${ENVIRONMENT_URL}/models/deployment-1/remove`
const OLD_REMOVE_URL = `${TEAM_URL}/models/deployment-1/remove`
const DEPLOYMENT_PATH = `${TEAM_PATH}/deployments/deployment-1`
const NOT_FOUND = reply(404, { code: 'not-found', message: 'Not Found' })

function deployment (overrides = {}) {
  return {
    _id: 'deployment-1',
    teamId: 'team-1',
    modelSlug: 'gpt-4o',
    environment: 'infradev',
    status: 'active',
    ...overrides
  }
}

function text ($, selector) {
  return $(selector).text().replace(/\s+/g, ' ').trim()
}

describe('removing a model from a team', () => {
  const configured = config.get('teamEnvironments')
  let server
  let cookies

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    config.set('teamEnvironments', configured)
    await server.stop({ timeout: 0 })
  })

  beforeEach(async () => {
    fetchMock.resetMocks()
    cookies = await signInViaOidc(server, fetchMock)
  })

  afterEach(() => {
    config.set('teamEnvironments', configured)
  })

  function backend ({
    role = 'admin',
    current = deployment(),
    ...routes
  } = {}) {
    mockApi(fetchMock, {
      [`GET ${TEAM_PATH}`]: { ...teamWithMembers(role), environments: [] },
      [`GET ${DEPLOYMENT_PATH}`]: { deployment: current },
      'GET /v1/models/gpt-4o': sampleModel,
      ...routes
    })
  }

  function get (url, jar = cookies) {
    return server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(jar) }
    })
  }

  function post (url = REMOVE_URL) {
    return server.inject({
      method: 'POST',
      url,
      headers: { cookie: cookieHeader(cookies) },
      payload: { crumb: cookies.crumb }
    })
  }

  // The environment page, as the redirect after a removal opens it.
  async function openTeamPage (response) {
    mockApi(fetchMock, {
      [`GET ${TEAM_PATH}`]: teamWithMembers('admin'),
      [`GET ${TEAM_PATH}/environments/infradev`]: detail(),
      [`GET ${TEAM_PATH}/operations`]: operationsAnswer(),
      'GET /v1/models': { items: [sampleModel] },
      'GET /v1/credentials': { items: [] }
    })

    return get(ENVIRONMENT_URL, mergeCookies(cookies, response))
  }

  describe('asking an admin to confirm', () => {
    test(
      'is the shared confirm page: the model and environment in the ' +
        'question, what stops working, one red button and Cancel',
      async () => {
        backend()

        const { statusCode, result } = await get(REMOVE_URL)
        const $ = load(result)

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain(
          'data-testid="team-bar-name">Flood Risk Team</strong>'
        )
        expect(text($, 'h1')).toBe('Remove GPT-4o from Development?')
        expect($('title').text()).toContain('Remove GPT-4o from Development?')
        expect(text($, '[data-testid="confirm-action-caption"]')).toBe(
          'Flood Risk Team'
        )
        expect(text($, '[data-testid="confirm-action-line"]')).toBe(
          'Your team’s other models and its client secret are not affected.'
        )
        expect(text($, '.govuk-warning-text')).toContain(
          'Anything calling GPT-4o in Development stops working once it has ' +
            'gone. This takes a few minutes.'
        )
        expect(text($, '.govuk-warning-text')).not.toContain('straight away')
        expect($('main button')).toHaveLength(1)
        expect(text($, 'main button')).toBe('Remove model')
        expect($('main button').hasClass('govuk-button--warning')).toBe(true)
        expect($('[data-testid="confirm-action-cancel"]').attr('href')).toBe(
          ENVIRONMENT_URL
        )
        expect($('.govuk-back-link').attr('href')).toBe(ENVIRONMENT_URL)
        expect($('input[type="radio"], .govuk-summary-list')).toHaveLength(0)
        expect($('main form input[name="crumb"]')).toHaveLength(1)
      }
    )

    test.each(['checks-failed', 'deploy-failed', 'timed-out', 'deploying'])(
      'is not offered for a model that is %s',
      async (status) => {
        backend({ current: deployment({ status }) })

        const { statusCode } = await get(REMOVE_URL)

        expect(statusCode).toBe(statusCodes.notFound)
      }
    )

    test(
      'names the model by its slug ' + 'when the catalogue cannot say',
      async () => {
        backend({
          'GET /v1/models/gpt-4o': reply(502, { code: 'upstream-unavailable' })
        })

        const { statusCode, result } = await get(REMOVE_URL)

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain('Remove gpt-4o from Development?')
      }
    )

    test.each([
      ['a member who is not an admin', { role: 'user' }],
      [
        'someone who is not on the team, such as a person with only ' +
          'their own keys',
        { [`GET ${TEAM_PATH}`]: NOT_FOUND }
      ],
      [
        'a model that is not the team’s',
        { [`GET ${DEPLOYMENT_PATH}`]: NOT_FOUND }
      ],
      [
        'a model still being set up',
        { current: deployment({ status: 'deploying' }) }
      ],
      [
        'a model already being removed',
        { current: deployment({ status: 'removing' }) }
      ]
    ])('is not found for %s', async (_who, overrides) => {
      backend(overrides)

      const { statusCode, result } = await get(REMOVE_URL)

      expect(statusCode).toBe(statusCodes.notFound)
      expect(result).toContain('Model not found')
      expect(result).not.toContain('Remove GPT-4o')
    })

    test(
      'is not found at the address of another environment, for the page ' +
        'and the removal, and removes nothing',
      async () => {
        config.set('teamEnvironments', ['infradev', 'qa'])
        backend()

        const other = `${OVERVIEW_URL}/test/models/deployment-1/remove`

        expect((await get(other)).statusCode).toBe(statusCodes.notFound)
        expect((await post(other)).statusCode).toBe(statusCodes.notFound)
        expect(
          fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')
        ).toBe(false)
      }
    )

    test.each(['test', 'nowhere'])(
      'is Page not found for %s, which is not an available environment, ' +
        'before the backend is asked',
      async (slug) => {
        backend()

        const url = `${OVERVIEW_URL}/${slug}/models/deployment-1/remove`

        for (const response of [await get(url), await post(url)]) {
          expect(response.statusCode).toBe(statusCodes.notFound)
          expect(text(load(response.result), 'h1')).toBe('Page not found')
        }

        expect(
          fetchMock.mock.calls.some(([url]) => url.includes(DEPLOYMENT_PATH))
        ).toBe(false)
      }
    )

    test('fails rather than hiding a team lookup that broke', async () => {
      backend({
        [`GET ${TEAM_PATH}`]: reply(502, { code: 'upstream-unavailable' })
      })

      const { statusCode } = await get(REMOVE_URL)

      expect(statusCode).toBe(statusCodes.internalServerError)
    })
  })

  describe('the old address, which had no environment', () => {
    test('moves permanently to the environment the model is in', async () => {
      backend()

      const { statusCode, headers } = await get(`${OLD_REMOVE_URL}?x=1`)

      expect(statusCode).toBe(statusCodes.movedPermanently)
      expect(headers.location).toBe(`${REMOVE_URL}?x=1`)
    })

    test('names the model’s own environment, not the first one', async () => {
      config.set('teamEnvironments', ['infradev', 'qa'])
      backend({ current: deployment({ environment: 'qa' }) })

      const { headers } = await get(OLD_REMOVE_URL)

      expect(headers.location).toBe(
        `${OVERVIEW_URL}/test/models/deployment-1/remove`
      )
    })

    test('is not found for a model that is not the team’s', async () => {
      backend({ [`GET ${DEPLOYMENT_PATH}`]: NOT_FOUND })

      const { statusCode, result } = await get(OLD_REMOVE_URL)

      expect(statusCode).toBe(statusCodes.notFound)
      expect(result).toContain('Model not found')
    })

    test('has no old POST', async () => {
      backend()

      const { statusCode } = await post(OLD_REMOVE_URL)

      expect(statusCode).toBe(statusCodes.notFound)
      expect(
        fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')
      ).toBe(false)
    })
  })

  describe('removing it', () => {
    test(
      'asks the backend to remove it, and the environment page says it ' +
        'is on its way, once',
      async () => {
        backend({
          [`DELETE ${DEPLOYMENT_PATH}`]: reply(202, {
            deployment: deployment({ status: 'removing' })
          })
        })

        const removed = await post()

        expect(removed.statusCode).toBe(statusCodes.seeOther)
        expect(removed.headers.location).toBe(ENVIRONMENT_URL)

        const [, init] = fetchMock.mock.calls.find(
          ([url, options]) =>
            url.includes(DEPLOYMENT_PATH) && options.method === 'DELETE'
        )

        expect(init.headers).not.toHaveProperty('x-user-id')

        const jar = mergeCookies(cookies, removed)
        const page = await openTeamPage(removed)

        expect(page.result).toContain('data-testid="team-notification"')
        expect(page.result).toContain('govuk-notification-banner--success')
        expect(page.result).toContain(
          '<h3 class="govuk-notification-banner__heading">GPT-4o is ' +
            'being removed from Development</h3>'
        )
        expect(page.result).toContain(
          'Apps using it through your team’s address will stop working ' +
            'once it has gone. This takes a few minutes.'
        )
        // The banner sits above the caption, and is shown only once.
        expect(page.result.indexOf('team-notification')).toBeLessThan(
          page.result.indexOf('govuk-caption-xl')
        )

        const again = await get(ENVIRONMENT_URL, mergeCookies(jar, page))

        expect(again.result).not.toContain('data-testid="team-notification"')
      }
    )

    test('reports a model that was removed at once', async () => {
      backend({
        [`DELETE ${DEPLOYMENT_PATH}`]: {
          deployment: deployment({ status: 'removed' })
        }
      })

      const page = await openTeamPage(await post())

      expect(page.result).toContain('GPT-4o has been removed from Development')
    })

    test.each([
      [
        'deployment-not-removable',
        'Only a model that has been set up and is ready can be removed.'
      ],
      [
        'team-file-busy',
        'Another change to this team is in progress. Try again in a ' +
          'few minutes.'
      ],
      ['admin-required', 'Only a team admin can remove a model.'],
      ['some-new-code', 'The backend’s own words.']
    ])('explains a refusal (%s) in the same place', async (code, message) => {
      backend({
        [`DELETE ${DEPLOYMENT_PATH}`]: reply(409, {
          statusCode: 409,
          error: 'Conflict',
          message: 'The backend’s own words.',
          code
        })
      })

      const removed = await post()

      expect(removed.statusCode).toBe(statusCodes.seeOther)
      expect(removed.headers.location).toBe(ENVIRONMENT_URL)

      const page = await openTeamPage(removed)

      expect(page.result).toContain('data-testid="team-notification"')
      expect(page.result).not.toContain('govuk-notification-banner--success')
      expect(page.result).toContain(message)
    })

    test('surfaces an unknown model as not found', async () => {
      backend({ [`DELETE ${DEPLOYMENT_PATH}`]: NOT_FOUND })

      const { statusCode, result } = await post()

      expect(statusCode).toBe(statusCodes.notFound)
      expect(result).toContain('Model not found')
    })

    test('fails rather than hiding a broken backend', async () => {
      backend({
        [`DELETE ${DEPLOYMENT_PATH}`]: reply(502, {
          code: 'upstream-unavailable',
          message: 'GitOps is down'
        })
      })

      const { statusCode } = await post()

      expect(statusCode).toBe(statusCodes.internalServerError)
    })
  })

  test('is for signed-in people only', async () => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: REMOVE_URL
    })

    expect(statusCode).toBe(302)
    expect(headers.location).toContain('/sign-in')
  })
})
