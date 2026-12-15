import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi, reply } from '../../../../fixtures/api-mock.js'
import {
  signInViaOidc,
  cookieHeader
} from '../../../../fixtures/oidc-session-helpers.js'
import { sampleTeam } from '../../../../fixtures/team-connect-helpers.js'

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

const TEAM_URL = `/teams/${sampleTeam.slug}/details`
const OTHER_TEAM = {
  ...sampleTeam,
  _id: 'team-2',
  slug: 'water',
  name: 'Water'
}
const TEAM_PAGE = {
  team: sampleTeam,
  members: [
    {
      _id: 'member-1',
      userId: 'user-1',
      displayName: 'Test User',
      email: 'test.user@defra.gov.uk',
      role: 'admin',
      status: 'active'
    }
  ],
  environments: []
}

describe('the team bar on a real team page', () => {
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

  async function teamPage (teamsAnswer) {
    mockApi(fetchMock, {
      [`GET /v1/teams/${sampleTeam.slug}`]: TEAM_PAGE,
      'GET /v1/teams': teamsAnswer
    })

    const response = await server.inject({
      method: 'GET',
      url: TEAM_URL,
      headers: { cookie: cookieHeader(cookies) }
    })

    return { response, $: load(response.result) }
  }

  test('leaves out "Change team" for a person in one team', async () => {
    const { response, $ } = await teamPage({ items: [sampleTeam] })

    expect(response.statusCode).toBe(statusCodes.ok)
    expect($('[data-testid="team-bar-name"]').text()).toBe(sampleTeam.name)
    expect($('[data-testid="team-bar-change"]')).toHaveLength(0)
  })

  test('shows "Change team" for a person in several teams', async () => {
    const { response, $ } = await teamPage({ items: [sampleTeam, OTHER_TEAM] })

    expect(response.statusCode).toBe(statusCodes.ok)
    expect($('[data-testid="team-bar-change"]').attr('href')).toBe('/teams')
  })

  test('keeps "Change team" when the teams cannot be counted', async () => {
    const { response, $ } = await teamPage(
      reply(502, { code: 'upstream-unavailable', message: 'Down' })
    )

    expect(response.statusCode).toBe(statusCodes.ok)
    expect($('[data-testid="team-bar-change"]')).toHaveLength(1)
  })

  test('does not read the teams for a page with no team bar', async () => {
    mockApi(fetchMock, { 'GET /v1/teams': { items: [sampleTeam] } })

    await server.inject({
      method: 'GET',
      url: '/about',
      headers: { cookie: cookieHeader(cookies) }
    })

    expect(
      fetchMock.mock.calls.filter(([url]) => url.endsWith('/v1/teams'))
    ).toHaveLength(0)
  })
})
