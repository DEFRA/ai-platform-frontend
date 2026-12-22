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

function teamUsage (overrides = {}) {
  return {
    slug: 'flood-risk-team',
    name: 'Flood Risk Team',
    available: true,
    source: 'log-analytics',
    month: { key: '2026-11', daysElapsed: 23, daysInMonth: 30 },
    costBasis: { estimate: true, currency: 'USD' },
    carbonBasis: { enabled: false },
    totals: { tokens: 515_000, cost: 250, carbonKg: null },
    forecast: { tokens: 572_000, cost: 328, carbonKg: null },
    attention: [],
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
      expect($('h1')).toHaveLength(1)
      expect($('h1').text().trim()).toBe('Get AI model access')
      expect($('[data-testid="home-hero"] .govuk-body-l').text().trim()).toBe(
        'Use approved AI models in your Defra service.'
      )
      expect(fetchMock).not.toHaveBeenCalled()
    })

    test(
      'has the hero alone: one start button that signs in, then goes to ' +
        'the models (F72)',
      () => {
        const hero = $('[data-testid="home-hero"]')
        const start = hero.find('a.govuk-button')

        expect($('main .govuk-button')).toHaveLength(1)
        expect(start).toHaveLength(1)
        expect(start.text().trim()).toBe('Get started')
        expect(start.attr('href')).toBe('/sign-in?returnTo=%2Fmodels')
        expect($('main').find(hero)).toHaveLength(1)
      }
    )

    test('has nothing under the hero: no sections, links or other copy', () => {
      expect($('main h2, main h3')).toHaveLength(0)
      expect($('main a:not(.govuk-button)')).toHaveLength(0)
      expect($('main p')).toHaveLength(1)
      expect($('main').text()).not.toContain('Who it is for')
      expect($('main').text()).not.toContain('Two ways to get access')
      expect($('main').text()).not.toContain('Browse without signing in')
    })

    test('still offers the models in the menu, without signing in', () => {
      expect(
        $('.govuk-service-navigation a[href="/models"]').text().trim()
      ).toBe('Model catalogue')
    })

    test('leaves out the old how it works steps and alpha inset', () => {
      expect($('main').text()).not.toContain('How it works')
      expect($('main').text()).not.toContain('What you get')
      expect($('main').text()).not.toContain('This service is in alpha')
    })
  })

  describe('signed in: the front door', () => {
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
        ).toEqual(['Teams', 'Usage', 'Model catalogue', 'Your keys', 'Help'])
        expect($('a[href="/environments"]')).toHaveLength(0)
        expect($('a.defra-header__svc').attr('href')).toBe('/')
        expect(result).not.toMatch(/your access/i)
      }
    )

    test(
      'has a hero with the heading, a lead and one "Get started" ' +
        'button to /start',
      async () => {
        const { $, statusCode } = await signedInHome()
        const hero = $('[data-testid="home-hero"]')

        expect(statusCode).toBe(statusCodes.ok)
        expect($('h1')).toHaveLength(1)
        expect(hero.find('h1').text().trim()).toBe('Get AI model access')
        expect(hero.find('.govuk-body-l').text().trim()).toBe(
          'Use approved AI models in your Defra service.'
        )
        expect(hero.find('.govuk-button')).toHaveLength(1)
        expect(hero.find('a.govuk-button').text().trim()).toBe('Get started')
        expect(hero.find('a.govuk-button').attr('href')).toBe('/start')
        expect($('main')).toHaveLength(1)
        expect($('main').find(hero)).toHaveLength(1)
      }
    )

    test(
      'has no second start button, usage tiles, or "Your own keys" ' +
        'section',
      async () => {
        const { $, result } = await signedInHome({
          'GET /v1/credentials': { items: [ownKey(10)] },
          'GET /v1/teams': { items: [adminTeam] },
          'GET /v1/users/me/usage': {
            items: [teamUsage({ attention: [] })]
          },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: { items: [] }
        })

        expect($('a[href="/keys/new"]')).toHaveLength(0)
        expect($('[data-testid="home-try-on-your-own"]')).toHaveLength(0)
        expect($('main .govuk-button')).toHaveLength(1)
        expect($('[data-testid="usage-cards"]')).toHaveLength(0)
        expect($('[data-testid="home-keys"]')).toHaveLength(0)
        expect($('h2').text()).not.toContain('Your own keys')
        expect($('h2').text()).not.toMatch(/Usage/)
        expect(result).not.toContain('app-stat-card')
        expect(result).not.toContain('These figures are examples')
      }
    )

    test('has a support box with the mailbox and no guides (D18)', async () => {
      const { $ } = await signedInHome()
      const box = $('[data-testid="home-support"]')

      expect(box.find('h2').text().trim()).toBe('Need help?')
      expect(text($, 'home-support')).toBe(
        'Need help? Email AICapabilityAndEnablement@defra.gov.uk'
      )
      expect(text($, 'home-support')).not.toMatch(/guide/i)
      expect(box.find('a[href="/help"]')).toHaveLength(0)
      expect(box.find('a')).toHaveLength(1)
      expect(box.find('a[href^="mailto:"]').attr('href')).toBe(
        'mailto:AICapabilityAndEnablement@defra.gov.uk'
      )
    })
  })

  describe('signed in, in no team', () => {
    test(
      'says how to join one and offers a grey "Create a team", with no ' +
        'table and no attention section',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/credentials': { items: [ownKey(10)] }
        })
        const create = $('[data-testid="home-create-team"]')

        expect($('h2').text()).toContain('Your teams')
        expect(text($, 'home-teams-empty')).toBe(
          'You’re not in a team yet. Ask a team admin to add you, or ' +
            'create a team.'
        )
        expect(create.text().trim()).toBe('Create a team')
        expect(create.attr('href')).toBe('/teams/new')
        expect(create.hasClass('govuk-button--secondary')).toBe(true)
        expect($('[data-testid="home-teams"]')).toHaveLength(0)
        expect($('h2').text()).not.toContain('Needs your attention')
      }
    )
  })

  describe('Your teams', () => {
    test(
      'is a table of Team, Your role, Models and Tokens this month, ' +
        'A to Z, each team linked to its Overview',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [memberTeam, adminTeam] },
          'GET /v1/users/me/usage': {
            items: [
              teamUsage(),
              teamUsage({
                slug: memberTeam.slug,
                name: memberTeam.name,
                totals: { tokens: 12, cost: 1, carbonKg: null }
              })
            ]
          },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: {
            items: [
              deployment(),
              deployment({ _id: 'deployment-2', modelSlug: 'gpt-4-1-nano' })
            ]
          },
          [`GET /v1/teams/${memberTeam.slug}/deployments`]: { items: [] }
        })

        expect(
          $('[data-testid="home-teams"] th')
            .map((_, cell) => $(cell).text().trim())
            .get()
        ).toEqual(['Team', 'Your role', 'Models', 'Tokens this month'])
        expect(
          $('[data-testid="home-team"]')
            .map((_, row) =>
              $(row)
                .find('td')
                .map((__, cell) => $(cell).text().replace(/\s+/g, ' ').trim())
                .get()
            )
            .get()
        ).toEqual([
          'Flood Risk Team',
          'Admin',
          'GPT-4.1 nano GPT-4o',
          '515,000',
          'Plant Health Data',
          'Member',
          'None yet',
          '12'
        ])
        expect($('[data-testid="home-team"] a').first().attr('href')).toBe(
          '/teams/flood-risk-team'
        )
        expect($('[data-testid="home-create-team"]')).toHaveLength(0)
      }
    )

    test(
      'says "setting up" after a model on its way, and not for a ready one',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [memberTeam] },
          [`GET /v1/teams/${memberTeam.slug}/deployments`]: {
            items: [
              deployment({ status: 'active' }),
              deployment({
                _id: 'deployment-2',
                modelSlug: 'gpt-4-1-nano',
                status: 'deploying'
              })
            ]
          }
        })

        expect($('[data-testid="home-team"] li').first().text()).toBe(
          'GPT-4.1 nano, setting up'
        )
        expect($('[data-testid="home-team"] li').last().text()).toBe('GPT-4o')
      }
    )

    test(
      'marks a team’s tokens as an example when its usage is made up ' +
        '(mock) test data, and does not mark a real team’s',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [adminTeam, memberTeam] },
          'GET /v1/users/me/usage': {
            items: [
              teamUsage({ source: 'mock' }),
              teamUsage({
                slug: memberTeam.slug,
                name: memberTeam.name,
                totals: { tokens: 12, cost: 1, carbonKg: null }
              })
            ]
          },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: { items: [] },
          [`GET /v1/teams/${memberTeam.slug}/deployments`]: { items: [] }
        })
        const tokensCells = $('[data-testid="home-team"]')
          .map((_, row) =>
            $(row)
              .find('td')
              .last()
              .text()
              .replace(/\s+/g, ' ')
              .trim()
          )
          .get()

        expect(tokensCells).toEqual(['515,000 (example)', '12'])
      }
    )

    test(
      'keeps the table in a named, focusable scrolling region, so it ' +
        'reflows at 320px',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [adminTeam] },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: { items: [] }
        })
        const region = $('.app-table-scroll[role="region"]')

        expect(region.attr('aria-label')).toBe('Your teams')
        expect(region.attr('tabindex')).toBe('0')
        expect(region.find('[data-testid="home-teams"]')).toHaveLength(1)
      }
    )

    test('leaves out a model that was removed', async () => {
      const { $ } = await signedInHome({
        'GET /v1/teams': { items: [adminTeam] },
        [`GET /v1/teams/${adminTeam.slug}/deployments`]: {
          items: [deployment({ status: 'removed' })]
        }
      })

      expect(text($, 'home-team')).toContain('None yet')
    })

    test(
      'says "Not available" for tokens when usage could not be read, and ' +
        'for models when a team’s models could not be',
      async () => {
        const { $, statusCode } = await signedInHome({
          'GET /v1/teams': { items: [adminTeam] },
          'GET /v1/users/me/usage': FAILED_ACCESS_ERROR,
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: FAILED_ACCESS_ERROR
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(text($, 'home-team')).toBe(
          'Flood Risk Team Admin Not available Not available'
        )
      }
    )

    test('says so when the teams could not be read', async () => {
      const { $, statusCode } = await signedInHome({
        'GET /v1/teams': FAILED_ACCESS_ERROR
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(text($, 'home-teams-unavailable')).toBe(
        'We could not check your teams just now.'
      )
      expect($('[data-testid="home-support"]')).toHaveLength(1)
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

    describe('10 to a page', () => {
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

      test('shows the first 10 with a count and the pagination', async () => {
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
      })

      test('shows the page asked for, and a shorter last page', async () => {
        const second = await signedInHome(routes, '/?page=2')
        const last = await signedInHome(routes, '/?page=3')

        expect(names(second.$)[0]).toBe('Team 11')
        expect(names(last.$)).toEqual(['Team 21', 'Team 22', 'Team 23'])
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
      })

      test(
        'keeps two same-named teams in a fixed order by slug, even when ' +
          'that splits them across a page boundary',
        async () => {
          const nineDistinct = Array.from({ length: 9 }, (_, index) => ({
            _id: `distinct-${index + 1}`,
            slug: `distinct-${index + 1}`,
            name: `Team ${String(index + 1).padStart(2, '0')}`,
            role: 'user'
          }))
          // Submitted with the later slug first, so a sort with no tie-break
          // would put it on page 1 instead.
          const tied = [
            {
              _id: 'team-tied-b',
              slug: 'tied-b',
              name: 'Tied Team',
              role: 'user'
            },
            {
              _id: 'team-tied-a',
              slug: 'tied-a',
              name: 'Tied Team',
              role: 'user'
            }
          ]
          const tieBreakRoutes = {
            'GET /v1/teams': { items: [...nineDistinct, ...tied] },
            ...Object.fromEntries(
              [...nineDistinct, ...tied].map(({ slug }) => [
                `GET /v1/teams/${slug}/deployments`,
                { items: [] }
              ])
            )
          }

          const first = await signedInHome(tieBreakRoutes)
          const second = await signedInHome(tieBreakRoutes, '/?page=2')

          expect(names(first.$).at(-1)).toBe('Tied Team')
          expect(
            first.$('[data-testid="home-team"] a').last().attr('href')
          ).toBe('/teams/tied-a')
          expect(names(second.$)).toEqual(['Tied Team'])
          expect(
            second.$('[data-testid="home-team"] a').first().attr('href')
          ).toBe('/teams/tied-b')
        }
      )
    })
  })

  describe('Needs your attention', () => {
    const items = ($) =>
      $('[data-testid="dated-list"] .app-dated-list__item')
        .map((_, item) => ({
          date: $(item).find('.app-dated-list__date').text().trim(),
          link: $(item).find('a').text().trim(),
          href: $(item).find('a').attr('href'),
          context: $(item).find('.app-dated-list__context').text().trim()
        }))
        .get()

    test(
      'is left out, heading and all, when nothing needs attention',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/credentials': { items: [ownKey(10)] },
          'GET /v1/teams': { items: [adminTeam] },
          'GET /v1/users/me/usage': { items: [teamUsage()] },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: {
            items: [
              deployment(),
              deployment({ _id: 'd-2', status: 'deploying' })
            ]
          }
        })

        expect($('h2').text()).not.toContain('Needs your attention')
        expect($('.app-dated-list')).toHaveLength(0)
      }
    )

    test(
      'names a model that could not be set up, with its team and ' +
        'environment, and links to what happened',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [adminTeam] },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: {
            items: [
              deployment({
                _id: 'deployment-9',
                status: 'deploy-failed',
                createdAt: new Date().toISOString()
              }),
              deployment({ _id: 'deployment-2', modelSlug: 'gpt-4-1-nano' })
            ]
          }
        })

        expect($('h2').text()).toContain('Needs your attention')
        expect(items($)).toEqual([
          {
            date: 'Today',
            link: 'GPT-4o could not be set up',
            href:
              '/teams/flood-risk-team/environments/development/' +
              'add-model/progress/deployment-9',
            context: 'Flood Risk Team, Development'
          }
        ])
      }
    )

    test(
      'sets each item out as a date, then the link with its context under ' +
        'it, in the two-thirds column',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [adminTeam] },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: {
            items: [
              deployment({
                _id: 'deployment-9',
                status: 'deploy-failed',
                createdAt: new Date().toISOString()
              })
            ]
          }
        })
        const item = $('#home-attention .app-dated-list__item').first()
        const [date, body] = item.children().toArray()

        expect($(date).text()).toBe('Today')
        expect($(date).hasClass('app-dated-list__date')).toBe(true)
        expect($(body).hasClass('app-dated-list__body')).toBe(true)
        expect($(body).find('a').text()).toBe('GPT-4o could not be set up')
        expect($(body).find('.app-dated-list__context').text()).toBe(
          'Flood Risk Team, Development'
        )
        expect(
          $('.govuk-grid-column-two-thirds #home-attention')
        ).toHaveLength(1)
        expect($('#your-teams').text()).toBe('Your teams')
      }
    )

    test(
      'counts calls refused for going over the limit, linked to Usage',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [adminTeam] },
          'GET /v1/users/me/usage': {
            items: [
              teamUsage({
                attention: [
                  {
                    kind: 'calls-refused',
                    environment: 'infradev',
                    count: 1200,
                    days: 7
                  }
                ]
              })
            ]
          },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: { items: [] }
        })

        expect(items($)).toEqual([
          {
            date: 'This week',
            link: '1,200 calls refused for going over the limit',
            href: '/usage/flood-risk-team',
            context: 'Flood Risk Team, Development'
          }
        ])
      }
    )

    test(
      'calls out a key that expires within 7 days, by its expiry date, ' +
        'linked to Your keys',
      async () => {
        const key = ownKey(5)
        const { $ } = await signedInHome({
          'GET /v1/credentials': { items: [key] }
        })

        expect(items($)).toEqual([
          {
            date: formatDate(key.expiresAt, 'd MMM'),
            link: 'Your GPT-4o key expires',
            href: '/keys',
            context: 'Renew it to keep using it'
          }
        ])
      }
    )

    test('does not call out a key with more than 7 days left', async () => {
      const { $, result } = await signedInHome({
        'GET /v1/credentials': { items: [ownKey(9)] }
      })

      expect($('h2').text()).not.toContain('Needs your attention')
      expect(result).not.toContain('govuk-notification-banner')
    })

    test(
      'does not count a key that has run out, or one never issued',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/credentials': {
            items: [
              ownKey(-2, { status: 'expired' }),
              ownKey(2, { _id: 'cred-3', status: 'revoked' }),
              ownKey(2, { _id: 'cred-4', status: 'pending' })
            ]
          }
        })

        expect($('h2').text()).not.toContain('Needs your attention')
      }
    )

    test(
      'does not show a team’s client secret among a person’s own keys',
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
                expiresAt: new Date(Date.now() + DAY_MS).toISOString()
              }
            ]
          }
        })

        expect($('h2').text()).not.toContain('Needs your attention')
      }
    )

    test(
      'lists failures, then refused calls, then keys, across all teams',
      async () => {
        const key = ownKey(1)
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [memberTeam, adminTeam] },
          'GET /v1/credentials': { items: [key] },
          'GET /v1/users/me/usage': {
            items: [
              teamUsage({
                attention: [
                  {
                    kind: 'calls-refused',
                    environment: 'infradev',
                    count: 3,
                    days: 7
                  }
                ]
              })
            ]
          },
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

        expect(items($).map(({ link }) => link)).toEqual([
          'GPT-4.1 nano could not be set up',
          '3 calls refused for going over the limit',
          'Your GPT-4o key expires'
        ])
      }
    )

    test(
      'does not call a model that is only being set up a problem',
      async () => {
        const { $ } = await signedInHome({
          'GET /v1/teams': { items: [memberTeam] },
          [`GET /v1/teams/${memberTeam.slug}/deployments`]: {
            items: [deployment({ _id: 'deployment-5', status: 'committed' })]
          }
        })

        expect($('h2').text()).not.toContain('Needs your attention')
      }
    )

    test(
      'still shows the teams when one team’s models cannot be read',
      async () => {
        const { $, statusCode } = await signedInHome({
          'GET /v1/teams': { items: [adminTeam, memberTeam] },
          [`GET /v1/teams/${adminTeam.slug}/deployments`]: FAILED_ACCESS_ERROR,
          [`GET /v1/teams/${memberTeam.slug}/deployments`]: {
            items: [deployment()]
          }
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect($('[data-testid="home-team"]')).toHaveLength(2)
        expect($('h2').text()).not.toContain('Needs your attention')
      }
    )
  })
})
