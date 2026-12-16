import createFetchMock from 'vitest-fetch-mock'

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

// Every address that moved to /keys, with where it now goes (AC3.1).
const MOVED = [
  ['/manage', '/keys'],
  ['/manage/credentials/cred-1', '/keys/cred-1'],
  ['/manage/credentials/cred-1/view', '/keys/cred-1/view'],
  ['/manage/credentials/cred-1/revealed', '/keys/cred-1/revealed'],
  ['/manage/credentials/cred-1/revoke', '/keys/cred-1/revoke'],
  ['/connect/shared/start', '/keys/new'],
  ['/connect/shared/model', '/keys/new'],
  ['/connect/shared/details', '/keys/new/details'],
  ['/connect/shared/check', '/keys/new/check'],
  ['/connect/shared/credential', '/keys/new/ready']
]

describe('the old addresses of Your keys', () => {
  let server
  let headers
  let crumb

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  beforeEach(async () => {
    fetchMock.resetMocks()
    const cookies = await signInViaOidc(server, fetchMock)

    headers = { cookie: cookieHeader(cookies) }
    crumb = cookies.crumb
  })

  test.each(MOVED)('redirects %s to %s with a 301', async (from, to) => {
    const { statusCode, headers: responseHeaders } = await server.inject({
      method: 'GET',
      url: from,
      headers
    })

    expect(statusCode).toBe(statusCodes.movedPermanently)
    expect(responseHeaders.location).toBe(to)
  })

  test.each(MOVED)('keeps the query string of %s', async (from, to) => {
    const { headers: responseHeaders } = await server.inject({
      method: 'GET',
      url: `${from}?modelSlug=gpt-4o&page=2`,
      headers
    })

    expect(responseHeaders.location).toBe(`${to}?modelSlug=gpt-4o&page=2`)
  })

  test('encodes a key id with a character an address cannot', async () => {
    const { headers: responseHeaders } = await server.inject({
      method: 'GET',
      url: '/manage/credentials/a%2Fb/revoke',
      headers
    })

    expect(responseHeaders.location).toBe('/keys/a%2Fb/revoke')
  })

  test('sends a signed-out person to sign in first, then on', async () => {
    const { statusCode, headers: responseHeaders } = await server.inject({
      method: 'GET',
      url: '/manage'
    })

    expect(statusCode).toBe(statusCodes.found)
    expect(responseHeaders.location).toBe('/sign-in?returnTo=%2Fmanage')
  })

  // All six POSTs the old addresses had (renew, revoke, the reason form, the
  // model, details and check steps), plus two that never had one.
  test.each([
    '/manage',
    '/manage/credentials/cred-1/revoke',
    '/manage/credentials/cred-1/renew',
    '/manage/credentials/cred-1/view',
    '/connect/shared/model',
    '/connect/shared/details',
    '/connect/shared/check',
    '/connect/shared/credential'
  ])('has no POST route at %s now, so it is a 404', async (url) => {
    const { statusCode } = await server.inject({
      method: 'POST',
      url,
      headers,
      payload: { crumb }
    })

    expect(server.match('POST', url)).toBeNull()
    expect(statusCode).toBe(statusCodes.notFound)
  })
})
