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
      `/environments/${TEAM}/qa/set-up/applications`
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
