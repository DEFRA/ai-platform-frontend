import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import {
  cookieHeader,
  mergeCookies,
  signInViaOidc
} from '../../../../fixtures/oidc-session-helpers.js'
import {
  teamConnectHelpers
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

const { get, post, mockTeam, mockModelChoices } = teamConnectHelpers(fetchMock)

const ADD_MODEL = '/teams/flood-risk-team/environments/development/add-model'

describe('the old addresses of adding a model', () => {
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

  async function moved (url) {
    const calls = fetchMock.mock.calls.length
    const response = await get(server, cookies, url)

    return {
      statusCode: response.statusCode,
      location: response.headers.location,
      asked: fetchMock.mock.calls.length - calls,
      response
    }
  }

  describe('the start (/connect/team/start)', () => {
    test.each([
      [
        'the team, the environment and the model',
        'modelSlug=gpt-4o&teamId=flood-risk-team&environment=infradev',
        `${ADD_MODEL}?model=gpt-4o`
      ],
      [
        'the team and the environment',
        'teamId=flood-risk-team&environment=infradev',
        ADD_MODEL
      ],
      [
        'the team and the model, in the first available environment',
        'teamId=flood-risk-team&modelSlug=gpt-4o',
        `${ADD_MODEL}?model=gpt-4o`
      ],
      [
        'the team alone, in the first available environment',
        'teamId=flood-risk-team',
        ADD_MODEL
      ]
    ])('moves %s to the add-a-model address', async (_name, query, to) => {
      const { statusCode, location, asked } = await moved(
        `/connect/team/start?${query}`
      )

      expect(statusCode).toBe(statusCodes.movedPermanently)
      expect(location).toBe(to)
      expect(asked).toBe(0)
    })

    test.each([
      ['the model', '?modelSlug=gpt-4o', '/start/team?model=gpt-4o'],
      ['nothing', '', '/start/team']
    ])('moves %s without a team to the team question', async (_n, q, to) => {
      const { statusCode, location } = await moved(`/connect/team/start${q}`)

      expect(statusCode).toBe(statusCodes.movedPermanently)
      expect(location).toBe(to)
    })

    test('names the environment of a team address by its slug', async () => {
      config.set('teamEnvironments', ['infradev', 'qa'])

      const { statusCode, location } = await moved(
        '/connect/team/start?teamId=flood-risk-team&environment=qa'
      )

      expect(statusCode).toBe(statusCodes.movedPermanently)
      expect(location).toBe(
        '/teams/flood-risk-team/environments/test/add-model'
      )
    })

    test('keeps the first open environment, none being named', async () => {
      config.set('teamEnvironments', ['qa', 'prod'])

      const { location } = await moved(
        '/connect/team/start?teamId=flood-risk-team'
      )

      expect(location).toBe(
        '/teams/flood-risk-team/environments/test/add-model'
      )
    })

    test.each(['qa', 'preprod', 'nowhere'])(
      'answers Page not found for %s, which is not an available environment',
      async (environment) => {
        const { statusCode, location, asked, response } = await moved(
          '/connect/team/start?teamId=flood-risk-team&' +
            `environment=${environment}`
        )

        expect(statusCode).toBe(statusCodes.notFound)
        expect(location).toBeUndefined()
        expect(load(response.result)('h1').text()).toBe('Page not found')
        expect(asked).toBe(0)
      }
    )

    test('answers Page not found when no environment is open', async () => {
      config.set('teamEnvironments', ['sandbox'])

      const { statusCode, response } = await moved(
        '/connect/team/start?teamId=flood-risk-team'
      )

      expect(statusCode).toBe(statusCodes.notFound)
      expect(load(response.result)('h1').text()).toBe('Page not found')
    })

    test.each([
      '/connect/team/start?modelSlug=../admin',
      '/connect/team/start?modelSlug=',
      '/connect/team/start?modelSlug=GPT%204o',
      '/connect/team/start?environment=infradev',
      '/connect/team/start?teamId=',
      '/connect/team/start?teamId=flood-risk-team&environment=',
      '/connect/team/start?teamId=Flood%20Risk&environment=infradev',
      '/connect/team/start?teamId=flood-risk-team&environment=infra%2Fdev'
    ])('refuses %s', async (url) => {
      const { statusCode, location } = await moved(url)

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(location).toBeUndefined()
    })

    test.each([
      [
        'with a team',
        'teamId=flood-risk-team&modelSlug=gpt-4o&utm_source=mail',
        `${ADD_MODEL}?utm_source=mail&model=gpt-4o`
      ],
      [
        'with no team',
        'modelSlug=gpt-4o&utm_source=mail&x=1',
        '/start/team?utm_source=mail&x=1&model=gpt-4o'
      ],
      [
        'with the environment, which becomes the address',
        'teamId=flood-risk-team&environment=infradev&utm_source=mail',
        `${ADD_MODEL}?utm_source=mail`
      ]
    ])(
      'keeps a key it does not know, rather than refusing it, %s',
      async (_name, query, to) => {
        const { statusCode, location } = await moved(
          `/connect/team/start?${query}`
        )

        expect(statusCode).toBe(statusCodes.movedPermanently)
        expect(location).toBe(to)
      }
    )
    test('sends a signed-out person to sign in, keeping the page', async () => {
      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url: '/connect/team/start?modelSlug=gpt-4o'
      })

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(
        '/sign-in?returnTo=%2Fconnect%2Fteam%2Fstart%3FmodelSlug%3Dgpt-4o'
      )
    })
  })

  describe('the questions that held the team in the session', () => {
    async function draftInTest () {
      config.set('teamEnvironments', ['infradev', 'qa'])
      mockTeam()
      mockModelChoices()

      const response = await post(
        server,
        cookies,
        '/teams/flood-risk-team/environments/test/add-model',
        { modelSlugs: 'gpt-4o' }
      )

      expect(response.statusCode).toBe(statusCodes.seeOther)
      cookies = mergeCookies(cookies, response)
    }

    test.each(['select', 'model', 'details', 'check'])(
      'moves /connect/team/%s to the team question',
      async (step) => {
        const { statusCode, location, asked } = await moved(
          `/connect/team/${step}`
        )

        expect(statusCode).toBe(statusCodes.movedPermanently)
        expect(location).toBe('/start/team')
        expect(asked).toBe(0)
      }
    )

    test.each(['select', 'model', 'details', 'check'])(
      'keeps the query of /connect/team/%s, whatever it holds',
      async (step) => {
        const { location } = await moved(
          `/connect/team/${step}?change=check&utm_source=mail`
        )

        expect(location).toBe('/start/team?change=check&utm_source=mail')
      }
    )

    test.each([
      ['model', ''],
      ['details', '/details'],
      ['check', '/check']
    ])(
      'moves %s to the draft’s matching step in Test',
      async (step, suffix) => {
        await draftInTest()

        const { statusCode, location, asked } = await moved(
          `/connect/team/${step}?change=check&utm_source=mail`
        )

        expect(statusCode).toBe(statusCodes.movedPermanently)
        expect(location).toBe(
          '/teams/flood-risk-team/environments/test/add-model' +
            `${suffix}?change=check&utm_source=mail`
        )
        expect(asked).toBe(0)
      }
    )

    test('keeps the team question for select even with a draft', async () => {
      await draftInTest()

      const { location } = await moved('/connect/team/select?source=mail')

      expect(location).toBe('/start/team?source=mail')
    })

    test.each(['model', 'details', 'check'])(
      'moves %s to the team question if the draft environment is unavailable',
      async (step) => {
        await draftInTest()
        config.set('teamEnvironments', ['infradev'])

        const { location } = await moved(`/connect/team/${step}?source=mail`)

        expect(location).toBe('/start/team?source=mail')
      }
    )

    test('does not use a draft left by another signed-in person', async () => {
      await draftInTest()
      fetchMock.mockResponseOnce(JSON.stringify({
        user: { _id: 'user-2', displayName: 'Another User' },
        team: null
      }))
      cookies = mergeCookies(cookies, await server.inject({
        method: 'GET',
        url: '/auth/login',
        headers: { cookie: cookieHeader(cookies) }
      }))
      cookies = mergeCookies(cookies, await server.inject({
        method: 'GET',
        url: '/auth/callback?code=abc&state=state-123',
        headers: { cookie: cookieHeader(cookies) }
      }))

      const { location } = await moved('/connect/team/check?source=mail')

      expect(location).toBe('/start/team?source=mail')
    })
  })

  describe('a request\u2019s page (/connect/team/request/{team}/{id})', () => {
    test('moves to the progress page of the first environment', async () => {
      const { statusCode, location, asked } = await moved(
        '/connect/team/request/flood-risk-team/deployment-1'
      )

      expect(statusCode).toBe(statusCodes.movedPermanently)
      expect(location).toBe(`${ADD_MODEL}/progress/deployment-1`)
      expect(asked).toBe(0)
    })

    test('keeps the query, so the status fragment still works', async () => {
      const { location } = await moved(
        '/connect/team/request/flood-risk-team/deployment-1?fragment=status'
      )

      expect(location).toBe(
        `${ADD_MODEL}/progress/deployment-1?fragment=status`
      )
    })

    test('encodes the team and the request in the new address', async () => {
      const { location } = await moved(
        '/connect/team/request/a%2Fb%3Fc/d%2Fe'
      )

      expect(location).toBe(
        '/teams/a%2Fb%3Fc/environments/development/add-model/progress/d%2Fe'
      )
    })

    test('answers Page not found when no environment is open', async () => {
      config.set('teamEnvironments', ['sandbox'])

      const { statusCode, response } = await moved(
        '/connect/team/request/flood-risk-team/deployment-1'
      )

      expect(statusCode).toBe(statusCodes.notFound)
      expect(load(response.result)('h1').text()).toBe('Page not found')
    })
  })

  describe('the old forms', () => {
    test.each(['select', 'model', 'details', 'check'])(
      'no longer answers a POST to /connect/team/%s',
      async (step) => {
        const calls = fetchMock.mock.calls.length

        const response = await post(
          server,
          cookies,
          `/connect/team/${step}`,
          { team: 'flood-risk-team', modelSlugs: ['gpt-4o'], purpose: 'x' }
        )

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(response.headers.location).toBeUndefined()
        expect(fetchMock.mock.calls).toHaveLength(calls)
      }
    )

    test('no longer answers a POST to the start or to a request', async () => {
      const start = await post(server, cookies, '/connect/team/start', {})
      const request = await post(
        server,
        cookies,
        '/connect/team/request/flood-risk-team/deployment-1',
        {}
      )

      expect(start.statusCode).toBe(statusCodes.notFound)
      expect(request.statusCode).toBe(statusCodes.notFound)
    })
  })
})
