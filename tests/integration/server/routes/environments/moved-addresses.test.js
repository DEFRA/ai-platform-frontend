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

const TEAM = 'flood-risk-mapping'

describe('the old addresses of a team’s environments (spec 7.2)', () => {
  const configured = config.get('teamEnvironments')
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
    config.set('teamEnvironments', ['infradev', 'qa'])
    cookies = await signInViaOidc(server, fetchMock)
    fetchMock.resetMocks()
  })

  afterEach(() => {
    config.set('teamEnvironments', configured)
  })

  function get (url, signedIn = true) {
    return server.inject({
      method: 'GET',
      url,
      headers: signedIn ? { cookie: cookieHeader(cookies) } : {}
    })
  }

  describe('moves permanently, with the query kept', () => {
    test.each([
      ['/environments', '/teams'],
      [`/environments/${TEAM}`, `/teams/${TEAM}/environments`],
      [
        `/environments/${TEAM}/infradev`,
        `/teams/${TEAM}/environments/development`
      ],
      [
        `/environments/${TEAM}/dev`,
        `/teams/${TEAM}/environments/development`
      ],
      [`/environments/${TEAM}/qa`, `/teams/${TEAM}/environments/test`],
      [
        `/environments/${TEAM}/preprod`,
        `/teams/${TEAM}/environments/pre-production`
      ],
      [`/environments/${TEAM}/prod`, `/teams/${TEAM}/environments/production`],
      [
        `/environments/${TEAM}/infradev/limits`,
        `/teams/${TEAM}/environments/development/limits`
      ],
      [
        `/environments/${TEAM}/infradev/limits/check`,
        `/teams/${TEAM}/environments/development/limits/check`
      ],
      [
        `/environments/${TEAM}/qa/set-up`,
        `/teams/${TEAM}/environments/test/set-up`
      ],
      [
        `/environments/${TEAM}/qa/set-up/applications`,
        `/teams/${TEAM}/environments/test/set-up/applications`
      ]
    ])('%s goes to %s', async (from, to) => {
      const { statusCode, headers } = await get(from)

      expect(statusCode).toBe(statusCodes.movedPermanently)
      expect(headers.location).toBe(to)
    })

    test.each([
      [`/environments/${TEAM}/infradev?refresh=1&x=a%20b`],
      [`/environments/${TEAM}/infradev/limits?change=check`],
      [`/environments/${TEAM}/qa/set-up/applications?a=1`],
      [`/environments/${TEAM}?team=${TEAM}`],
      ['/environments?team=water']
    ])('keeps the query of %s', async (from) => {
      const { headers } = await get(from)
      const query = from.slice(from.indexOf('?'))

      expect(headers.location.endsWith(query)).toBe(true)
    })

    test('keeps a team slug safe in the new address', async () => {
      const { headers } = await get('/environments/a%2Fb%3Fc')

      expect(headers.location).toBe('/teams/a%2Fb%3Fc/environments')
    })

    test('says nothing about the team: no backend read is made', async () => {
      await get(`/environments/${TEAM}/infradev`)

      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('moves the old connect journey into the environment’s page', () => {
    const CONNECT = `/teams/${TEAM}/environments/development/connect`

    test.each([
      ['federate', CONNECT],
      ['federate/service', `${CONNECT}/service`],
      ['federate/principal-id', `${CONNECT}/principal-id`],
      ['federate/name', `${CONNECT}/name`],
      ['federate/environments', `${CONNECT}/environments`],
      ['federate/check', `${CONNECT}/check`],
      ['federate/progress/3f2c1b7e', `${CONNECT}/progress/3f2c1b7e`]
    ])(
      '/environments/team/%s goes to the first available environment',
      async (from, to) => {
        const { statusCode, headers } = await get(
          `/environments/${TEAM}/${from}`
        )

        expect(statusCode).toBe(statusCodes.movedPermanently)
        expect(headers.location).toBe(to)
      }
    )

    test.each([
      ['federate', 'qa', `/teams/${TEAM}/environments/test/connect`],
      [
        'federate/service',
        'infradev',
        `/teams/${TEAM}/environments/development/connect/service`
      ],
      [
        'federate/check',
        'qa',
        `/teams/${TEAM}/environments/test/connect/check`
      ],
      [
        'federate/progress/3f2c1b7e',
        'qa',
        `/teams/${TEAM}/environments/test/connect/progress/3f2c1b7e`
      ]
    ])(
      'makes ?environment= of %s, %s, the environment of the address, ' +
        'and drops it from the query',
      async (path, code, to) => {
        const { statusCode, headers } = await get(
          `/environments/${TEAM}/${path}?environment=${code}`
        )

        expect(statusCode).toBe(statusCodes.movedPermanently)
        expect(headers.location).toBe(to)
      }
    )

    test('keeps the rest of the query, and not the environment', async () => {
      const { headers } = await get(
        `/environments/${TEAM}/federate/check?environment=qa&change=check&x=1`
      )

      expect(headers.location).toBe(
        `/teams/${TEAM}/environments/test/connect/check?change=check&x=1`
      )
    })

    test('keeps the query when no environment was named', async () => {
      const { headers } = await get(
        `/environments/${TEAM}/federate/name?change=check`
      )

      expect(headers.location).toBe(`${CONNECT}/name?change=check`)
    })

    test('keeps a team slug and an id safe in the new address', async () => {
      const { headers } = await get(
        '/environments/a%2Fb%3Fc/federate/progress/x%2Fy'
      )

      expect(headers.location).toBe(
        '/teams/a%2Fb%3Fc/environments/development/connect/progress/x%2Fy'
      )
    })

    test.each([
      ['prod', 'an environment this instance does not offer'],
      ['sandbox', 'an environment that has no slot'],
      ['nowhere', 'an environment it does not know']
    ])('is Page not found for ?environment=%s, %s', async (code) => {
      const { statusCode, result } = await get(
        `/environments/${TEAM}/federate?environment=${code}`
      )

      expect(statusCode).toBe(statusCodes.notFound)
      expect(load(result)('h1').text().trim()).toBe('Page not found')
    })

    test('says nothing about the team: no backend read is made', async () => {
      await get(`/environments/${TEAM}/federate/service?environment=qa`)
      await get(`/environments/${TEAM}/federate?environment=prod`)

      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('sends a signed out person to sign in first', async () => {
      const { statusCode, headers } = await get(
        `/environments/${TEAM}/federate`,
        false
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toContain('/sign-in')
    })
  })

  describe('moves the old Change and Remove of an application', () => {
    test.each([
      [
        `/environments/${TEAM}/infradev/applications/app-1/change`,
        `/teams/${TEAM}/environments/development/applications/app-1/change`
      ],
      [
        `/environments/${TEAM}/qa/applications/app-1/change`,
        `/teams/${TEAM}/environments/test/applications/app-1/change`
      ],
      [
        `/environments/${TEAM}/qa/applications/a%2Fb/change?x=1`,
        `/teams/${TEAM}/environments/test/applications/a%2Fb/change?x=1`
      ],
      [
        `/environments/${TEAM}/infradev/applications/app-1/remove`,
        `/teams/${TEAM}/environments/development/applications/app-1/remove`
      ],
      [
        `/environments/${TEAM}/qa/applications/a%2Fb/remove?x=1`,
        `/teams/${TEAM}/environments/test/applications/a%2Fb/remove?x=1`
      ]
    ])('%s goes to %s', async (from, to) => {
      const { statusCode, headers } = await get(from)

      expect(statusCode).toBe(statusCodes.movedPermanently)
      expect(headers.location).toBe(to)
    })

    test.each([
      `/environments/${TEAM}/nowhere/applications/app-1/change`,
      `/environments/${TEAM}/sandbox/applications/app-1/change`,
      `/environments/${TEAM}/nowhere/applications/app-1/remove`,
      `/environments/${TEAM}/sandbox/applications/app-1/remove`
    ])('%s is Page not found', async (url) => {
      const { statusCode, result } = await get(url)

      expect(statusCode).toBe(statusCodes.notFound)
      expect(load(result)('h1').text().trim()).toBe('Page not found')
    })

    test('says nothing about the team: no backend read is made', async () => {
      await get(`/environments/${TEAM}/qa/applications/app-1/change`)
      await get(`/environments/${TEAM}/qa/applications/app-1/remove`)

      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('moves the old pages that create a client secret', () => {
    test.each([
      [
        `/environments/${TEAM}/infradev/client-secrets/add`,
        `/teams/${TEAM}/environments/development/client-secrets/new`
      ],
      [
        `/environments/${TEAM}/qa/client-secrets/added`,
        `/teams/${TEAM}/environments/test/client-secrets/new`
      ],
      [
        `/environments/${TEAM}/qa/client-secrets/add?x=1`,
        `/teams/${TEAM}/environments/test/client-secrets/new?x=1`
      ]
    ])('%s goes to %s', async (from, to) => {
      const { statusCode, headers } = await get(from)

      expect(statusCode).toBe(statusCodes.movedPermanently)
      expect(headers.location).toBe(to)
    })

    test.each([
      `/environments/${TEAM}/nowhere/client-secrets/add`,
      `/environments/${TEAM}/sandbox/client-secrets/added`
    ])('%s is Page not found', async (url) => {
      const { statusCode, result } = await get(url)

      expect(statusCode).toBe(statusCodes.notFound)
      expect(load(result)('h1').text().trim()).toBe('Page not found')
    })

    test('says nothing about the team: no backend read is made', async () => {
      await get(`/environments/${TEAM}/qa/client-secrets/add`)

      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe(
    'moves the old per-environment usage page to the one Usage page',
    () => {
      test.each([
        [
          `/environments/${TEAM}/infradev/usage`,
          `/teams/${TEAM}/usage?environment=infradev`
        ],
        [
          `/environments/${TEAM}/qa/usage`,
          `/teams/${TEAM}/usage?environment=qa`
        ],
        [
          `/environments/${TEAM}/qa/usage?days=7`,
          `/teams/${TEAM}/usage?days=7&environment=qa`
        ]
      ])('%s goes to %s', async (from, to) => {
        const { statusCode, headers } = await get(from)

        expect(statusCode).toBe(statusCodes.movedPermanently)
        expect(headers.location).toBe(to)
      })

      test.each([
        `/environments/${TEAM}/nowhere/usage`,
        `/environments/${TEAM}/sandbox/usage`
      ])('%s is Page not found', async (url) => {
        const { statusCode, result } = await get(url)

        expect(statusCode).toBe(statusCodes.notFound)
        expect(load(result)('h1').text().trim()).toBe('Page not found')
      })

      test(
        'says nothing about the team: no backend read is made',
        async () => {
          await get(`/environments/${TEAM}/infradev/usage`)

          expect(fetchMock).not.toHaveBeenCalled()
        }
      )
    }
  )

  describe('says Page not found for an environment it does not know', () => {
    test.each([
      `/environments/${TEAM}/sandbox`,
      `/environments/${TEAM}/nowhere`,
      `/environments/${TEAM}/development`,
      `/environments/${TEAM}/sandbox/limits`,
      `/environments/${TEAM}/nowhere/set-up`
    ])('%s is a 404', async (url) => {
      const { statusCode, result } = await get(url)
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.notFound)
      expect($('h1').text().trim()).toBe('Page not found')
    })
  })

  test.each([
    `/environments/${TEAM}`,
    `/environments/${TEAM}/infradev`,
    `/environments/${TEAM}/infradev/limits`,
    `/environments/${TEAM}/qa/set-up`
  ])('sends a signed out person to sign in first from %s', async (url) => {
    const { statusCode, headers } = await get(url, false)

    expect(statusCode).toBe(statusCodes.found)
    expect(headers.location).toContain('/sign-in')
  })

  describe('has no old POST: the forms post to the new addresses', () => {
    test.each([
      `/environments/${TEAM}/infradev/limits`,
      `/environments/${TEAM}/infradev/limits/check`,
      `/environments/${TEAM}/qa/set-up`,
      `/environments/${TEAM}/qa/set-up/applications`,
      `/environments/${TEAM}/federate`,
      `/environments/${TEAM}/federate/service`,
      `/environments/${TEAM}/federate/principal-id`,
      `/environments/${TEAM}/federate/name`,
      `/environments/${TEAM}/federate/environments`,
      `/environments/${TEAM}/federate/check`,
      `/environments/${TEAM}/infradev/applications/app-1/change`,
      `/environments/${TEAM}/infradev/applications/app-1/remove`,
      `/environments/${TEAM}/infradev/client-secrets/add`,
      `/environments/${TEAM}/infradev/client-secrets/added`
    ])('POST %s is not found', async (url) => {
      const { statusCode } = await server.inject({
        method: 'POST',
        url,
        headers: { cookie: cookieHeader(cookies) },
        payload: {}
      })

      expect(statusCode).toBe(statusCodes.notFound)
    })
  })
})
