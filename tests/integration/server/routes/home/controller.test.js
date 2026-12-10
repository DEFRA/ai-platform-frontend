import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { formatDate } from
  '../../../../../src/config/nunjucks/filters/format-date.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi, reply } from '../../../../fixtures/api-mock.js'
import {
  signInViaOidc,
  cookieHeader
} from '../../../../fixtures/oidc-session-helpers.js'
import {
  nanoModel,
  sampleModel,
  sampleTeam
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
  })),
  refreshTokenGrant: vi.fn(async () => {
    throw new Error('invalid_grant')
  })
}))

const fetchMock = createFetchMock(vi)
fetchMock.enableMocks()

const DAY_MS = 24 * 60 * 60 * 1000
const FAILED_ACCESS_ERROR = reply(500, { code: 'internal', message: 'Oops' })

const adminTeam = sampleTeam
const memberTeam = {
  _id: 'team-2',
  slug: 'plant-health-data',
  name: 'Plant Health Data',
  role: 'user'
}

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

function ownKey (daysLeft, overrides = {}) {
  return {
    _id: 'cred-1',
    tier: 'research',
    status: 'active',
    modelSlug: 'gpt-4o',
    expiresAt: new Date(Date.now() + daysLeft * DAY_MS).toISOString(),
    renewalsRemaining: 3,
    ...overrides
  }
}

describe('the home page', () => {
  let server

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

  async function signedInHome (routes, url = '/') {
    const cookies = await signInViaOidc(server, fetchMock)

    mockApi(fetchMock, {
      'GET /v1/models': { items: [sampleModel, nanoModel] },
      'GET /v1/teams': { items: [] },
      'GET /v1/credentials': { items: [] },
      ...routes
    })

    const { result, statusCode } = await server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(cookies) }
    })

    return { $: load(result), result, statusCode }
  }

  function lines ($, testId) {
    return $(`[data-testid="${testId}"] li`)
      .map((_, element) => $(element).text().replace(/\s+/g, ' ').trim())
      .get()
  }

  function text ($, testId) {
    return $(`[data-testid="${testId}"]`).text().replace(/\s+/g, ' ').trim()
  }

  describe('signed out', () => {
    let $
    let statusCode

    beforeEach(async () => {
      const response = await server.inject({ method: 'GET', url: '/' })

      $ = load(response.result)
      statusCode = response.statusCode
    })

    test('answers with the front door and calls nothing in the backend', () => {
      expect(statusCode).toBe(statusCodes.ok)
      expect($('h1').text().trim()).toBe('Get AI model access')
      expect($('.govuk-body-l').text().trim()).toBe(
        'Use approved AI models in your Defra service. You do not ' +
          'need a cloud account.'
      )
      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('"Start now" signs in, then goes to the models', () => {
      const start = $('a.govuk-button--start')

      expect(start.text().trim()).toBe('Start now')
      expect(start.attr('href')).toBe('/sign-in?returnTo=%2Fmodels')
    })

    test(
      'says who it is for and the two ' + 'ways to get access, team first',
      () => {
        expect($('h2').text()).toContain('Who it is for')
        expect($('main').text()).toContain(
          'Anyone at Defra building a service or trying an idea out. ' +
            'Sign in with your Defra account.'
        )
        expect($('h2').text()).toContain('Two ways to get access')
        expect($('h3')).toHaveLength(2)
        expect($('h3').first().text()).toBe('For your team’s service')
        expect($('main').text()).toContain(
          'Your team gets its own deployment of a model in the UK or ' +
            'EU, set up in Development first. Everyone in the team uses ' +
            'it through one client secret.'
        )
        expect($('h3').last().text()).toBe('To try a model on your own')
        expect($('main').text()).toContain(
          'A personal key that works for 7 days, with 60 requests a ' +
            'minute and 100,000 tokens a day. Do not put ' +
            'OFFICIAL-SENSITIVE data through it.'
        )
      }
    )

    test('offers the models without signing in', () => {
      expect($('h2').text()).toContain('Browse without signing in')
      expect($('a[href="/models"]').text()).toContain(
        'See the models you can use'
      )
    })

    test('leaves out the old how it works steps and alpha inset', () => {
      expect($('main').text()).not.toContain('How it works')
      expect($('main').text()).not.toContain('What you get')
      expect($('main').text()).not.toContain('This service is in alpha')
    })
  })

  describe('signed in as a person with only their own keys', () => {
    test(
      'shows the service navigation in order, with the service name ' +
        'linking home and no "Your access"',
      async () => {
        const { $, result } = await signedInHome()

        expect(
          $('.govuk-service-navigation__link')
            .map((_, link) => $(link).text().trim())
            .get()
            .filter((linkText) => linkText && linkText !== 'Sign out')
        ).toEqual([
          'Home',
          'Model catalogue',
          'Personal access',
          'Teams',
          'Environments',
          'Usage',
          'Help'
        ])
        expect($('a[href="/environments"]').text()).toContain('Environments')
        expect($('a.defra-header__svc').attr('href')).toBe('/')
        expect(result).not.toMatch(/your access/i)
      }
    )

    test(
      'offers the two ways in, team ' + 'first, and no attention section',
      async () => {
        const { $, statusCode } = await signedInHome({
          'GET /v1/credentials': { items: [ownKey(10)] }
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect($('.govuk-body-l').text().trim()).toBe(
          'Use approved AI models in your Defra service.'
        )
        expect($('[data-testid="home-add-to-team"]').text().trim()).toBe(
          'Add models to a team'
        )
        expect($('[data-testid="home-add-to-team"]').attr('href')).toBe(
          '/connect/team/start'
        )
        expect($('[data-testid="home-try-on-your-own"]').text()).toBe(
          'Try a model on your own'
        )
        expect($('[data-testid="home-try-on-your-own"]').attr('href')).toBe(
          '/connect/shared/start'
        )
        expect($('h2').text()).not.toContain('Needs your attention')
      }
    )

    test(
      'says they are in no team and what their key is and when it ' + 'expires',
      async () => {
        const key = ownKey(10)
        const { $ } = await signedInHome({
          'GET /v1/credentials': { items: [key] }
        })

        expect($('h2').text()).toContain('Your teams')
        expect(text($, 'home-teams-empty')).toBe(
          'You are not a member of a team yet.'
        )
        expect(text($, 'home-keys')).toBe(
          'You have 1 key, for GPT-4o. It expires on ' +
            `${formatDate(key.expiresAt)}. Go to Personal access`
        )
        expect($('[data-testid="home-keys"] a').attr('href')).toBe('/manage')
      }
    )

    test(
      'says they have no keys of their own, with no link to Personal ' +
        'access',
      async () => {
        const { $ } = await signedInHome({})

        expect(text($, 'home-keys')).toBe('You have no keys of your own.')
        expect($('[data-testid="home-keys"] a')).toHaveLength(0)
      }
    )

    test('counts several keys and names the first to expire', async () => {
      const soonest = ownKey(5, { _id: 'cred-2', modelSlug: 'gpt-4-1-nano' })
      const { $ } = await signedInHome({
        'GET /v1/credentials': { items: [ownKey(9), soonest] }
      })

      expect(text($, 'home-keys')).toBe(
        'You have 2 keys, for GPT-4.1 nano and GPT-4o. The first ' +
          `expires on ${formatDate(soonest.expiresAt)}. Go to Personal ` +
          'access'
      )
    })

    test(
      'does not count a key that has ' + 'run out, or one that never issued',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/credentials': {
            items: [
              ownKey(-2, { status: 'expired' }),
              ownKey(10, { _id: 'cred-3', status: 'revoked' }),
              ownKey(10, { _id: 'cred-4', status: 'pending' })
            ]
          }
        })

        expect(text($, 'home-keys')).toBe('You have no keys of your own.')
        expect($('h2').text()).not.toContain('Needs your attention')
      }
    )

    test(
      'calls out a key that runs out within 3 days, with a way to ' +
        'renew it',
      async () => {
        const key = ownKey(2)
        const { $ } = await signedInHome({
          'GET /v1/credentials': { items: [key] }
        })

        expect($('h2').text()).toContain('Needs your attention')
        expect(lines($, 'home-attention')).toEqual([
          'Your key for GPT-4o runs out on ' +
            `${formatDate(key.expiresAt)}. Renew it`
        ])
        expect($('[data-testid="home-attention"] a').attr('href')).toBe(
          '/manage/credentials/cred-1'
        )
      }
    )

    test(
      'does not call out a key with more than 3 days left, and no ' +
        'longer shows a banner',
      async () => {
        const { $, result } = await signedInHome({
          'GET /v1/credentials': { items: [ownKey(4)] }
        })

        expect($('h2').text()).not.toContain('Needs your attention')
        expect(result).not.toContain('govuk-notification-banner')
      }
    )

    test(
      'does not show a team’s client ' + 'secret among their own keys',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/credentials': {
            items: [
              {
                _id: 'cred-team-1',
                tier: 'team',
                teamId: 'team-1',
                status: 'active',
                environment: 'infradev',
                expiresAt: null
              }
            ]
          }
        })

        expect(text($, 'home-keys')).toBe('You have no keys of your own.')
      }
    )
  })

  describe('Your teams, 10 to a page', () => {
    const many = Array.from({ length: 23 }, (_, index) => ({
      _id: `team-${index + 1}`,
      slug: `team-${index + 1}`,
      name: `Team ${String(index + 1).padStart(2, '0')}`,
      role: 'user'
    }))
    const routes = {
      'GET /v1/teams': { items: many },
      ...Object.fromEntries(
        many.map(({ slug }) => [
          `GET /v1/teams/${slug}/deployments`,
          { items: [] }
        ])
      )
    }
    const names = ($) =>
      $('[data-testid="home-team"] a')
        .map((_, link) => $(link).text())
        .get()

    test(
      'shows the first 10 teams with a count, and the pagination to ' +
        'the others',
      async () => {
        const { $ } = await signedInHome(routes)

        expect(names($)).toHaveLength(10)
        expect(names($)[0]).toBe('Team 01')
        expect(names($)[9]).toBe('Team 10')
        expect(text($, 'table-pagination-summary')).toBe(
          'Showing 1 to 10 of 23 teams'
        )
        expect($('.govuk-pagination__next a').attr('href')).toBe(
          '/?page=2#your-teams'
        )
        expect($('.govuk-pagination__prev')).toHaveLength(0)
      }
    )

    test('shows the page asked for, and a shorter last page', async () => {
      const second = await signedInHome(routes, '/?page=2')
      const last = await signedInHome(routes, '/?page=3')

      expect(names(second.$)[0]).toBe('Team 11')
      expect(names(last.$)).toEqual(['Team 21', 'Team 22', 'Team 23'])
      expect(text(last.$, 'table-pagination-summary')).toBe(
        'Showing 21 to 23 of 23 teams'
      )
      expect(last.$('.govuk-pagination__next')).toHaveLength(0)
      expect(last.$('.govuk-pagination__prev a').attr('href')).toBe(
        '/?page=2#your-teams'
      )
    })

    test.each([['0'], ['abc']])(
      'shows the first page for page=%s',
      async (page) => {
        const { $ } = await signedInHome(routes, `/?page=${page}`)

        expect(names($)[0]).toBe('Team 01')
      }
    )

    test('has no pagination for 10 teams or fewer', async () => {
      const { $ } = await signedInHome({
        ...routes,
        'GET /v1/teams': { items: many.slice(0, 10) }
      })

      expect(names($)).toHaveLength(10)
      expect($('.govuk-pagination')).toHaveLength(0)
      expect($('[data-testid="table-pagination-summary"]')).toHaveLength(0)
    })
  })

  describe('signed in as a team admin', () => {
    test(
      'links the team to its page with the models it has ready, by ' +
        'environment',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [adminTeam] },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: {
            items: [
              deployment(),
              deployment({ _id: 'deployment-2', modelSlug: 'gpt-4-1-nano' }),
              deployment({ _id: 'deployment-3', environment: 'qa' })
            ]
          }
        })

        expect(text($, 'home-team')).toBe(
          'Flood Risk Team Admin. GPT-4.1 nano and GPT-4o in ' +
            'Development. GPT-4o in Test.'
        )
        expect($('[data-testid="home-team"] a').attr('href')).toBe(
          '/teams/flood-risk-team'
        )
        expect(
          $('[data-testid="home-team"] td')
            .last()
            .hasClass('govuk-table__cell--numeric')
        ).toBe(true)
      }
    )

    test(
      'names a model that could not be set up, with a way to see what ' +
        'happened',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [adminTeam] },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: {
            items: [
              deployment({ _id: 'deployment-9', status: 'deploy-failed' }),
              deployment({ _id: 'deployment-2', modelSlug: 'gpt-4-1-nano' })
            ]
          }
        })

        expect(lines($, 'home-attention')).toEqual([
          'GPT-4o could not be set up for Flood Risk Team. See what happened'
        ])
        expect($('[data-testid="home-attention"] a').attr('href')).toBe(
          '/connect/team/request/flood-risk-team/deployment-9'
        )
        expect(text($, 'home-team')).toBe(
          'Flood Risk Team Admin. GPT-4.1 nano in Development.'
        )
      }
    )

    test('says so when the team has no model yet', async () => {
      const { $ } = await signedInHome({
        'GET /v1/teams': { items: [adminTeam] },
        [`GET /v1/teams/${adminTeam.slug}/deployments`]: { items: [] }
      })

      expect(text($, 'home-team')).toBe('Flood Risk Team Admin. No models yet.')
      expect($('h2').text()).not.toContain('Needs your attention')
    })

    test(
      'leaves out a model that was ' + 'removed or is being removed',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [adminTeam] },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: {
            items: [
              deployment({ status: 'removed' }),
              deployment({ _id: 'deployment-2', status: 'removing' })
            ]
          }
        })

        expect(text($, 'home-team')).toBe(
          'Flood Risk Team Admin. No models yet.'
        )
        expect($('h2').text()).not.toContain('Needs your attention')
      }
    )
  })

  describe('signed in as a team member', () => {
    test(
      'says they are a member and that a model is setting up, with a ' +
        'way to check progress',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [memberTeam] },
          [`GET /v1/teams/${memberTeam.slug}/deployments`]: {
            items: [
              deployment({
                _id: 'deployment-5',
                teamId: 'team-2',
                status: 'committed'
              })
            ]
          }
        })

        expect(text($, 'home-team')).toBe(
          'Plant Health Data Member. GPT-4o setting up.'
        )
        expect(lines($, 'home-attention')).toEqual([
          'GPT-4o is being set up for Plant Health Data. Check progress'
        ])
        expect($('[data-testid="home-attention"] a').attr('href')).toBe(
          '/connect/team/request/plant-health-data/deployment-5'
        )
      }
    )

    test(
      'lists failures, then set-ups in progress, then keys, across all ' +
        'their teams',
      async () => {
        const key = ownKey(1)
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [memberTeam, adminTeam] },
          'GET /v1/credentials': { items: [key] },
          [`GET /v1/teams/${memberTeam.slug}/deployments`]: {
            items: [deployment({ status: 'queued' })]
          },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: {
            items: [
              deployment({
                _id: 'deployment-7',
                modelSlug: 'gpt-4-1-nano',
                status: 'checks-failed'
              })
            ]
          }
        })

        expect(lines($, 'home-attention')).toEqual([
          'GPT-4.1 nano could not be set up for Flood Risk Team. See ' +
            'what happened',
          'GPT-4o is being set up for Plant Health Data. Check progress',
          'Your key for GPT-4o runs out on ' +
            `${formatDate(key.expiresAt)}. Renew it`
        ])
        expect($('[data-testid="home-team"]')).toHaveLength(2)
      }
    )

    test(
      'shows both a model ready and one ' + 'setting up, in a sentence each',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [memberTeam] },
          [`GET /v1/teams/${memberTeam.slug}/deployments`]: {
            items: [
              deployment(),
              deployment({
                _id: 'deployment-2',
                modelSlug: 'gpt-4-1-nano',
                status: 'deploying'
              })
            ]
          }
        })

        expect(text($, 'home-team')).toBe(
          'Plant Health Data Member. GPT-4o in Development. GPT-4.1 ' +
            'nano setting up.'
        )
      }
    )
  })

  describe('usage this month', () => {
    function teamUsage (overrides = {}) {
      return {
        slug: 'flood-risk-team',
        name: 'Flood Risk Team',
        available: true,
        source: 'log-analytics',
        month: { key: '2026-11', daysElapsed: 23, daysInMonth: 30 },
        costBasis: { estimate: true, currency: 'USD' },
        carbonBasis: { enabled: false },
        totals: { tokens: 439_100_000, cost: 250, carbonKg: null },
        forecast: { tokens: 572_000_000, cost: 328, carbonKg: null },
        attention: [],
        ...overrides
      }
    }

    test(
      'shows the figures for the one team a person has, linked to its ' +
        'usage',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/users/me/usage': { items: [teamUsage()] }
        })

        expect(text($, 'home-usage-heading')).toBe('Usage in November 2026')
        expect(text($, 'home-usage-intro')).toBe(
          'A short overview of what Flood Risk Team has used so far in ' +
            'November 2026. See everything on the Usage page for Flood ' +
            'Risk Team'
        )
        expect(text($, 'usage-cards')).toContain('439m')
        expect(text($, 'usage-cards')).toContain('Forecast')
        expect($('[data-testid="home-usage-link"]').attr('href')).toBe(
          '/usage/flood-risk-team'
        )
      }
    )

    describe('boxes for the busiest teams', () => {
      const team = (index, tokens) =>
        teamUsage({
          slug: `team-${index}`,
          name: `Team ${index}`,
          totals: { tokens, cost: index * 10, carbonKg: null }
        })

      const boxes = ($) =>
        $('[data-testid="usage-cards"] .app-stat-card')
          .map((_, box) => $(box).text().replace(/\s+/g, ' ').trim())
          .get()

      test(
        'shows a box for each team when there are up to four, with a ' +
          'link to Usage',
        async () => {
          const { $ } = await signedInHome({
            'GET /v1/users/me/usage': {
              items: [team(1, 1_000_000), team(2, 3_000_000)]
            }
          })

          expect(boxes($)).toEqual([
            '3.0m Team 2 Estimated cost $20.00, forecast $328',
            '1.0m Team 1 Estimated cost $10.00, forecast $328'
          ])
          expect(text($, 'home-usage-intro')).toBe(
            'A short overview of your top four teams by tokens used so ' +
              'far in November 2026. See the rest of your teams and all ' +
              'the detail on the Usage page'
          )
          expect($('[data-testid="home-usage-link"]').attr('href')).toBe(
            '/usage'
          )
          expect($('[data-testid="home-usage-table"]')).toHaveLength(0)
        }
      )

      test(
        'shows only the four that used the most tokens, busiest first, ' +
          'each linked to its usage',
        async () => {
          const { $ } = await signedInHome({
            'GET /v1/users/me/usage': {
              items: [1, 2, 3, 4, 5, 6].map((index) => team(index, index * 1e6))
            }
          })

          expect(
            $('[data-testid="usage-cards"] .app-stat-card a')
              .map((_, a) => $(a).attr('href'))
              .get()
          ).toEqual([
            '/usage/team-6',
            '/usage/team-5',
            '/usage/team-4',
            '/usage/team-3'
          ])
          expect(text($, 'home-usage-intro')).toContain(
            'A short overview of your top four teams by tokens used so ' +
              'far in November 2026'
          )
          expect(text($, 'home-usage-intro')).toContain(
            'See the rest of your teams and all the detail on the Usage page'
          )
        }
      )

      test(
        'leaves out a team whose usage ' + 'could not be read, and says so',
        async () => {
          const { $ } = await signedInHome({
            'GET /v1/users/me/usage': {
              items: [
                team(1, 1_000_000),
                team(2, 2_000_000),
                teamUsage({ slug: 'down', name: 'Down Team', available: false })
              ]
            }
          })

          expect(boxes($)).toHaveLength(2)
          expect(text($, 'home-usage-unavailable')).toBe(
            'We could not check usage for Down Team just now.'
          )
        }
      )

      test('says there is no price rather than a cost of nothing', async () => {
        const { $ } = await signedInHome({
          'GET /v1/users/me/usage': {
            items: [
              team(1, 1_000_000),
              teamUsage({
                slug: 'b',
                name: 'B Team',
                totals: { tokens: 5, cost: null, carbonKg: null },
                forecast: { tokens: 5, cost: null, carbonKg: null }
              })
            ]
          }
        })

        expect(boxes($)[1]).toContain('Estimated cost Not available')
        expect(boxes($)[1]).not.toContain('forecast')
      })
    })

    test(
      'adds what a team needs attention for to the list, with a link ' +
        'to that environment’s page',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/users/me/usage': {
            items: [
              teamUsage({
                attention: [
                  {
                    kind: 'rate-limited',
                    environment: 'qa',
                    count: 37,
                    days: 7
                  }
                ]
              })
            ]
          }
        })

        expect($('h2').text()).toContain('Needs your attention')
        expect(text($, 'home-attention')).toContain(
          'Flood Risk Team: QA had 37 calls refused in the last 7 days'
        )
        expect($('[data-testid="home-attention"] a').attr('href')).toBe(
          '/environments/flood-risk-team/qa'
        )
      }
    )

    test('says when the figures are examples', async () => {
      const { $ } = await signedInHome({
        'GET /v1/users/me/usage': { items: [teamUsage({ source: 'mock' })] }
      })

      expect(text($, 'home-usage-example')).toBe(
        'These figures are examples, not real use.'
      )
    })

    test(
      'says which team usage could not be read, and still shows the ' +
        'rest of the page',
      async () => {
        const { $, statusCode } = await signedInHome({
          'GET /v1/users/me/usage': {
            items: [teamUsage({ available: false })]
          }
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(text($, 'home-usage-unavailable')).toBe(
          'We could not check usage for Flood Risk Team just now.'
        )
      }
    )

    test(
      'leaves usage out when the person is in no team or it cannot be ' +
        'read',
      async () => {
        const none = await signedInHome({
          'GET /v1/users/me/usage': { items: [] }
        })
        const failed = await signedInHome({
          'GET /v1/users/me/usage': FAILED_ACCESS_ERROR
        })

        expect(none.$('[data-testid="home-usage-heading"]')).toHaveLength(0)
        expect(failed.statusCode).toBe(statusCodes.ok)
        expect(failed.$('[data-testid="home-usage-heading"]')).toHaveLength(0)
      }
    )
  })

  describe('when the backend cannot answer', () => {
    test(
      'says it could not check the ' + 'teams, and still shows the keys',
      async () => {
        const { $, statusCode } = await signedInHome({
          'GET /v1/teams': FAILED_ACCESS_ERROR,
          'GET /v1/credentials': { items: [ownKey(10)] }
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(text($, 'home-teams-unavailable')).toBe(
          'We could not check your teams just now.'
        )
        expect(text($, 'home-keys')).toContain('You have 1 key, for GPT-4o.')
      }
    )

    test(
      'says it could not check the ' + 'keys, and still shows the teams',
      async () => {
        const { $, statusCode } = await signedInHome({
          'GET /v1/credentials': FAILED_ACCESS_ERROR,
          'GET /v1/teams': { items: [adminTeam] },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: {
            items: [deployment()]
          }
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(text($, 'home-keys-unavailable')).toBe(
          'We could not check your keys just now.'
        )
        expect(text($, 'home-team')).toContain('Admin. GPT-4o in Development.')
      }
    )

    test(
      'says it could not check one team’s models, without calling them ' +
        'none, or blocking the rest',
      async () => {
        const { $, statusCode } = await signedInHome({
          'GET /v1/teams': { items: [adminTeam, memberTeam] },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: FAILED_ACCESS_ERROR,
          [`GET /v1/teams/${memberTeam.slug}/deployments`]: {
            items: [deployment()]
          }
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect($('[data-testid="home-team"]').first().text()).toContain(
          'We could not check its models just now.'
        )
        expect($('[data-testid="home-team"]').last().text()).toContain(
          'Member. GPT-4o in Development.'
        )
        expect($('h2').text()).not.toContain('Needs your attention')
      }
    )

    test(
      'falls back to the model’s slug ' + 'when the names cannot be read',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/models': FAILED_ACCESS_ERROR,
          'GET /v1/teams': { items: [adminTeam] },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: {
            items: [deployment()]
          }
        })

        expect(text($, 'home-team')).toContain('Admin. gpt-4o in Development.')
      }
    )
  })

  test('escapes the team and model names', async () => {
    const teamName = '<img src=x onerror=alert(1)>'
    const { result } = await signedInHome({
      'GET /v1/models': {
        items: [{ ...sampleModel, displayName: '<b>GPT-4o</b>' }]
      },
      'GET /v1/teams': { items: [{ ...adminTeam, name: teamName }] },
      [`GET /v1/teams/${adminTeam.slug}/deployments`]: {
        items: [deployment({ status: 'deploy-failed' }), deployment()]
      }
    })

    expect(result).not.toContain(teamName)
    expect(result).not.toContain('<b>GPT-4o</b>')
    expect(result).toContain('&lt;b&gt;GPT-4o&lt;/b&gt; could not be set up')
    expect(result).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })
})
