import createFetchMock from 'vitest-fetch-mock'

import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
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

const sampleModel = {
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

function request (server, cookies, options) {
  return server.inject({
    ...options,
    headers: { cookie: cookieHeader(cookies) }
  })
}

async function reachCheckStep (server, signedIn) {
  let cookies = signedIn

  cookies = mergeCookies(
    cookies,
    await request(server, cookies, {
      method: 'GET',
      url: '/connect/shared/start'
    })
  )

  fetchMock.mockResponseOnce(JSON.stringify({ items: [sampleModel] }))
  cookies = mergeCookies(
    cookies,
    await request(server, cookies, {
      method: 'GET',
      url: '/connect/shared/model'
    })
  )
  cookies = mergeCookies(
    cookies,
    await request(server, cookies, {
      method: 'POST',
      url: '/connect/shared/model',
      payload: { crumb: cookies.crumb, modelSlug: 'gpt-4o' }
    })
  )
  cookies = mergeCookies(
    cookies,
    await request(server, cookies, {
      method: 'POST',
      url: '/connect/shared/details',
      payload: {
        crumb: cookies.crumb,
        purpose: 'Evaluating for a pilot',
        agreeToTerms: 'true'
      }
    })
  )

  fetchMock.mockResponseOnce(JSON.stringify(sampleModel))
  cookies = mergeCookies(
    cookies,
    await request(server, cookies, {
      method: 'GET',
      url: '/connect/shared/check'
    })
  )

  return cookies
}

describe('the shared connect journey, off its path', () => {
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

  describe('with no journey started', () => {
    test.each([
      ['GET', '/connect/shared/details'],
      ['GET', '/connect/shared/check']
    ])('sends %s %s back to the catalogue', async (method, url) => {
      const response = await request(server, cookies, { method, url })

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers.location).toBe('/models')
    })

    test.each([
      [
        '/connect/shared/model',
        {}
      ],
      [
        '/connect/shared/details',
        { purpose: 'Evaluating for a pilot', agreeToTerms: 'true' }
      ],
      ['/connect/shared/check', {}]
    ])('sends a valid POST %s back to the catalogue', async (url, payload) => {
      fetchMock.mockResponse(JSON.stringify({ items: [sampleModel] }))

      const response = await request(server, cookies, {
        method: 'POST',
        url,
        payload: {
          crumb: cookies.crumb,
          ...payload,
          ...(url.endsWith('/model') ? { modelSlug: 'gpt-4o' } : {})
        }
      })

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers.location).toBe('/models')
    })

    test('asks what the model is for on a bad POST', async () => {
      const response = await request(server, cookies, {
        method: 'POST',
        url: '/connect/shared/details',
        payload: { crumb: cookies.crumb }
      })

      expect(response.statusCode).toBe(statusCodes.badRequest)
      expect(response.result).toContain('What will you use this model for?')
    })
  })

  describe('the check page', () => {
    test.each([
      [
        'model-not-granted',
        statusCodes.forbidden,
        'You do not have access to this model.'
      ],
      [
        'research-deployments-unavailable',
        statusCodes.badGateway,
        'We could not issue a credential right now.'
      ]
    ])('says in words that %s', async (code, status, message) => {
      cookies = await reachCheckStep(server, cookies)

      fetchMock.mockResponseOnce(JSON.stringify({ code, message: 'x' }), {
        status
      })
      fetchMock.mockResponseOnce(JSON.stringify(sampleModel))

      const response = await request(server, cookies, {
        method: 'POST',
        url: '/connect/shared/check',
        payload: { crumb: cookies.crumb }
      })

      expect(response.statusCode).toBe(status)
      expect(response.result).toContain(message)
    })

    test('shows the service problem page for a non-API fault', async () => {
      cookies = await reachCheckStep(server, cookies)

      fetchMock.mockRejectOnce(new Error('the network went away'))

      const response = await request(server, cookies, {
        method: 'POST',
        url: '/connect/shared/check',
        payload: { crumb: cookies.crumb }
      })

      expect(response.statusCode).toBe(statusCodes.internalServerError)
      expect(response.result).toContain(
        'Sorry, there is a problem with the service'
      )
    })
  })
})
