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

const KEY_ID = '64b7f0a1c2d3e4f5a6b7c8d3'

const sampleModel = {
  slug: 'gpt-4o',
  displayName: 'GPT-4o',
  provider: 'openai',
  description: 'Multimodal OpenAI model.',
  researchAvailable: true,
  deploymentName: 'gpt-4o',
  apiVersion: '2024-05-01-preview',
  endpoint: 'https://mock-gateway.ai-platform.defra.gov.uk/openai/gpt-4o',
  limitsDefault: { requestsPerMinute: 60 }
}

/**
 * Exercises the whole journey of a person's own key through the frontend in
 * one test, with every external dependency mocked exactly where the
 * architecture already isolates it: Entra ID (vi.mock above), and the backend
 * API (fetchMock), which in production is itself backed by the backend's mocked
 * Azure APIM adapter, so nothing in this chain depends on real cloud
 * infrastructure.
 */
describe('the journey of a key: sign in, get one, renew it, revoke it', () => {
  let server
  let cookies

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

  async function go (method, url, payload) {
    const response = await server.inject({
      method,
      url,
      headers: { cookie: cookieHeader(cookies) },
      payload: payload && { crumb: cookies.crumb, ...payload }
    })

    cookies = mergeCookies(cookies, response)

    return response
  }

  test('sign in -> get a key -> see it -> renew -> revoke', async () => {
    cookies = await signInViaOidc(server, fetchMock)

    // Start from Try another model: choose a model.
    fetchMock.mockResponseOnce(JSON.stringify({ items: [sampleModel] }))
    const model = await go('GET', '/keys/new')
    fetchMock.mockResponseOnce(JSON.stringify({ items: [sampleModel] }))
    const chosen = await go('POST', '/keys/new', { modelSlug: 'gpt-4o' })

    expect(model.statusCode).toBe(statusCodes.ok)
    expect(chosen.statusCode).toBe(statusCodes.seeOther)
    expect(chosen.headers.location).toBe('/keys/new/details')

    // Say what it is for.
    const details = await go('POST', '/keys/new/details', {
      purpose: 'Journey test',
      agreeToTerms: 'true'
    })

    expect(details.statusCode).toBe(statusCodes.seeOther)
    expect(details.headers.location).toBe('/keys/new/check')

    // Check your answers and get the key.
    fetchMock.mockResponseOnce(JSON.stringify(sampleModel))
    await go('GET', '/keys/new/check')

    const issuedCredential = {
      _id: KEY_ID,
      modelSlug: 'gpt-4o',
      tier: 'research',
      status: 'active',
      keyHint: 'jr01',
      expiresAt: '2026-09-25T00:00:00.000Z',
      renewalCount: 0,
      renewalsRemaining: 3
    }

    fetchMock.mockResponseOnce(JSON.stringify(sampleModel))
    fetchMock.mockResponseOnce(
      JSON.stringify({ credential: issuedCredential, secret: 'mock_secret' })
    )
    const check = await go('POST', '/keys/new/check', {})

    expect(check.statusCode).toBe(statusCodes.seeOther)
    expect(check.headers.location).toBe('/keys/new/ready')

    const ready = await go('GET', '/keys/new/ready')

    expect(ready.result).toContain('Your key is ready')
    expect(ready.result).toContain('mock_secret')

    // The key is on Your keys.
    fetchMock.mockResponseOnce(JSON.stringify({ items: [issuedCredential] }))
    fetchMock.mockResponseOnce(JSON.stringify({ items: [sampleModel] }))
    const keys = await go('GET', '/keys')

    expect(keys.statusCode).toBe(statusCodes.ok)
    expect(keys.result).toContain('GPT-4o')

    // Renew it: the key is read first, then renewed.
    fetchMock.mockResponseOnce(JSON.stringify(issuedCredential))
    fetchMock.mockResponseOnce(
      JSON.stringify({
        ...issuedCredential,
        renewalCount: 1,
        renewalsRemaining: 2,
        expiresAt: '2026-10-02T00:00:00.000Z'
      })
    )
    const renew = await go('POST', `/keys/${KEY_ID}/renew`, {})

    expect(renew.statusCode).toBe(statusCodes.seeOther)

    fetchMock.mockResponseOnce(
      JSON.stringify({
        items: [{ ...issuedCredential, renewalCount: 1, renewalsRemaining: 2 }]
      })
    )
    fetchMock.mockResponseOnce(JSON.stringify({ items: [sampleModel] }))
    const afterRenew = await go('GET', renew.headers.location)

    expect(afterRenew.result).toContain('Key renewed.')

    // Revoke it: ask, then confirm.
    fetchMock.mockResponseOnce(JSON.stringify(issuedCredential))
    fetchMock.mockResponseOnce(JSON.stringify(sampleModel))
    const confirm = await go('GET', `/keys/${KEY_ID}/revoke`)

    expect(confirm.statusCode).toBe(statusCodes.ok)
    expect(confirm.result).toContain('Revoke your GPT-4o key?')

    fetchMock.mockResponseOnce(JSON.stringify(issuedCredential))
    fetchMock.mockResponseOnce(null, { status: 204 })
    const revoke = await go('POST', `/keys/${KEY_ID}/revoke`, {})

    expect(revoke.statusCode).toBe(statusCodes.seeOther)

    fetchMock.mockResponseOnce(
      JSON.stringify({ items: [{ ...issuedCredential, status: 'revoked' }] })
    )
    fetchMock.mockResponseOnce(JSON.stringify({ items: [sampleModel] }))
    const afterRevoke = await go('GET', revoke.headers.location)

    expect(afterRevoke.result).toContain('Key revoked.')
    expect(afterRevoke.result).toContain('You have no keys.')
  })
})
