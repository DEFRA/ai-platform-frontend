import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi, reply } from '../../../../fixtures/api-mock.js'
import {
  environmentsRead,
  summary
} from '../../../../fixtures/environments-helpers.js'
import {
  signInViaOidc,
  mergeCookies,
  cookieHeader
} from '../../../../fixtures/oidc-session-helpers.js'
import {
  nanoModel,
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
const ENVIRONMENTS_PATH = `${TEAM_PATH}/environments`
const TEAM_URL = `/teams/${sampleTeam.slug}`
const NOT_FOUND = reply(404, { code: 'not-found', message: 'Not Found' })

const catalogue = [sampleModel, nanoModel]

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

describe('the teams page', () => {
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

  function get (url, headers = {}) {
    return server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(cookies), ...headers }
    })
  }

  function post (url, payload = {}) {
    return server.inject({
      method: 'POST',
      url,
      headers: { cookie: cookieHeader(cookies) },
      payload: { crumb: cookies.crumb, ...payload }
    })
  }

  describe('the teams list', () => {
    test('GET /teams redirects to /sign-in when signed out', async () => {
      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url: '/teams'
      })

      expect(statusCode).toBe(302)
      expect(headers.location).toBe('/sign-in?returnTo=%2Fteams')
    })

    test(
      'for a person with only their own keys: says they have no team ' +
        'and offers to create one',
      async () => {
        mockApi(fetchMock, { 'GET /v1/teams': { items: [] } })

        const { statusCode, result } = await get('/teams')

        expect(statusCode).toBe(statusCodes.ok)
        const $ = load(result)

        expect($('h1').text().trim()).toBe('Your teams')
        expect($('title').text().trim()).toBe(
          'Your teams | AI Platform Portal'
        )
        expect(result).not.toContain('one client secret for each environment')
        expect($('[data-testid="teams-empty"]').text().trim()).toBe(
          'You’re not in a team yet. Ask a team admin to add you, or ' +
            'create a team.'
        )
        // A grey button: the one way on from here.
        const create = $('a[data-testid="teams-create"]')

        expect(create.text().trim()).toBe('Create a team')
        expect(create.attr('href')).toBe('/teams/new')
        expect(create.hasClass('govuk-button--secondary')).toBe(true)
        expect(create.hasClass('govuk-button--warning')).toBe(false)
        expect(result).not.toContain('data-testid="teams-table"')
        expect(
          fetchMock.mock.calls.filter(([url]) => url.includes('/deployments'))
        ).toHaveLength(0)
      }
    )

    test(
      'for an admin and a member: a row for each team with the role, ' +
        'member count and models',
      async () => {
        const coastal = {
          _id: 'team-2',
          slug: 'coastal-team',
          name: 'Coastal Team',
          role: 'user'
        }

        mockApi(fetchMock, {
          'GET /v1/teams': { items: [sampleTeam, coastal] },
          'GET /v1/models': { items: catalogue },
          [`GET ${TEAM_PATH}`]: {
            ...teamWithMembers('admin'),
            members: [
              ...teamWithMembers('admin').members,
              { _id: 'member-3', userId: 'user-3', status: 'removed' }
            ]
          },
          [`GET ${TEAM_PATH}/deployments`]: {
            items: [
              deployment(),
              deployment({
                _id: 'deployment-2',
                modelSlug: 'gpt-4-1-nano',
                status: 'deploying'
              }),
              deployment({ _id: 'deployment-3', status: 'removed' })
            ]
          },
          'GET /v1/teams/coastal-team': {
            team: coastal,
            members: [{ _id: 'member-1', userId: 'user-1', status: 'active' }]
          },
          'GET /v1/teams/coastal-team/deployments': {
            items: [
              deployment({ _id: 'deployment-4', status: 'deploy-failed' }),
              deployment({ _id: 'deployment-5', status: 'active' })
            ]
          }
        })

        const { result } = await get('/teams')
        const rows = result.split('data-testid="team-row"').slice(1)

        // A to Z: Coastal Team, then Flood Risk Team.
        const [coastalRow, floodRow] = rows

        expect(rows).toHaveLength(2)
        expect(floodRow).toContain(`href="${TEAM_URL}"`)
        expect(floodRow).toContain('Flood Risk Team')
        expect(floodRow).toContain('>Admin<')
        const $ = load(result)

        expect(
          $('[data-testid="teams-table"] th')
            .map((_, cell) => $(cell).text().trim())
            .get()
        ).toEqual(['Team', 'Your role', 'Members', 'Models'])
        // The grey button sits under the table, after the last row.
        expect(result.indexOf('data-testid="teams-create"')).toBeGreaterThan(
          result.lastIndexOf('data-testid="team-row"')
        )
        // The removed member is not counted.
        expect(floodRow).toMatch(/>2<\/td>/)
        expect(floodRow).toContain('GPT-4.1 nano, setting up')
        // A ready model needs no words, and a removed one is not listed.
        expect(floodRow).toMatch(/<li>GPT-4o<\/li>/)
        expect(floodRow.match(/GPT-4o/g)).toHaveLength(1)
        expect(coastalRow).toContain('href="/teams/coastal-team"')
        expect(coastalRow).toContain('>Member<')
        expect(coastalRow).toMatch(/>1<\/td>/)
        // The worse state of a model in more than one place wins, in bold.
        expect(coastalRow).toContain(
          'GPT-4o<strong>, could not be set up</strong>'
        )
      }
    )

    describe('10 teams to a page', () => {
      const many = Array.from({ length: 23 }, (_, index) => ({
        _id: `team-${index + 1}`,
        slug: `team-${index + 1}`,
        name: `Team ${String(index + 1).padStart(2, '0')}`,
        role: 'user'
      }))
      const routes = {
        'GET /v1/teams': { items: many },
        'GET /v1/models': { items: catalogue },
        ...Object.fromEntries(
          many.flatMap(({ slug }) => [
            [`GET /v1/teams/${slug}`, { team: {}, members: [] }],
            [`GET /v1/teams/${slug}/deployments`, { items: [] }]
          ])
        )
      }
      const names = ($) =>
        $('[data-testid="team-row"] a')
          .map((_, link) => $(link).text())
          .get()

      test(
        'shows the first 10, a count and the pagination, and reads ' +
          'only the teams shown',
        async () => {
          mockApi(fetchMock, routes)

          const $ = load((await get('/teams')).result)

          expect(names($)).toHaveLength(10)
          expect(names($)[0]).toBe('Team 01')
          expect($('[data-testid="table-pagination-summary"]').text()).toBe(
            'Showing 1 to 10 of 23 teams'
          )
          expect($('.govuk-pagination__next a').attr('href')).toBe(
            '/teams?page=2'
          )
          expect(
            fetchMock.mock.calls.filter(([url]) => url.includes('/deployments'))
          ).toHaveLength(10)
        }
      )

      test(
        'shows the page asked for and a shorter last page, and the ' +
          'first for a page that is not a number',
        async () => {
          mockApi(fetchMock, routes)

          const last = load((await get('/teams?page=3')).result)
          const bad = load((await get('/teams?page=abc')).result)

          expect(names(last)).toEqual(['Team 21', 'Team 22', 'Team 23'])
          expect(last('.govuk-pagination__next')).toHaveLength(0)
          expect(last('.govuk-pagination__prev a').attr('href')).toBe(
            '/teams?page=2'
          )
          expect(names(bad)[0]).toBe('Team 01')
        }
      )

      test('has no pagination for 10 teams or fewer', async () => {
        mockApi(fetchMock, {
          ...routes,
          'GET /v1/teams': { items: many.slice(0, 10) }
        })

        const $ = load((await get('/teams')).result)

        expect(names($)).toHaveLength(10)
        expect($('.govuk-pagination')).toHaveLength(0)
      })

      test(
        'sorts A to Z by team name before paging, ignoring case (F71): ' +
          'the backend’s order does not decide which team is on which page',
        async () => {
          // 12 teams in no order, one with a lower-case name ("team i").
          const letters = 'LKJIHGFEDCBA'.split('')
          const scrambled = letters.map((letter, index) => ({
            _id: `t-${letter}`,
            slug: `team-${letter.toLowerCase()}`,
            name:
              index === 3 ? `team ${letter.toLowerCase()}` : `Team ${letter}`,
            role: 'user'
          }))

          mockApi(fetchMock, {
            'GET /v1/teams': { items: scrambled },
            'GET /v1/models': { items: catalogue },
            ...Object.fromEntries(
              scrambled.flatMap(({ slug }) => [
                [`GET /v1/teams/${slug}`, { team: {}, members: [] }],
                [`GET /v1/teams/${slug}/deployments`, { items: [] }]
              ])
            )
          })

          const first = load((await get('/teams')).result)
          const second = load((await get('/teams?page=2')).result)

          expect(names(first)).toEqual([
            'Team A',
            'Team B',
            'Team C',
            'Team D',
            'Team E',
            'Team F',
            'Team G',
            'Team H',
            'team i',
            'Team J'
          ])
          expect(names(second)).toEqual(['Team K', 'Team L'])
        }
      )
    })

    test(
      'says so in a cell that could not be read, rather than failing ' +
        'the page',
      async () => {
        mockApi(fetchMock, {
          'GET /v1/teams': { items: [sampleTeam] },
          'GET /v1/models': reply(502, { code: 'upstream-unavailable' }),
          [`GET ${TEAM_PATH}`]: reply(502, { code: 'upstream-unavailable' }),
          [`GET ${TEAM_PATH}/deployments`]: { items: [deployment()] }
        })

        const { statusCode, result } = await get('/teams')

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain('Flood Risk Team')
        expect(result).toContain('Not available')
        // Without the catalogue a model is named by its slug.
        expect(result).toContain('gpt-4o')
      }
    )

    test('says there are no models yet for a team without any', async () => {
      mockApi(fetchMock, {
        'GET /v1/teams': { items: [sampleTeam] },
        'GET /v1/models': { items: catalogue },
        [`GET ${TEAM_PATH}`]: teamWithMembers('admin'),
        [`GET ${TEAM_PATH}/deployments`]: { items: [] }
      })

      const { result } = await get('/teams')

      expect(result).toContain('None yet')
    })

    test(
      'does not skip the list for a person in one team (D26): it lists ' +
        'the team and still offers to create another',
      async () => {
        mockApi(fetchMock, {
          'GET /v1/teams': { items: [sampleTeam] },
          'GET /v1/models': { items: catalogue },
          [`GET ${TEAM_PATH}`]: teamWithMembers('admin'),
          [`GET ${TEAM_PATH}/deployments`]: { items: [] }
        })

        const { statusCode, headers, result } = await get('/teams')
        const $ = load(result)

        expect(statusCode).toBe(statusCodes.ok)
        expect(headers.location).toBeUndefined()
        expect($('[data-testid="team-row"]')).toHaveLength(1)
        expect($('a[data-testid="teams-create"]').attr('href')).toBe(
          '/teams/new'
        )
      }
    )

    test(
      'keeps the table in a named, focusable scrolling region, so it ' +
        'reflows at 320px with no sideways scroll of the page (T1c.7)',
      async () => {
        mockApi(fetchMock, {
          'GET /v1/teams': { items: [sampleTeam] },
          'GET /v1/models': { items: catalogue },
          [`GET ${TEAM_PATH}`]: teamWithMembers('admin'),
          [`GET ${TEAM_PATH}/deployments`]: { items: [] }
        })

        const $ = load((await get('/teams')).result)
        const region = $('.app-table-scroll[role="region"]')

        expect(region.attr('aria-label')).toBe('Your teams')
        expect(region.attr('tabindex')).toBe('0')
        expect(region.find('[data-testid="teams-table"]')).toHaveLength(1)
      }
    )
  })

  describe('creating a team', () => {
    test(
      'GET /teams/new asks for the name, service code and what the ' +
        'team does, with a back link to Teams',
      async () => {
        const { statusCode, result } = await get('/teams/new')
        const $ = load(result)

        expect(statusCode).toBe(statusCodes.ok)
        expect($('h1').text().trim()).toBe('Create a team')
        expect($('.govuk-back-link').attr('href')).toBe('/teams')
        expect($('label[for="name"]').text().trim()).toBe('Team name')
        expect($('#name-hint').text().trim()).toBe(
          'This also makes your team ID, which cannot be changed later.'
        )
        expect($('#serviceCode').hasClass('govuk-input--width-3')).toBe(true)
        expect($('#serviceCode-hint').text().trim()).toBe(
          'For example FRM. Your team’s AI use is charged to this code.'
        )
        expect($('label[for="description"]').text().trim()).toBe(
          'What the team does (optional)'
        )
        expect($('.govuk-character-count').attr('data-maxlength')).toBe('500')
        expect($('main form button').text().trim()).toBe('Continue')
      }
    )

    test(
      'GET /teams/new is the form even for a team called New, whose ID ' +
        'would be new',
      async () => {
        const { statusCode, result } = await get('/teams/new')

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain('Create a team')
        expect(
          fetchMock.mock.calls.filter(([url]) => url.includes('/v1/teams/new'))
        ).toHaveLength(0)
      }
    )

    test(
      'GET /teams/new from a journey ' + 'goes back to that journey',
      async () => {
        const { result } = await get(
          '/teams/new?returnTo=%2Fconnect%2Fteam%2Fselect'
        )

        expect(load(result)('.govuk-back-link').attr('href')).toBe(
          '/connect/team/select'
        )
      }
    )

    test(
      'POST /teams/new with an invalid name re-renders the form with ' +
        'errors',
      async () => {
        const { statusCode, result } = await post('/teams/new', {
          name: 'ab',
          serviceCode: 'ABC'
        })

        expect(statusCode).toBe(statusCodes.badRequest)
        expect(result).toEqual(expect.stringContaining('There is a problem'))
        expect(load(result)('.govuk-back-link').attr('href')).toBe('/teams')
      }
    )

    test(
      'POST /teams/new asks for a service code of three letters or ' +
        'numbers',
      async () => {
        const { statusCode, result } = await post('/teams/new', {
          name: 'No Code Team',
          serviceCode: ''
        })

        expect(statusCode).toBe(statusCodes.badRequest)
        expect(result).toContain('Enter your service code')
      }
    )

    test(
      'POST /teams/new refuses a service code that is not three ' +
        'letters or numbers',
      async () => {
        const { statusCode, result } = await post('/teams/new', {
          name: 'Bad Code Team',
          serviceCode: 'TOO-LONG'
        })

        expect(statusCode).toBe(statusCodes.badRequest)
        expect(result).toContain(
          'Enter your service code in the right format, for example FRM'
        )
      }
    )

    test(
      'POST /teams/new refuses a ' + 'description over 500 characters',
      async () => {
        const { statusCode, result } = await post('/teams/new', {
          name: 'Wordy Team',
          serviceCode: 'ABC',
          description: 'x'.repeat(501)
        })

        expect(statusCode).toBe(statusCodes.badRequest)
        expect(result).toContain(
          'What the team does must be 500 characters or fewer'
        )
      }
    )

    test(
      'GET /teams/new/check with nothing ' + 'entered goes back to the form',
      async () => {
        const { statusCode, headers } = await get('/teams/new/check')

        expect(statusCode).toBe(statusCodes.seeOther)
        expect(headers.location).toBe('/teams/new')
      }
    )

    test(
      'POST /teams/new -> GET check -> POST check creates the team and ' +
        'opens its Members tab',
      async () => {
        const postNew = await post('/teams/new', {
          name: 'Flood Risk Team',
          serviceCode: 'aip',
          description: 'Checks flood models'
        })

        cookies = mergeCookies(cookies, postNew)
        expect(postNew.statusCode).toBe(statusCodes.seeOther)
        expect(postNew.headers.location).toBe('/teams/new/check')

        const getCheck = await get('/teams/new/check')
        const $ = load(getCheck.result)

        cookies = mergeCookies(cookies, getCheck)
        expect($('h1').text().trim()).toBe('Check your answers')

        const rows = $('.govuk-summary-list__row')
          .map((_, row) => ({
            key: $(row).find('dt').text().trim(),
            value: $(row).find('dd.govuk-summary-list__value').text().trim(),
            change: $(row).find('a').attr('href') ?? null
          }))
          .get()

        expect(rows).toEqual([
          {
            key: 'Team name',
            value: 'Flood Risk Team',
            change: '/teams/new#name'
          },
          {
            key: 'Team ID',
            value: expect.stringMatching(
              /^flood-risk-team\s+Cannot be changed later$/
            ),
            change: null
          },
          {
            key: 'Service code',
            value: 'aip',
            change: '/teams/new#serviceCode'
          },
          {
            key: 'What the team does',
            value: 'Checks flood models',
            change: '/teams/new#description'
          }
        ])
        expect(getCheck.result).toContain(
          'You will be the team’s first admin. You can add other ' +
            'people, and other admins, once it is created.'
        )
        expect($('main form button').text().trim()).toBe('Create a team')

        fetchMock.mockResponseOnce(JSON.stringify({ team: sampleTeam }))

        const postCheck = await post('/teams/new/check')

        expect(postCheck.statusCode).toBe(statusCodes.seeOther)
        expect(postCheck.headers.location).toBe(`${TEAM_URL}/members`)

        const [, options] = fetchMock.mock.calls.at(-1)

        expect(JSON.parse(options.body)).toEqual({
          name: 'Flood Risk Team',
          serviceCode: 'aip',
          description: 'Checks flood models'
        })
      }
    )

    test('says a description was not given', async () => {
      cookies = mergeCookies(
        cookies,
        await post('/teams/new', { name: 'Quiet Team', serviceCode: 'ABC' })
      )

      const { result } = await get('/teams/new/check')

      expect(result).toContain('Not given')
    })

    test(
      'opens the Members tab of the ID the backend gave, which is ' +
        'numbered when the first choice was taken',
      async () => {
        cookies = mergeCookies(
          cookies,
          await post('/teams/new', {
            name: 'Flood Risk Team',
            serviceCode: 'ABC'
          })
        )

        fetchMock.mockResponseOnce(
          JSON.stringify({ team: { ...sampleTeam, slug: 'flood-risk-team-2' } })
        )

        const postCheck = await post('/teams/new/check')

        expect(postCheck.headers.location).toBe(
          '/teams/flood-risk-team-2/members'
        )
      }
    )

    test(
      'POST /teams/new/check shows an ' + 'error for a duplicate team name',
      async () => {
        cookies = mergeCookies(
          cookies,
          await post('/teams/new', {
            name: 'Duplicate Team',
            serviceCode: 'ABC'
          })
        )

        fetchMock.mockResponseOnce(
          JSON.stringify({
            statusCode: 409,
            error: 'Conflict',
            message: 'A team with this name already exists',
            code: 'team-exists'
          }),
          { status: 409 }
        )

        const postCheck = await post('/teams/new/check')

        expect(postCheck.statusCode).toBe(statusCodes.conflict)
        expect(postCheck.result).toContain(
          'A team with this name already exists'
        )
        expect(postCheck.result).toContain('Check your answers')
        expect(
          load(postCheck.result)('.govuk-error-summary__list a').attr('href')
        ).toBe('/teams/new#name')
      }
    )
  })

  describe('the Overview tab', () => {
    function backend ({
      role = 'admin',
      environments = environmentsRead(),
      ...routes
    } = {}) {
      mockApi(fetchMock, {
        [`GET ${TEAM_PATH}`]: teamWithMembers(role),
        [`GET ${ENVIRONMENTS_PATH}`]: environments,
        'GET /v1/models': { items: catalogue },
        ...routes
      })
    }

    const configured = config.get('teamEnvironments')

    afterEach(() => {
      config.set('teamEnvironments', configured)
    })

    test('redirects to /sign-in when signed out', async () => {
      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url: TEAM_URL
      })

      expect(statusCode).toBe(302)
      expect(headers.location).toBe(
        `/sign-in?returnTo=${encodeURIComponent(TEAM_URL)}`
      )
    })

    test(
      'names the page Overview, with its menu and Overview current',
      async () => {
        backend()

        const { statusCode, result } = await get(TEAM_URL)
        const $ = load(result)

        expect(statusCode).toBe(statusCodes.ok)
        // The team name is in the team bar, not the h1 (AC1c.3, F50).
        expect($('h1').text()).toBe('Overview')
        expect($('[data-testid="app-heading-caption"]')).toHaveLength(0)
        expect($('main').text()).not.toContain('Flood Risk Team')
        expect(result).toContain('aria-current="page">Overview</a>')
        expect(result).not.toContain('>Models</a>')
        expect(result).toContain(
          `href="${TEAM_URL}/environments">Environments</a>`
        )
        expect(result).toContain(`href="${TEAM_URL}/usage">Usage</a>`)
        expect(result).toContain(`href="${TEAM_URL}/members">Members</a>`)
        expect(result).toContain(`href="${TEAM_URL}/details">Details</a>`)
        expect($('nav[aria-label="Team"] a')).toHaveLength(5)
        expect($('main [data-testid="sub-navigation"]')).toHaveLength(0)
        expect(
          $('[data-testid="team-bar-name"]').text()
        ).toBe('Flood Risk Team')
        expect($('title').text()).toContain(
          'Overview, Flood Risk Team | AI Platform Portal'
        )
        // The tab replaces the stacked summary, resource rows and forms.
        expect(result).not.toContain('Change the service code')
        expect(result).not.toContain('What was set up for')
      }
    )

    test(
      'has one green "Add a model" to the add-model journey of the first ' +
        'environment, and no other button',
      async () => {
        backend()

        const $ = load((await get(TEAM_URL)).result)
        const add = $('main a.govuk-button')

        expect(add).toHaveLength(1)
        expect(add.text().trim()).toBe('Add a model')
        expect(add.attr('href')).toBe(
          `${TEAM_URL}/environments/development/add-model`
        )
        expect(add.hasClass('govuk-button--secondary')).toBe(false)
        expect($('[data-testid="view-environments"]')).toHaveLength(0)
      }
    )

    test(
      'has the Environments table: each available environment linked, ' +
        'with its models and the ways to connect, and says which are not ' +
        'available yet, in grey',
      async () => {
        backend()

        const { result } = await get(TEAM_URL)
        const $ = load(result)

        expect($('h2').first().text()).toBe('Environments')
        expect(
          $('[data-testid="overview-environment"]')
            .map((_, row) => $(row).text().replace(/\s+/g, ' ').trim())
            .get()
        ).toEqual(['Development GPT-4.1 nano GPT-4o 1 client secret'])
        expect($('[data-testid="overview-environment"] a').attr('href')).toBe(
          `${TEAM_URL}/environments/development`
        )
        expect(
          $('[data-testid="environments-not-available"]').text().trim()
        ).toBe('Test, pre-production and production are not available yet.')
        expect(result).not.toContain('Not available yet')
      }
    )

    test(
      'has no cards, and no section called "Models your team uses"',
      async () => {
        backend()

        const $ = load((await get(TEAM_URL)).result)

        expect($('.govuk-summary-card')).toHaveLength(0)
        expect($('main').text()).not.toContain('Models your team uses')
        expect($('[data-testid="team-models"]')).toHaveLength(0)
      }
    )

    test(
      'lists the models of each environment, with what is happening to ' +
        'each, and leaves out one that was removed',
      async () => {
        backend({
          [`GET ${ENVIRONMENTS_PATH}`]: environmentsRead([
            summary({
              models: {
                count: 1,
                items: [
                  { id: 'd-1', modelSlug: 'gpt-4o', status: 'active' },
                  { id: 'd-2', modelSlug: 'gpt-4-1-nano', status: 'deploying' },
                  { id: 'd-3', modelSlug: 'gpt-5-mini', status: 'removed' }
                ]
              }
            })
          ])
        })

        const { result } = await get(TEAM_URL)
        const $ = load(result)

        expect(
          $('[data-testid="overview-environment"] li')
            .map((_, item) => $(item).text().replace(/\s+/g, ' ').trim())
            .get()
        ).toEqual(['GPT-4.1 nano, setting up', 'GPT-4o'])
      }
    )

    test(
      'says the team has no models yet, with the green button, None yet ' +
        'in the cells, and no attention or recent changes',
      async () => {
        backend({
          [`GET ${ENVIRONMENTS_PATH}`]: environmentsRead([
            summary({
              models: { count: 0, items: [] },
              clientSecrets: undefined
            })
          ]),
          [`GET ${TEAM_PATH}/operations`]: {
            items: [
              {
                id: 'op-1',
                environment: 'infradev',
                open: false,
                createdAt: '2026-12-10T10:00:00.000Z',
                changes: [
                  { kind: 'model', change: 'remove', modelSlug: 'gpt-4o' }
                ],
                steps: []
              }
            ]
          }
        })

        const { result } = await get(TEAM_URL)
        const $ = load(result)

        expect($('[data-testid="team-models-none"]').text()).toBe(
          'Your team has no models yet.'
        )
        expect($('a[data-testid="deploy-a-model"]')).toHaveLength(1)
        expect(
          $('[data-testid="overview-environment"] td')
            .map((_, cell) => $(cell).text().replace(/\s+/g, ' ').trim())
            .get()
        ).toEqual(['Development', 'None yet', 'None yet'])
        expect($('h2').text()).not.toContain('Needs your attention')
        expect($('h2').text()).not.toContain('Recent changes')
      }
    )

    describe('Needs your attention', () => {
      const failed = {
        _id: 'deployment-9',
        modelSlug: 'gpt-4o',
        environment: 'infradev',
        status: 'deploy-failed',
        createdAt: '2026-12-10T10:00:00.000Z'
      }

      test(
        'names a model that could not be set up, with its environment, ' +
          'linked to what happened',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/deployments`]: { items: [failed, deployment()] }
          })

          const $ = load((await get(TEAM_URL)).result)
          const item = $('#overview-attention .app-dated-list__item')

          expect($('h2').first().text()).toBe('Needs your attention')
          expect(item).toHaveLength(1)
          expect(item.find('a').text()).toBe('GPT-4o could not be set up')
          expect(item.find('a').attr('href')).toBe(
            `${TEAM_URL}/environments/development/add-model/progress/` +
              'deployment-9'
          )
          expect(
            item.find('.app-dated-list__context').text()
          ).toBe('Development')
          expect(item.find('.app-dated-list__date').text()).not.toBe('')
        }
      )

      test(
        'is left out, heading and all, when nothing needs attention or the ' +
          'deployments could not be read',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/deployments`]: { items: [deployment()] }
          })

          const none = load((await get(TEAM_URL)).result)

          expect(none('h2').text()).not.toContain('Needs your attention')

          backend({
            [`GET ${TEAM_PATH}/deployments`]: reply(502, {
              code: 'upstream-unavailable'
            })
          })

          const unread = await get(TEAM_URL)

          expect(unread.statusCode).toBe(statusCodes.ok)
          expect(load(unread.result)('h2').text()).not.toContain(
            'Needs your attention'
          )
        }
      )
    })

    describe('Recent changes', () => {
      // Fixed, distinct times, taken once: each is later than the next, so the
      // newest-first order is the order of the list, whatever the load.
      const BASE = Date.now()
      const at = (secondsAgo) =>
        new Date(BASE - secondsAgo * 1000).toISOString()
      const operation = (overrides = {}) => ({
        id: 'op-1',
        environment: 'infradev',
        open: false,
        createdAt: at(10),
        requestedBy: { name: 'Team Admin' },
        changes: [{ kind: 'model', change: 'add', modelSlug: 'gpt-4o' }],
        steps: [{ status: 'done' }],
        ...overrides
      })

      test(
        'is a dated list: the date, a link naming the change, then the ' +
          'environment and who asked',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/operations`]: { items: [operation()] }
          })

          const $ = load((await get(TEAM_URL)).result)
          const item = $('#recent-changes .app-dated-list__item')

          expect($('main h2').last().text()).toBe('Recent changes')
          expect(item).toHaveLength(1)
          expect(item.find('.app-dated-list__date').text()).toBe('Today')
          expect(item.find('a').text()).toBe('GPT-4o added')
          expect(item.find('a').attr('href')).toBe(
            `${TEAM_URL}/environments/development`
          )
          expect(item.find('.app-dated-list__context').text()).toBe(
            'Development, by Team Admin'
          )
          expect(
            $('#recent-changes .govuk-tag, #recent-changes svg')
          ).toHaveLength(0)
        }
      )

      test('names an application connected', async () => {
        backend({
          [`GET ${TEAM_PATH}/operations`]: {
            items: [
              operation({
                changes: [
                  {
                    kind: 'federation',
                    change: 'add',
                    application: { name: 'flood-risk-api', host: 'cdp' }
                  }
                ]
              })
            ]
          }
        })

        const $ = load((await get(TEAM_URL)).result)

        expect($('#recent-changes a').text()).toBe('flood-risk-api connected')
      })

      test(
        'leaves "by" out when the operation gives no name, and masks an ' +
          'address',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/operations`]: {
              items: [
                operation({ requestedBy: null, createdAt: at(10) }),
                operation({
                  id: 'op-2',
                  createdAt: at(20),
                  requestedBy: { name: 'team.admin@example.gov.uk' }
                })
              ]
            }
          })

          const { result } = await get(TEAM_URL)
          const $ = load(result)

          expect(
            $('#recent-changes .app-dated-list__context')
              .map((_, line) => $(line).text())
              .get()
          ).toEqual([
            'Development',
            'Development, by t*********@example.gov.uk'
          ])
          expect(result).not.toContain('team.admin@example.gov.uk')
        }
      )

      test(
        'is left out, heading and all, when there are none or they could ' +
          'not be read',
        async () => {
          backend()

          const none = load((await get(TEAM_URL)).result)

          expect(none('#recent-changes')).toHaveLength(0)
          expect(none('h2').text()).not.toContain('Recent changes')

          backend({
            [`GET ${TEAM_PATH}/operations`]: reply(502, {
              code: 'upstream-unavailable'
            })
          })

          const unread = await get(TEAM_URL)

          expect(unread.statusCode).toBe(statusCodes.ok)
          expect(
            load(unread.result)('h2').text()
          ).not.toContain('Recent changes')
        }
      )
    })

    test('shows a member the same overview', async () => {
      backend({ role: 'user' })

      const { statusCode, result } = await get(TEAM_URL)

      expect(statusCode).toBe(statusCodes.ok)
      expect(
        load(result)('[data-testid="overview-environment"]')
      ).toHaveLength(1)
    })

    test(
      'reads the team and its environments, and nothing else of any ' +
        'other team',
      async () => {
        backend()

        await get(TEAM_URL)

        const paths = fetchMock.mock.calls
          .map(([url]) => new URL(url).pathname)
          .filter((path) => path.startsWith('/v1/') && path !== '/v1/users/me')

        for (const path of paths) {
          // `/v1/teams` is the person's own list, read to count their teams
          // for the team bar (team-count.js): no other team's data.
          expect(
            path === '/v1/models' ||
              path === '/v1/teams' ||
              path === TEAM_PATH ||
              path.startsWith(`${TEAM_PATH}/`)
          ).toBe(true)
        }
      }
    )

    test(
      'ends the session when only the teams read for the team bar is ' +
        'refused (401), and the same cookie then finds none',
      async () => {
        backend({
          'GET /v1/teams': reply(401, { code: 'unauthorized' })
        })

        const refused = await get(TEAM_URL)

        mergeCookies(cookies, refused)
        const next = await get('/manage')

        expect(refused.statusCode).toBe(statusCodes.found)
        expect(refused.headers.location).toBe(
          `/sign-in?returnTo=${encodeURIComponent(TEAM_URL)}`
        )
        expect(next.headers.location).toBe('/sign-in?returnTo=%2Fmanage')
      }
    )

    test(
      'is not found for a person who is not on the team, such as one ' +
        'with only their own keys',
      async () => {
        backend({ [`GET ${TEAM_PATH}`]: NOT_FOUND })

        const { statusCode, result } = await get(TEAM_URL)

        const $ = load(result)

        expect(statusCode).toBe(statusCodes.notFound)
        expect($('h1').text().trim()).toBe('Page not found')
        expect($('main p').first().text()).toBe(
          'If you typed the web address, check it is correct.'
        )
        expect($('main p a').attr('href')).toBe(
          'mailto:AICapabilityAndEnablement@defra.gov.uk'
        )
        expect($('main p a').text()).toBe('contact the AI Platform team')
        expect(result).not.toContain('Team not found')
        expect(result).not.toContain('Flood Risk Team')
        expect(
          fetchMock.mock.calls.filter(([url]) => url.includes('/environments'))
        ).toHaveLength(0)
      }
    )

    test(
      'does not turn a backend fault reading the team into a not found ' +
        'page',
      async () => {
        backend({
          [`GET ${TEAM_PATH}`]: reply(502, { code: 'upstream-unavailable' })
        })

        const { statusCode } = await get(TEAM_URL)

        expect(statusCode).toBe(statusCodes.internalServerError)
      }
    )

    test(
      'says so when the environments cannot be read, and still shows the ' +
        'team and the way to add a model',
      async () => {
        backend({
          [`GET ${ENVIRONMENTS_PATH}`]: reply(502, {
            code: 'upstream-unavailable'
          })
        })

        const { statusCode, result } = await get(TEAM_URL)
        const $ = load(result)

        expect(statusCode).toBe(statusCodes.ok)
        expect($('h1').text()).toBe('Overview')
        expect($('[data-testid="overview-unavailable"]').text()).toContain(
          'We could not read this team’s environments just now'
        )
        expect($('a[data-testid="deploy-a-model"]')).toHaveLength(1)
        expect($('[data-testid="environments-table"]')).toHaveLength(0)
      }
    )

    test(
      'names a model by its slug when ' + 'the catalogue cannot be read',
      async () => {
        backend({
          'GET /v1/models': reply(502, { code: 'upstream-unavailable' })
        })

        const { statusCode, result } = await get(TEAM_URL)

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain('gpt-4o')
      }
    )

    test(
      'has no status fragment of its own now: progress is shown in the ' +
        'section',
      async () => {
        backend()

        const { result, headers } = await get(`${TEAM_URL}?fragment=status`)

        expect(result).toContain('<html')
        expect(headers.etag).toBeUndefined()
        expect(result).not.toContain('data-progress-refresh')
      }
    )

    test(
      'redirects the old Models tab address to the overview in the ' +
        'section',
      async () => {
        const { statusCode, headers } = await get(`${TEAM_URL}/models`)

        expect(statusCode).toBe(statusCodes.movedPermanently)
        expect(headers.location).toBe(`${TEAM_URL}/environments`)
      }
    )

    test(
      'lists every environment, and says nothing is not available, when ' +
        'all four are available',
      async () => {
        config.set('teamEnvironments', ['infradev', 'qa', 'preprod', 'prod'])
        backend({
          [`GET ${ENVIRONMENTS_PATH}`]: environmentsRead(
            ['infradev', 'qa', 'preprod', 'prod'].map((environment) =>
              summary({ environment })
            )
          )
        })

        const { result } = await get(TEAM_URL)
        const $ = load(result)

        expect(result).not.toContain('not available yet')
        expect($('[data-testid="environments-not-available"]')).toHaveLength(0)
        expect($('[data-testid="overview-environment"]')).toHaveLength(4)
      }
    )
  })
})
