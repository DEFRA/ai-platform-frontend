import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import {
  mergeCookies,
  signInViaOidc
} from '../../../../fixtures/oidc-session-helpers.js'
import {
  sampleTeam,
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

const { mockResponse, mockTeamChoices, get, post } =
  teamConnectHelpers(fetchMock)

const NOT_FOUND = { statusCode: 404, error: 'Not Found', message: 'Not Found' }
const ADD_MODEL = '/teams/flood-risk-team/environments/development/add-model'
const NEW_TEAM = '/teams/new?returnTo=%2Fstart%2Fteam'

const otherTeam = {
  _id: 'team-2',
  slug: 'waste-crime-team',
  name: 'Waste Crime Team',
  role: 'user',
  createdAt: '2020-01-01T09:00:00.000Z'
}

function backLink ($, href) {
  return $(`a.govuk-back-link[href="${href}"]`).length === 1
}

describe('Get started (01b)', () => {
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

  describe('GET /start', () => {
    test('sends a signed-out person to sign in, and back', async () => {
      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url: '/start'
      })

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe('/sign-in?returnTo=%2Fstart')
    })

    test('asks what the person wants to do, with a hint on each', async () => {
      const { statusCode, result } = await get(server, cookies, '/start')
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.ok)
      expect($('title').text()).toContain(
        'What do you want to do? | AI Platform Portal'
      )
      expect($('legend h1').text().trim()).toBe('What do you want to do?')
      expect($('h1')).toHaveLength(1)
      expect($('input[name="what"]').map((_, el) => $(el).val()).get()).toEqual(
        ['team', 'own']
      )
      expect($('label[for="what"]').text().trim()).toBe(
        'Add models to a team'
      )
      expect($('#what-item-hint').text().trim()).toBe(
        'For a service your team is building'
      )
      expect($('#what-2-item-hint').text().trim()).toMatch(
        /^You’ll get a key that lasts \d+ days$/
      )
      expect($('input[name="what"]:checked')).toHaveLength(0)
      expect($('main button.govuk-button').text().trim()).toBe('Continue')
      expect($('main input[name="crumb"]')).toHaveLength(1)
      expect(backLink($, '/')).toBe(true)
    })

    test('sits in the one-half column, with no team bar', async () => {
      const { result } = await get(server, cookies, '/start')
      const $ = load(result)

      expect($('.govuk-grid-column-one-half form')).toHaveLength(1)
      expect($('[data-testid="team-bar-name"]')).toHaveLength(0)
    })

    test('reads no team: the number of teams decides later', async () => {
      await get(server, cookies, '/start')

      const urls = fetchMock.mock.calls.map(([url]) => url)

      expect(urls.some((url) => url.includes('/v1/teams'))).toBe(false)
    })
  })

  describe('POST /start', () => {
    test('says what is wrong when nothing is chosen', async () => {
      const { statusCode, result } = await post(server, cookies, '/start', {})
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.badRequest)
      expect($('title').text()).toContain(
        'Error: What do you want to do? | AI Platform Portal'
      )
      expect($('.govuk-error-summary__title').text().trim()).toBe(
        'There is a problem'
      )
      expect($('.govuk-error-summary a').text()).toBe(
        'Select what you want to do'
      )
      expect($('.govuk-error-summary a').attr('href')).toBe('#what')
      expect($('#what-error').text()).toContain('Select what you want to do')
    })

    test('refuses a choice the page did not offer', async () => {
      const { statusCode, result } = await post(server, cookies, '/start', {
        what: 'admin'
      })

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(result).toContain('Select what you want to do')
    })

    test('"Try a model on your own" goes to a key of their own', async () => {
      const { statusCode, headers } = await post(server, cookies, '/start', {
        what: 'own'
      })

      expect(statusCode).toBe(statusCodes.seeOther)
      expect(headers.location).toBe('/keys/new')
    })

    test('"Add models to a team" goes on to the team', async () => {
      const { statusCode, headers } = await post(server, cookies, '/start', {
        what: 'team'
      })

      expect(statusCode).toBe(statusCodes.seeOther)
      expect(headers.location).toBe('/start/team')
    })
  })

  describe('GET /start/team routes by the number of teams', () => {
    test('a person in no team goes to create one', async () => {
      mockTeamChoices({ teams: [] })

      const { statusCode, headers } = await get(server, cookies, '/start/team')

      expect(statusCode).toBe(statusCodes.seeOther)
      expect(headers.location).toBe(NEW_TEAM)
    })

    test('a person in one team goes straight to Which models', async () => {
      mockTeamChoices({ teams: [sampleTeam] })
      mockResponse({ team: sampleTeam })

      const { statusCode, headers } = await get(server, cookies, '/start/team')

      expect(statusCode).toBe(statusCodes.seeOther)
      expect(headers.location).toBe(ADD_MODEL)
    })

    test('the model a person came from goes with them', async () => {
      mockTeamChoices({ teams: [sampleTeam] })
      mockResponse({ team: sampleTeam })

      const { headers } = await get(
        server,
        cookies,
        '/start/team?model=gpt-4o'
      )

      expect(headers.location).toBe(`${ADD_MODEL}?model=gpt-4o`)
    })

    test('a person in no team keeps the model through a new team', async () => {
      mockTeamChoices({ teams: [] })

      const { headers } = await get(
        server,
        cookies,
        '/start/team?model=gpt-4o'
      )

      expect(headers.location).toBe(
        '/teams/new?returnTo=%2Fstart%2Fteam%3Fmodel%3Dgpt-4o'
      )
    })

    test.each([
      '/start/team?model=../admin',
      '/start/team?model='
    ])('refuses %s', async (url) => {
      const { statusCode } = await get(server, cookies, encodeURI(url))

      expect(statusCode).toBe(statusCodes.badRequest)
    })

    test('does not hide a fault in reading the teams', async () => {
      mockResponse({ message: 'Broken', code: 'error' }, { status: 500 })

      const { statusCode } = await get(server, cookies, '/start/team')

      expect(statusCode).toBe(statusCodes.internalServerError)
    })
  })

  describe('GET /start/team for a person in several teams', () => {
    function severalTeams () {
      mockTeamChoices({
        teams: [sampleTeam, otherTeam],
        deployments: [
          [{ modelSlug: 'gpt-4o', status: 'active', environment: 'infradev' }],
          []
        ]
      })
    }

    test('asks which team: a radio each, "or", "Create a team"', async () => {
      severalTeams()

      const { statusCode, result } = await get(server, cookies, '/start/team')
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.ok)
      expect($('legend h1').text().trim()).toBe('Which team is this for?')
      expect($('title').text()).toContain(
        'Which team is this for? | AI Platform Portal'
      )
      expect($('input[name="team"]').map((_, el) => $(el).val()).get()).toEqual(
        ['flood-risk-team', 'waste-crime-team', '+create']
      )
      expect(result).toContain('You are an admin. Has GPT-4o in Development.')
      expect(result).toContain('You are a member. No models yet.')
      expect($('.govuk-radios__divider').text()).toBe('or')
      expect($('input[name="team"]:checked')).toHaveLength(0)
      expect($('.govuk-grid-column-one-half form')).toHaveLength(1)
      expect(backLink($, '/start')).toBe(true)
    })

    test('goes back to the model page the person came from', async () => {
      severalTeams()

      const { result } = await get(
        server,
        cookies,
        '/start/team?model=gpt-4o'
      )

      expect(backLink(load(result), '/models/gpt-4o')).toBe(true)
    })
  })

  describe('when the team’s first environment is disabled for it', () => {
    const configured = config.get('teamEnvironments')
    const lockedTeam = { ...sampleTeam, disabledEnvironments: ['infradev'] }
    const TEST_ADD_MODEL = '/teams/flood-risk-team/environments/test/add-model'

    beforeEach(() => {
      config.set('teamEnvironments', ['infradev', 'qa'])
    })

    afterEach(() => {
      config.set('teamEnvironments', configured)
    })

    test(
      'a person in one team goes to the team’s own open environment, not ' +
        'the platform’s first',
      async () => {
        mockTeamChoices({ teams: [lockedTeam] })
        mockResponse({ team: lockedTeam })

        const { statusCode, headers } =
          await get(server, cookies, '/start/team')

        expect(statusCode).toBe(statusCodes.seeOther)
        expect(headers.location).toBe(TEST_ADD_MODEL)
      }
    )

    test('a team chosen explicitly goes the same way', async () => {
      mockResponse({ team: lockedTeam, members: [] })

      const { statusCode, headers } = await post(
        server,
        cookies,
        '/start/team',
        { team: 'flood-risk-team' }
      )

      expect(statusCode).toBe(statusCodes.seeOther)
      expect(headers.location).toBe(TEST_ADD_MODEL)
    })

    test(
      'says no environment is available when every one is disabled for ' +
        'the team',
      async () => {
        const fullyLocked = {
          ...sampleTeam,
          disabledEnvironments: ['infradev', 'qa']
        }
        mockResponse({ team: fullyLocked, members: [] })

        const { statusCode, result } = await post(
          server,
          cookies,
          '/start/team',
          { team: 'flood-risk-team' }
        )

        expect(statusCode).toBe(statusCodes.serviceUnavailable)
        expect(load(result)('h1').text().trim()).toBe(
          'No environment is available yet'
        )
      }
    )
  })

  describe('when the instance offers teams no environment', () => {
    const configured = config.get('teamEnvironments')

    beforeEach(() => {
      config.set('teamEnvironments', ['sandbox'])
    })

    afterEach(() => {
      config.set('teamEnvironments', configured)
    })

    test('says so for one team, and offers the models', async () => {
      mockTeamChoices({ teams: [sampleTeam] })
      mockResponse({ team: sampleTeam })

      const { statusCode, result } = await get(server, cookies, '/start/team')
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.serviceUnavailable)
      expect($('h1').text().trim()).toBe('No environment is available yet')
      expect($('main a[href="/models"]').text().trim()).toBe('Browse models')
    })

    test('says so when a team is chosen', async () => {
      mockResponse({ team: sampleTeam, members: [] })

      const { statusCode, result } = await post(
        server,
        cookies,
        '/start/team',
        { team: 'flood-risk-team' }
      )

      expect(statusCode).toBe(statusCodes.serviceUnavailable)
      expect(load(result)('h1').text().trim()).toBe(
        'No environment is available yet'
      )
    })
  })

  describe('an old link with keys of its own', () => {
    test('is not refused: the keys are ignored', async () => {
      mockTeamChoices({ teams: [sampleTeam] })
      mockResponse({ team: sampleTeam })

      const { statusCode, headers } = await get(
        server,
        cookies,
        '/start/team?model=gpt-4o&utm_source=mail&change=check'
      )

      expect(statusCode).toBe(statusCodes.seeOther)
      expect(headers.location).toBe(`${ADD_MODEL}?model=gpt-4o`)
    })

    test('is not refused when a team is chosen either', async () => {
      mockResponse({ team: sampleTeam, members: [] })

      const { statusCode, headers } = await post(
        server,
        cookies,
        '/start/team?utm_source=mail',
        { team: 'flood-risk-team' }
      )

      expect(statusCode).toBe(statusCodes.seeOther)
      expect(headers.location).toBe(ADD_MODEL)
    })
  })
  describe('POST /start/team', () => {
    function severalTeams () {
      mockTeamChoices({ teams: [sampleTeam, otherTeam] })
    }

    test.each([
      ['nothing', {}],
      ['an address that is not a team', { team: 'Not A Team' }]
    ])('says "Select a team" for %s', async (_, payload) => {
      severalTeams()

      const { statusCode, result } = await post(
        server,
        cookies,
        '/start/team',
        payload
      )
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.badRequest)
      expect($('title').text()).toContain(
        'Error: Which team is this for? | AI Platform Portal'
      )
      expect($('.govuk-error-summary a').text()).toBe('Select a team')
      expect($('#team-error').text()).toContain('Select a team')
    })

    test('says "Select a team" for a team the person is not in', async () => {
      mockResponse(NOT_FOUND, { status: 404 })
      severalTeams()

      const { statusCode, result } = await post(
        server,
        cookies,
        '/start/team',
        { team: 'someone-elses-team' }
      )

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(result).toContain('Select a team')
      expect(
        fetchMock.mock.calls.some(([url]) =>
          url.endsWith('/v1/teams/someone-elses-team')
        )
      ).toBe(true)
    })

    test('does not hide a fault in finding the team', async () => {
      mockResponse({ message: 'Broken', code: 'error' }, { status: 500 })

      const { statusCode } = await post(server, cookies, '/start/team', {
        team: 'flood-risk-team'
      })

      expect(statusCode).toBe(statusCodes.internalServerError)
    })

    test('goes to Which models for the team chosen', async () => {
      mockResponse({ team: sampleTeam, members: [] })

      const { statusCode, headers } = await post(
        server,
        cookies,
        '/start/team',
        { team: 'flood-risk-team' }
      )

      expect(statusCode).toBe(statusCodes.seeOther)
      expect(headers.location).toBe(ADD_MODEL)
    })

    test('carries the model the person came from', async () => {
      mockResponse({ team: sampleTeam, members: [] })

      const { headers } = await post(
        server,
        cookies,
        '/start/team?model=gpt-4o',
        { team: 'flood-risk-team' }
      )

      expect(headers.location).toBe(`${ADD_MODEL}?model=gpt-4o`)
    })

    test('a new team comes back listed, with the model carried', async () => {
      const newTeam = {
        _id: 'team-9',
        slug: 'fish-export-checks',
        name: 'Fish export checks',
        role: 'admin',
        createdAt: new Date().toISOString()
      }
      const returnTo = '/start/team?model=gpt-4o'
      const named = await post(server, cookies, '/teams/new', {
        name: 'Fish export checks',
        serviceCode: 'FEC',
        returnTo
      })
      const session = mergeCookies(cookies, named)
      mockResponse({ team: newTeam }, { status: 201 })

      const created = await post(server, session, '/teams/new/check', {})

      expect(created.statusCode).toBe(statusCodes.seeOther)
      expect(created.headers.location).toBe(returnTo)

      mockTeamChoices({ teams: [sampleTeam, newTeam] })

      const { result } = await get(
        server,
        mergeCookies(session, created),
        created.headers.location
      )

      expect(result).toContain('value="fish-export-checks"')
      expect(result).toContain(
        'You are an admin. Created today, no models yet.'
      )
      expect(result).not.toMatch(/name="team"[^>]*checked/)
    })
    test('"Create a team" creates one, then comes back here', async () => {
      const { statusCode, headers } = await post(
        server,
        cookies,
        '/start/team?model=gpt-4o',
        { team: '+create' }
      )

      expect(statusCode).toBe(statusCodes.seeOther)
      expect(headers.location).toBe(
        '/teams/new?returnTo=%2Fstart%2Fteam%3Fmodel%3Dgpt-4o'
      )
    })
  })
})
