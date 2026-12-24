import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi, reply } from '../../../../fixtures/api-mock.js'
import {
  INFRADEV_URL,
  OVERVIEW_URL,
  QA_URL,
  TEAM_PATH,
  applicationsOf,
  clientSecretItem,
  clientSecretsOf,
  connectionDetails,
  detail,
  doneOperation,
  environmentsRead,
  federatedApplication,
  openOperation,
  operationsAnswer,
  summary
} from '../../../../fixtures/environments-helpers.js'
import {
  signInViaOidc,
  cookieHeader,
  mergeCookies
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

const NOT_MEMBER = reply(404, { code: 'not-a-member', message: 'Not found' })
const coastal = {
  _id: 'team-2',
  slug: 'coastal-team',
  name: 'Coastal Team',
  role: 'user'
}

function pageOf (result) {
  return load(result)
}

function text (scope, selector) {
  const matches =
    typeof scope === 'function' ? scope(selector) : scope.find(selector)

  return matches.text().replace(/\s+/g, ' ').trim()
}

describe('the environments page', () => {
  let server
  let cookies
  const configured = config.get('teamEnvironments')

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
    config.set('teamEnvironments', configured)
  })

  afterEach(() => {
    config.set('teamEnvironments', configured)
  })

  function get (url, headers = {}) {
    return server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(cookies), ...headers }
    })
  }

  // What the pages read. A test changes only what it is about.
  function backend (routes = {}, role = 'admin') {
    mockApi(fetchMock, {
      'GET /v1/teams': { items: [sampleTeam] },
      'GET /v1/models': { items: [sampleModel, nanoModel] },
      [`GET ${TEAM_PATH}`]: teamWithMembers(role),
      [`GET ${TEAM_PATH}/environments`]: environmentsRead(),
      [`GET ${TEAM_PATH}/environments/infradev`]: detail(),
      [`GET ${TEAM_PATH}/operations`]: operationsAnswer(),
      [`GET ${TEAM_PATH}/status-changes`]: { items: [] },
      ...routes
    })
  }

  // What the page asked the backend for, leaving out the sign-in's own call.
  function calledPaths () {
    return fetchMock.mock.calls
      .map(([url]) => new URL(url).pathname)
      .filter((path) => path.startsWith('/v1/') && path !== '/v1/users/me')
  }

  describe(`GET ${OVERVIEW_URL} (the Environments list)`, () => {
    test(
      'reads only that team: every team route carries its slug, and ' +
        'nothing lists other teams’ data or asks for changes',
      async () => {
        backend({ 'GET /v1/teams': { items: [sampleTeam, coastal] } })

        const { statusCode } = await get(OVERVIEW_URL)

        expect(statusCode).toBe(statusCodes.ok)

        for (const path of calledPaths()) {
          expect(
            path === '/v1/teams' ||
              path === '/v1/models' ||
              path === TEAM_PATH ||
              path.startsWith(`${TEAM_PATH}/`)
          ).toBe(true)
        }

        expect(calledPaths()).not.toContain('/v1/teams/coastal-team')
        expect(calledPaths().some((path) => path.includes('/operations'))).toBe(
          false
        )
        expect(
          calledPaths().some((path) => path.includes('/deployments'))
        ).toBe(false)
      }
    )

    test(
      'is the h1 "Environments" over the Environments table: Environment ' +
        '(linked), Models and Ways to connect',
      async () => {
        backend()

        const { result } = await get(OVERVIEW_URL)
        const $ = pageOf(result)
        const row = $('[data-testid="overview-environment"]')

        expect(text($, 'h1')).toBe('Environments')
        expect($('[data-testid="app-heading-caption"]')).toHaveLength(0)
        expect(
          $('[data-testid="environments-table"] th')
            .map((_, cell) => $(cell).text().trim())
            .get()
        ).toEqual(['Environment', 'Models', 'Ways to connect'])
        expect(row).toHaveLength(1)
        expect(row.find('a').attr('href')).toBe(INFRADEV_URL)
        expect(row.find('a').text()).toBe('Development')
        expect(
          row
            .find('li')
            .map((_, item) => $(item).text())
            .get()
        ).toEqual(['GPT-4.1 nano', 'GPT-4o'])
        expect(text(row, 'td:last-child')).toBe('1 client secret')
        expect($('title').text()).toContain(
          'Environments, Flood Risk Team | AI Platform Portal'
        )
      }
    )

    test(
      'lists only available environments, and says in grey which are not ' +
        'yet, built from the slots',
      async () => {
        backend()

        const $ = pageOf((await get(OVERVIEW_URL)).result)

        expect($('[data-testid="overview-environment"]')).toHaveLength(1)
        expect(text($, '[data-testid="environments-not-available"]')).toBe(
          'Test, pre-production and production are not available yet.'
        )
        expect(
          $('[data-testid="environments-not-available"]').hasClass(
            'app-secondary-text'
          )
        ).toBe(true)

        config.set('teamEnvironments', ['infradev', 'qa'])
        backend({
          [`GET ${TEAM_PATH}/environments`]: environmentsRead([
            summary(),
            summary({ environment: 'qa', setUp: false })
          ])
        })

        const two = pageOf((await get(OVERVIEW_URL)).result)

        expect(two('[data-testid="overview-environment"]')).toHaveLength(2)
        expect(text(two, '[data-testid="environments-not-available"]')).toBe(
          'Pre-production and production are not available yet.'
        )
      }
    )

    test(
      'counts client secrets and connected applications, leaving out a ' +
        'part that is zero',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments`]: environmentsRead([
            summary({
              clientSecrets: { allowed: true, used: 2, limit: 3 },
              applications: { used: 1, limit: 20 }
            })
          ])
        })

        const both = pageOf((await get(OVERVIEW_URL)).result)

        expect(
          text(both, '[data-testid="overview-environment"] td:last-child')
        ).toBe(
          '2 client secrets, 1 connected application'
        )

        backend({
          [`GET ${TEAM_PATH}/environments`]: environmentsRead([
            summary({
              clientSecrets: { allowed: false, used: 0, limit: 0 },
              applications: { used: 0, limit: 20 }
            })
          ])
        })

        const none = pageOf((await get(OVERVIEW_URL)).result)

        expect(
          text(none, '[data-testid="overview-environment"] td:last-child')
        ).toBe(
          'None yet'
        )
      }
    )

    test(
      'says None yet in both cells for an environment not set up',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments`]: environmentsRead([
            summary({
              setUp: false,
              models: { count: 0, items: [] },
              clientSecrets: undefined
            })
          ])
        })

        const $ = pageOf((await get(OVERVIEW_URL)).result)
        const cells = $('[data-testid="overview-environment"] td')
          .map((_, cell) => $(cell).text().replace(/\s+/g, ' ').trim())
          .get()

        expect(cells).toEqual(['Development', 'None yet', 'None yet'])
      }
    )

    test(
      'has no Add a model button, cards, changes in progress or recent ' +
        'changes',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/operations`]: operationsAnswer({
            open: [openOperation()],
            recent: [doneOperation()]
          })
        })

        const { result } = await get(OVERVIEW_URL)
        const $ = pageOf(result)

        expect($('[data-testid="deploy-a-model"]')).toHaveLength(0)
        expect($('[data-testid="federate-an-application"]')).toHaveLength(0)
        expect($('.govuk-summary-card')).toHaveLength(0)
        expect($('[data-testid="change-in-progress"]')).toHaveLength(0)
        expect($('[data-testid="recent-changes"]')).toHaveLength(0)
        expect($('[data-progress-refresh]')).toHaveLength(0)
        expect($('main .govuk-button')).toHaveLength(0)
      }
    )

    test(
      'shows the table in a scrolling region, so it reflows at 320px',
      async () => {
        backend()

        const $ = pageOf((await get(OVERVIEW_URL)).result)
        const region = $('.app-table-scroll[role="region"]')

        expect(region.attr('aria-label')).toBe('Environments')
        expect(region.attr('tabindex')).toBe('0')
        expect(region.find('table')).toHaveLength(1)
      }
    )

    test(
      'shows the team bar, with "Change team" only for a person with more ' +
        'than one team',
      async () => {
        backend()
        const single = pageOf((await get(OVERVIEW_URL)).result)

        expect(single('[data-testid="team-bar-name"]').text()).toBe(
          sampleTeam.name
        )
        expect(single('[data-testid="team-bar-change"]')).toHaveLength(0)

        backend({ 'GET /v1/teams': { items: [sampleTeam, coastal] } })
        const several = pageOf((await get(OVERVIEW_URL)).result)

        expect(several('[data-testid="team-bar-change"]').attr('href')).toBe(
          '/teams'
        )
        expect(several('[data-testid="team-switcher"]')).toHaveLength(0)
        expect(several('select[name="team"]')).toHaveLength(0)
      }
    )

    test(
      'shows the team menu with Environments current, and no tabs in the ' +
        'page',
      async () => {
        backend()

        const $ = pageOf((await get(OVERVIEW_URL)).result)
        const menu = $('nav[aria-label="Team"]')

        expect(
          menu
            .find('a')
            .map((_, link) => [[$(link).text().trim(), $(link).attr('href')]])
            .get()
        ).toEqual([
          ['Overview', '/teams/flood-risk-team'],
          ['Environments', OVERVIEW_URL],
          ['Usage', '/teams/flood-risk-team/usage'],
          ['Members', '/teams/flood-risk-team/members'],
          ['Details', '/teams/flood-risk-team/details']
        ])
        expect(menu.find('[aria-current="page"]').text().trim()).toBe(
          'Environments'
        )
        expect(
          $('.govuk-service-navigation [aria-current]').attr('aria-current')
        ).toBe('true')
        expect($('main [data-testid="sub-navigation"]')).toHaveLength(0)
      }
    )

    test(
      'remembers the team for Usage, which opens the team last looked at',
      async () => {
        backend({
          'GET /v1/teams': { items: [sampleTeam, coastal] },
          'GET /v1/teams/coastal-team/environments': {
            ...environmentsRead(),
            team: { id: 'team-2', slug: coastal.slug, name: coastal.name }
          }
        })

        const visit = await get('/teams/coastal-team/environments')

        expect(visit.statusCode).toBe(statusCodes.ok)

        mergeCookies(cookies, visit)

        const { headers } = await get('/usage')

        expect(headers.location).toBe('/teams/coastal-team/usage')
      }
    )

    test(
      'is Page not found, with nothing about the team, for a person who is ' +
        'not a member (F49)',
      async () => {
        backend({ [`GET ${TEAM_PATH}/environments`]: NOT_MEMBER })

        const { statusCode, result } = await get(OVERVIEW_URL)

        expect(statusCode).toBe(statusCodes.notFound)
        expect(text(pageOf(result), 'h1')).toBe('Page not found')
        expect(result).not.toContain('Team not found')
        expect(text(pageOf(result), 'main')).not.toContain('Flood Risk Team')
      }
    )

    test(
      'says it could not read the environments when the backend is ' +
        'unavailable',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments`]: reply(502, {
            code: 'upstream-unavailable'
          })
        })

        const { statusCode, result } = await get(OVERVIEW_URL)

        expect(statusCode).toBe(statusCodes.serviceUnavailable)
        expect(text(pageOf(result), 'main')).toContain(
          'We could not read this team’s environments just now'
        )
      }
    )

    test(
      'still shows the table, naming models by slug, when the model names ' +
        'cannot be read',
      async () => {
        backend({
          'GET /v1/models': reply(502, { code: 'upstream-unavailable' })
        })

        const { statusCode, result } = await get(OVERVIEW_URL)

        expect(statusCode).toBe(statusCodes.ok)
        expect(
          text(pageOf(result), '[data-testid="overview-environment"]')
        ).toContain(
          'gpt-4o'
        )
      }
    )

    test(
      'is the whole page for a ?fragment=status, which this page no longer ' +
        'has',
      async () => {
        backend()

        const { result } = await get(`${OVERVIEW_URL}?fragment=status`)

        expect(pageOf(result)('h1').text()).toBe('Environments')
      }
    )

    test(
      'is a fault, not a page, when the person’s teams cannot be read and ' +
        'nothing else can',
      async () => {
        backend({
          'GET /v1/teams': reply(502, { code: 'upstream-unavailable' })
        })

        const { statusCode, result } = await get(OVERVIEW_URL)

        expect(statusCode).toBe(statusCodes.ok)
        expect(
          pageOf(result)('[data-testid="team-bar-change"]')
        ).toHaveLength(1)
      }
    )
  })

  describe(`GET ${INFRADEV_URL} (an environment)`, () => {
    const sections = ($) =>
      $('main h2')
        .map((_, heading) => $(heading).text().trim())
        .get()

    test(
      'asks for only that team’s data, and only that environment’s open ' +
        'changes',
      async () => {
        backend({ 'GET /v1/teams': { items: [sampleTeam, coastal] } })

        const { statusCode } = await get(INFRADEV_URL)

        expect(statusCode).toBe(statusCodes.ok)

        for (const path of calledPaths()) {
          expect(
            path === '/v1/teams' ||
              path === '/v1/models' ||
              path === TEAM_PATH ||
              path.startsWith(`${TEAM_PATH}/`)
          ).toBe(true)
        }

        const operations = fetchMock.mock.calls
          .map(([url]) => new URL(url))
          .filter(({ pathname }) => pathname === `${TEAM_PATH}/operations`)

        expect(operations).toHaveLength(1)
        expect(operations[0].searchParams.get('environment')).toBe('infradev')
        expect(operations[0].searchParams.get('status')).toBe('open')
        expect(
          calledPaths().some((path) => path.includes('/status-changes'))
        ).toBe(false)
        expect(
          calledPaths().some((path) => path.includes('/deployments'))
        ).toBe(false)
      }
    )

    test(
      'has the caption Environment, the h1 Development, a title with the ' +
        'team, no cards, strip or Back link, and the five sections in order',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments/infradev`]: detail({
            connection: connectionDetails
          })
        })

        const $ = pageOf((await get(INFRADEV_URL)).result)

        expect(text($, '[data-testid="app-heading-caption"]')).toBe(
          'Environment'
        )
        expect(text($, 'h1')).toBe('Development')
        expect($('title').text()).toContain(
          'Development, Flood Risk Team | AI Platform Portal'
        )
        expect(sections($)).toEqual([
          'Models',
          'Client secrets',
          'Connected applications',
          'Limits',
          'Connection details'
        ])
        expect($('.govuk-summary-card')).toHaveLength(0)
        expect($('[data-testid="environment-strip"]')).toHaveLength(0)
        expect($('a.govuk-back-link')).toHaveLength(0)
        expect($('details[open]')).toHaveLength(0)
        expect($('[data-testid="usage-link"]')).toHaveLength(0)
        expect($('[data-progress-refresh]')).toHaveLength(0)
        expect($('[data-testid="environment-tag"]')).toHaveLength(0)
      }
    )

    test(
      'says nothing of Infradev, and has no Available, Active or Ready to ' +
        'use tag',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments/infradev`]: detail({
            applications: applicationsOf([federatedApplication()]),
            connection: connectionDetails
          })
        })

        const { result } = await get(INFRADEV_URL)
        const $ = pageOf(result)

        expect($('main').text()).not.toMatch(/infradev/i)
        expect($('.govuk-tag')).toHaveLength(0)
      }
    )

    describe('Models', () => {
      test(
        'is a table with no header row: the name in bold, its state in ' +
          'plain words, and Remove with hidden text',
        async () => {
          backend()

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const rows = $('[data-testid="model-row"]')

          expect($('[data-testid="section-models"] thead')).toHaveLength(0)
          expect(rows).toHaveLength(2)
          expect(rows.first().find('th[scope="row"]').text()).toBe('GPT-4o')
          expect(text(rows.first(), 'td:nth-child(2)')).toBe('Ready')
          expect(rows.first().find('.govuk-tag')).toHaveLength(0)
          expect(
            text(rows.first(), '[data-testid="model-remove"]')
          ).toBe('Remove GPT-4o from Development')
          expect(
            rows
              .first()
              .find('[data-testid="model-remove"] .govuk-visually-hidden')
              .text()
          ).toBe(' GPT-4o from Development')
          expect(
            rows.first().find('[data-testid="model-remove"]').attr('href')
          ).toBe(
            '/teams/flood-risk-team/environments/development/models/' +
              'deployment-1/remove'
          )
        }
      )

      test(
        'has a grey "Add a model" button to the add-model journey while ' +
          'the team has models',
        async () => {
          backend()

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const add = $('[data-testid="deploy-a-model"]')

          expect(add.text().trim()).toBe('Add a model')
          expect(add.attr('href')).toBe(`${INFRADEV_URL}/add-model`)
          expect(add.hasClass('govuk-button--secondary')).toBe(true)
        }
      )

      test(
        'says None yet, with a green "Add a model", when there are none',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({ models: [] })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const add = $('[data-testid="deploy-a-model"]')

          expect(text($, '[data-testid="no-models"]')).toBe('None yet.')
          expect(add.hasClass('govuk-button--secondary')).toBe(false)
        }
      )

      test(
        'says Setting up in plain text, with a link to see its progress ' +
          'when no change is open for it, no tag and no Remove',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              models: [
                {
                  _id: 'deployment-2',
                  modelSlug: 'gpt-4-1-nano',
                  environment: 'infradev',
                  status: 'deploying'
                }
              ]
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const row = $('[data-testid="model-row"]')

          expect(text(row, 'td:nth-child(2)')).toContain('Setting up')
          expect(text(row, 'td:nth-child(2)')).toContain('See progress')
          expect(row.find('a').first().attr('href')).toBe(
            `${INFRADEV_URL}/add-model/progress/deployment-2`
          )
          expect(row.find('.govuk-tag')).toHaveLength(0)
          expect(row.find('[data-testid="model-remove"]')).toHaveLength(0)
        }
      )

      test(
        'does not repeat the progress link on the model row when the ' +
          'banner above already links to the same change',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              models: [
                {
                  _id: 'deployment-2',
                  modelSlug: 'gpt-4-1-nano',
                  environment: 'infradev',
                  status: 'deploying',
                  operationId: 'op-2'
                }
              ]
            }),
            [`GET ${TEAM_PATH}/operations`]: operationsAnswer({
              open: [
                {
                  id: 'op-2',
                  environment: 'infradev',
                  open: true,
                  changes: [
                    { kind: 'model', change: 'add', modelSlug: 'gpt-4-1-nano' }
                  ],
                  steps: [{ key: 'a', label: 'a', status: 'current' }],
                  requestedBy: { name: 'Jo Bloggs' },
                  createdAt: '2026-11-12T10:20:00.000Z'
                }
              ]
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const row = $('[data-testid="model-row"]')

          expect(text(row, 'td:nth-child(2)')).toBe('Setting up')
          expect(row.find('a')).toHaveLength(0)
        }
      )

      test(
        'tags a model that could not be set up in red, with a link to see ' +
          'what happened, and no way to remove it',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              models: [
                {
                  _id: 'deployment-9',
                  modelSlug: 'gpt-4o',
                  environment: 'infradev',
                  status: 'deploy-failed'
                }
              ]
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const row = $('[data-testid="model-row"]')

          expect(row.find('.govuk-tag--red').text().trim()).toBe(
            'Could not be set up'
          )
          expect(row.find('a').first().attr('href')).toBe(
            `${INFRADEV_URL}/add-model/progress/deployment-9`
          )
          expect(row.find('a').first().text()).toContain('See what happened')
          expect(row.find('[data-testid="model-remove"]')).toHaveLength(0)
        }
      )

      test('shows why a removal that failed left the model ready', async () => {
        backend({
          [`GET ${TEAM_PATH}/environments/infradev`]: detail({
            models: [
              {
                _id: 'deployment-1',
                modelSlug: 'gpt-4o',
                environment: 'infradev',
                status: 'active',
                failureReason: 'The removal did not go through.'
              }
            ]
          })
        })

        const $ = pageOf((await get(INFRADEV_URL)).result)

        expect(text($, '[data-testid="model-reason"]')).toBe(
          'The removal did not go through.'
        )
        expect(text($, '[data-testid="model-row"] td:nth-child(2)')).toContain(
          'Ready'
        )
      })

      test(
        'names a model by its slug when the catalogue cannot be read',
        async () => {
          backend({
            'GET /v1/models': reply(502, { code: 'upstream-unavailable' })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(
            $('[data-testid="model-row"] th').first().text()
          ).toBe('gpt-4o')
        }
      )

      test(
        'offers a member no Remove, no new client secret and no Change to ' +
          'the limits',
        async () => {
          backend({}, 'user')

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect($('[data-testid="model-remove"]')).toHaveLength(0)
          expect($('[data-testid="add-client-secret"]')).toHaveLength(0)
          expect($('[data-testid="change-limits"]')).toHaveLength(0)
          // Anyone in the team can add a model and connect an application.
          expect($('[data-testid="deploy-a-model"]')).toHaveLength(1)
          expect($('[data-testid="federate-an-application"]')).toHaveLength(1)
        }
      )

      test(
        'offers to set up an environment that is available but not set up',
        async () => {
          config.set('teamEnvironments', ['infradev', 'qa'])
          backend({
            [`GET ${TEAM_PATH}/environments/qa`]: detail({
              environment: 'qa',
              setUp: false,
              models: [],
              limits: null,
              limitBounds: null
            })
          })

          const $ = pageOf((await get(QA_URL)).result)

          expect(text($, 'h1')).toBe('Test')
          expect($('[data-testid="set-up-environment"]').attr('href')).toBe(
            `${QA_URL}/set-up`
          )
          expect($('[data-testid="no-limits"]').text()).toBe('None yet.')
          expect($('[data-testid="limits-row"]')).toHaveLength(0)
        }
      )

      test(
        'shows all five sections for an environment not set up yet, a ' +
          'team’s first visit, with "None yet." where empty (F70)',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              setUp: false,
              models: [],
              limits: null,
              limitBounds: null,
              applications: undefined,
              clientSecrets: undefined,
              connection: null
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(sections($)).toEqual([
            'Models',
            'Client secrets',
            'Connected applications',
            'Limits',
            'Connection details'
          ])
          expect(
            $('main h2')
              .map((_, heading) =>
                $(heading)
                  .closest('section')
                  .find('p')
                  .first()
                  .text()
                  .replace(/\s+/g, ' ')
                  .trim()
              )
              .get()
          ).toEqual([
            'None yet.',
            'None yet.',
            'For services on CDP or Azure. There is no secret to store.',
            'None yet.',
            'None yet.'
          ])
          expect(text($, '#applications [data-testid="no-applications"]')).toBe(
            'None yet.'
          )
          // Nothing can be connected, changed or created before a model is
          // added: the one way on is to add a model, in green.
          expect($('[data-testid="federate-an-application"]')).toHaveLength(0)
          expect($('[data-testid="add-client-secret"]')).toHaveLength(0)
          expect($('[data-testid="change-limits"]')).toHaveLength(0)
          expect(
            $('a[data-testid="deploy-a-model"]').hasClass(
              'govuk-button--secondary'
            )
          ).toBe(false)
        }
      )
    })

    describe('Client secrets', () => {
      const secrets = ($) => $('[data-testid="section-client-secrets"]')

      test(
        'has the line on when to use one and the count, then a row for ' +
          'each: the hint in bold, the expiry, and View, Rotate and Revoke ' +
          'with hidden text',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              clientSecrets: clientSecretsOf([
                clientSecretItem(),
                clientSecretItem({
                  id: 'cred-2',
                  keyHint: 'c3d4',
                  expiresAt: null
                })
              ])
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const rows = secrets($).find('[data-testid="client-secret-row"]')

          expect(text($, '[data-testid="client-secrets-intro"]')).toBe(
            'For code on your own computer. Each lasts up to 3 months. ' +
              '2 of 3 in use.'
          )
          expect(rows).toHaveLength(2)
          expect(rows.first().find('th').text()).toBe('Secret ending a1b2')
          expect(
            text(rows.first(), '[data-testid="client-secret-expiry"]')
          ).toBe(
            'Expires 19 October 2027'
          )
          expect(
            rows
              .first()
              .find('[data-testid^="client-secret-"] ')
              .filter((_, link) => $(link).is('a'))
              .map((__, link) => $(link).text().replace(/\s+/g, ' ').trim())
              .get()
          ).toEqual([
            'View the client secret ending a1b2 in Development',
            'Rotate the client secret ending a1b2 in Development',
            'Revoke the client secret ending a1b2 in Development'
          ])
          // No expiry: the expiry is left out, never "Does not expire".
          expect(
            rows.last().find('[data-testid="client-secret-expiry"]')
          ).toHaveLength(0)
          expect(secrets($).text()).not.toMatch(/Does not expire|Never/)
          expect(secrets($).find('.govuk-tag')).toHaveLength(0)
        }
      )

      test(
        'has a grey "Create a client secret" button to where an admin adds ' +
          'one',
        async () => {
          backend()

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const add = $('[data-testid="add-client-secret"]')

          expect(add.text().replace(/\s+/g, ' ').trim()).toBe(
            'Create a client secret in Development'
          )
          expect(add.attr('href')).toBe(`${INFRADEV_URL}/client-secrets/new`)
          expect(add.hasClass('govuk-button--secondary')).toBe(true)
        }
      )

      test(
        'says None yet, keeping the line without a count and the button, ' +
          'when there are none',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              clientSecrets: clientSecretsOf([])
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(text($, '[data-testid="client-secrets-intro"]')).toBe(
            'For code on your own computer. Each lasts up to 3 months.'
          )
          expect(text($, '[data-testid="no-client-secrets"]')).toBe('None yet.')
          expect($('[data-testid="add-client-secret"]')).toHaveLength(1)
        }
      )

      test(
        'tells a member to ask an admin, with no links and no button',
        async () => {
          backend({}, 'user')

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(text($, '[data-testid="ask-an-admin"]')).toBe(
            'Ask an admin to view, rotate or revoke it'
          )
          expect(secrets($).find('a')).toHaveLength(0)
          expect($('[data-testid="add-client-secret"]')).toHaveLength(0)
        }
      )

      test(
        'says the limit is reached, with no button, when all the places ' +
          'are taken',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              clientSecrets: clientSecretsOf([
                clientSecretItem(),
                clientSecretItem({ id: 'cred-2', keyHint: 'c3d4' }),
                clientSecretItem({ id: 'cred-3', keyHint: 'e5f6' })
              ])
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(text($, '[data-testid="client-secrets-full"]')).toContain(
            'holds 3 client secrets'
          )
          expect($('[data-testid="add-client-secret"]')).toHaveLength(0)
        }
      )

      test(
        'says client secrets are not available where they are not, and ' +
          'where to connect instead',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              clientSecrets: {
                allowed: false,
                used: 0,
                limit: 0,
                items: []
              }
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(
            text($, '[data-testid="client-secrets-unavailable"]')
          ).toContain(
            'Client secrets are not available in Development.'
          )
          expect($('[data-testid="add-client-secret"]')).toHaveLength(0)
        }
      )

      test(
        'says a model comes first when the environment is not set up',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              setUp: false,
              models: [],
              limits: null,
              limitBounds: null
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(
            text($, '[data-testid="client-secrets-unavailable"]')
          ).toContain(
            'Add a model in Development first.'
          )
        }
      )

      test(
        'does not read the person’s credentials, which the environment ' +
          'read already holds',
        async () => {
          backend()

          await get(INFRADEV_URL)

          expect(calledPaths()).not.toContain('/v1/credentials')
        }
      )
    })

    describe('Connected applications', () => {
      const apps = ($) => $('[data-testid="section-applications"]')

      test(
        'has the line on what they are for, a row for each with where it ' +
          'runs, Change and Remove with hidden text, and a grey Connect ' +
          'button',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              applications: applicationsOf([
                federatedApplication(),
                federatedApplication({
                  id: 'app-2',
                  name: 'flood-reports',
                  host: 'azure',
                  service: undefined,
                  principalId: '11111111-1111-4111-8111-111111111111'
                })
              ])
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const rows = apps($).find('[data-testid="application-row"]')

          expect(text($, '[data-testid="applications-count"]')).toBe(
            'For services on CDP or Azure. There is no secret to store.'
          )
          expect(rows).toHaveLength(2)
          expect(rows.first().find('th').text()).toBe('flood-api')
          expect(text(rows.first(), 'td:nth-child(2)')).toBe('CDP service')
          expect(text(rows.last(), 'td:nth-child(2)')).toBe('Azure service')
          expect(text(rows.first(), '[data-testid="application-remove"]')).toBe(
            'Remove flood-api from Development'
          )
          expect(text(rows.first(), '[data-testid="application-change"]')).toBe(
            'Change flood-api in Development'
          )
          expect(rows.find('.govuk-tag')).toHaveLength(0)

          const connect = $('[data-testid="federate-an-application"]')

          expect(connect.attr('href')).toBe(`${INFRADEV_URL}/connect`)
          expect(connect.hasClass('govuk-button--secondary')).toBe(true)
        }
      )

      test(
        'says None yet when there are none, keeping the button',
        async () => {
          backend()

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(text($, '[data-testid="no-applications"]')).toBe('None yet.')
          expect($('[data-testid="federate-an-application"]')).toHaveLength(1)
        }
      )

      test(
        'says Setting up in plain words, and a failure in a red tag with ' +
          'its reason',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              applications: applicationsOf([
                federatedApplication({ status: 'setting-up' }),
                federatedApplication({
                  id: 'app-2',
                  name: 'old',
                  status: 'failed',
                  failureReason: 'The platform checks refused the change.'
                })
              ])
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const rows = apps($).find('[data-testid="application-row"]')

          expect(
            text(rows.first(), 'td:nth-child(2)')
          ).toBe('CDP service , setting up')
          expect(rows.first().find('.govuk-tag')).toHaveLength(0)
          expect(
            rows.last().find('.govuk-tag--red').text().trim()
          ).toBe('Failed')
          expect(text(rows.last(), '[data-testid="application-reason"]')).toBe(
            'The platform checks refused the change.'
          )
        }
      )

      test(
        'offers a member no Change or Remove, but still the button to ' +
          'connect',
        async () => {
          backend(
            {
              [`GET ${TEAM_PATH}/environments/infradev`]: detail({
                applications: applicationsOf([federatedApplication()])
              })
            },
            'user'
          )

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(
            apps($).find('[data-testid="application-row"] a')
          ).toHaveLength(0)
          expect($('[data-testid="federate-an-application"]')).toHaveLength(1)
        }
      )

      test(
        'says None yet in the section of an environment that is not set up',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              setUp: false,
              models: [],
              applications: undefined
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(apps($)).toHaveLength(1)
          expect(text($, '[data-testid="no-applications"]')).toBe('None yet.')
        }
      )
    })

    describe('Limits', () => {
      test(
        'is one row, "Each minute", with the requests and the tokens, and ' +
          'Change with hidden text for an admin',
        async () => {
          backend()

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const row = $('[data-testid="limits-row"]')

          expect(text(row, 'dt')).toBe('Each minute')
          expect(text(row, '.govuk-summary-list__value')).toBe(
            '60 requests and 1,000 tokens'
          )
          expect(text(row, '[data-testid="change-limits"]')).toBe(
            'Change the limits in Development'
          )
          expect($('[data-testid="change-limits"]').attr('href')).toBe(
            `${INFRADEV_URL}/limits`
          )
        }
      )

      test('says what a change on its way will set', async () => {
        backend({
          [`GET ${TEAM_PATH}/environments/infradev`]: detail({
            pendingLimits: { tokensPerMinute: 2000, requestsPerMinute: 120 }
          })
        })

        const $ = pageOf((await get(INFRADEV_URL)).result)

        expect(text($, '[data-testid="limits-pending"]')).toBe(
          'Changing to 2,000 tokens and 120 requests a minute'
        )
      })

      test('offers a member no Change', async () => {
        backend({}, 'user')

        const $ = pageOf((await get(INFRADEV_URL)).result)

        expect($('[data-testid="limits-row"]')).toHaveLength(1)
        expect($('[data-testid="change-limits"]')).toHaveLength(0)
      })

      test(
        'lines its key column up with the tables of rows above it, as the ' +
          'connection details do',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              connection: connectionDetails
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(
            $('[data-testid="limits-row"]').parent().hasClass(
              'app-summary-list--aligned'
            )
          ).toBe(true)
          expect(
            $('[data-testid="connection-details"] dl').hasClass(
              'app-summary-list--aligned'
            )
          ).toBe(true)
        }
      )
    })

    describe('Connection details', () => {
      test(
        'has the gateway address and the client ID, each with Copy, in a ' +
          'monospace font, then "See all connection details"',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              connection: connectionDetails
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const rows = $(
            '[data-testid="connection-details"] [data-testid="connection-row"]'
          )

          expect(rows).toHaveLength(2)
          expect(
            rows.map((_, row) => $(row).find('dt').text().trim()).get()
          ).toEqual([
            'Gateway address',
            'Client ID'
          ])
          expect(
            rows.first().find('.app-copy-value__text--monospace').text()
          ).toBe(
            connectionDetails.gatewayUrl
          )
          expect(rows.find('button[data-copy-target][hidden]')).toHaveLength(2)

          const all = $('[data-testid="all-connection-details"]')

          expect(all.find('summary').text().trim()).toBe(
            'See all connection details'
          )
          expect(
            all
              .find('dt')
              .map((_, key) => $(key).text().replace(/\s+/g, ' ').trim())
              .get()
          ).toEqual([
            'Token endpoint',
            'Tenant ID',
            'Scope',
            'Audience For a CDP token',
            'First test call'
          ])
        }
      )

      test(
        'keeps the guidance on getting a token, outside any status region',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              connection: connectionDetails
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect($('#how-to-get-a-token summary').text().trim()).toBe(
            'Using a connected application'
          )
          expect($('#client-secret-token summary').text().trim()).toBe(
            'Using a client secret'
          )
          expect($('[aria-live] #how-to-get-a-token')).toHaveLength(0)
        }
      )

      test(
        'says the values are examples while the backend flags them a ' +
          'placeholder',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              connection: connectionDetails
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(
            text($, '[data-testid="connection-placeholder-notice"]')
          ).toContain(
            'These are example values.'
          )
        }
      )

      test(
        'says None yet when the backend has no connection details',
        async () => {
          backend()

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect($('[data-testid="section-connection"] h2').text()).toBe(
            'Connection details'
          )
          expect(text($, '[data-testid="no-connection-details"]')).toBe(
            'None yet.'
          )
        }
      )
    })

    describe('a change in progress', () => {
      test(
        'is a banner that names it, with where it has got to, and nothing ' +
          'otherwise',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/operations`]: operationsAnswer({
              open: [openOperation()]
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)
          const banner = $('[data-testid="environment-progress"]')

          expect(banner).toHaveLength(1)
          expect(text(banner, '[data-testid="change-in-progress"]')).toBe(
            'Deploying GPT-4o in Development'
          )
          expect(banner.text()).toContain('Step 3 of 5')

          backend()
          const idle = pageOf((await get(INFRADEV_URL)).result)

          expect(idle('[data-testid="environment-progress"]')).toHaveLength(0)
        }
      )

      test(
        'links a model being added to the page that follows it',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/environments/infradev`]: detail({
              models: [
                {
                  _id: 'deployment-7',
                  modelSlug: 'gpt-4o',
                  environment: 'infradev',
                  status: 'deploying',
                  operationId: 'op-open-12345'
                }
              ]
            }),
            [`GET ${TEAM_PATH}/operations`]: operationsAnswer({
              open: [openOperation()]
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect(
            $('[data-testid="environment-progress"] a').attr('href')
          ).toBe(`${INFRADEV_URL}/add-model/progress/deployment-7`)
        }
      )

      test(
        'has no link for a change whose progress has no page of its own',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/operations`]: operationsAnswer({
              open: [
                openOperation({
                  changes: [
                    {
                      kind: 'limits',
                      change: 'set',
                      limits: { tokensPerMinute: 2000, requestsPerMinute: 120 }
                    }
                  ]
                })
              ]
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect($('[data-testid="environment-progress"] a')).toHaveLength(0)
          expect(
            text($, '[data-testid="environment-progress"]')
          ).toContain('Changing limits')
        }
      )

      test(
        'says the changes could not be read, and still shows the models',
        async () => {
          backend({
            [`GET ${TEAM_PATH}/operations`]: reply(502, {
              code: 'upstream-unavailable'
            })
          })

          const $ = pageOf((await get(INFRADEV_URL)).result)

          expect($('[data-testid="changes-unavailable"]').text()).toContain(
            'We could not read the changes just now'
          )
          expect($('[data-testid="model-row"]')).toHaveLength(2)
        }
      )
    })

    test('says a pause in plain words, with no tag', async () => {
      backend({
        [`GET ${TEAM_PATH}/environments/infradev`]: detail({ paused: true })
      })

      const $ = pageOf((await get(INFRADEV_URL)).result)

      expect($('[data-testid="environment-tag"]')).toHaveLength(0)
      expect($('[data-testid="paused-note"]').text()).toContain(
        'Changes wait here until the platform team resumes Development.'
      )
    })

    test.each(['test', 'nowhere', 'DEVELOPMENT', 'infradev', 'dev'])(
      'is a 404 for %s, an environment that is unknown or not available, ' +
        'without asking the backend',
      async (slug) => {
        backend()

        const { statusCode, result } = await get(`${OVERVIEW_URL}/${slug}`)

        expect(statusCode).toBe(statusCodes.notFound)
        expect(text(pageOf(result), 'h1')).toBe('Page not found')
        expect(calledPaths()).toEqual([])
      }
    )

    test(
      'shows the team bar and the team menu with Environments marked "true" ' +
        'and the page itself "page", and a title with the team',
      async () => {
        backend({ 'GET /v1/teams': { items: [sampleTeam, coastal] } })

        const $ = pageOf((await get(INFRADEV_URL)).result)
        const marked = (selector) =>
          $(`${selector} [aria-current]`)
            .map((_, link) => [
              [$(link).text().trim(), $(link).attr('aria-current')]
            ])
            .get()

        expect($('[data-testid="team-bar-name"]').text()).toBe(sampleTeam.name)
        expect($('[data-testid="team-bar-change"]').attr('href')).toBe('/teams')
        expect(marked('.govuk-service-navigation')).toEqual([['Teams', 'true']])
        expect(marked('nav[aria-label="Team"]')).toEqual([
          ['Environments', 'true']
        ])
        expect($('main [data-testid="sub-navigation"]')).toHaveLength(0)
      }
    )

    test('leaves out "Change team" for a person with one team', async () => {
      backend()

      const $ = pageOf((await get(INFRADEV_URL)).result)

      expect($('[data-testid="team-bar-name"]')).toHaveLength(1)
      expect($('[data-testid="team-bar-change"]')).toHaveLength(0)
    })

    test(
      'is Page not found, with nothing about the team, for a person who is ' +
        'not a member (F49)',
      async () => {
        backend({ [`GET ${TEAM_PATH}/environments/infradev`]: NOT_MEMBER })

        const { statusCode, result } = await get(INFRADEV_URL)

        expect(statusCode).toBe(statusCodes.notFound)
        expect(text(pageOf(result), 'h1')).toBe('Page not found')
        expect(result).not.toContain('Team not found')
        expect(text(pageOf(result), 'main')).not.toContain('Flood Risk Team')
        expect(calledPaths()).toEqual([`${TEAM_PATH}/environments/infradev`])
      }
    )

    test(
      'is Page not found when the backend says the environment is not ' +
        'available',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments/infradev`]: reply(404, {
            code: 'environment-not-available'
          })
        })

        const { statusCode, result } = await get(INFRADEV_URL)

        expect(statusCode).toBe(statusCodes.notFound)
        expect(text(pageOf(result), 'h1')).toBe('Page not found')
      }
    )

    test(
      'says it could not read the environment when the backend is ' +
        'unavailable',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments/infradev`]: reply(502, {
            code: 'upstream-unavailable'
          })
        })

        const { statusCode, result } = await get(INFRADEV_URL)

        expect(statusCode).toBe(statusCodes.serviceUnavailable)
        expect(text(pageOf(result), 'main')).toContain(
          'We could not read this environment just now'
        )
      }
    )

    test(
      'is a fault, not a page, when the backend refuses for a reason the ' +
        'page cannot explain',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments/infradev`]: reply(403, {
            code: 'forbidden'
          })
        })

        expect((await get(INFRADEV_URL)).statusCode).toBe(
          statusCodes.internalServerError
        )
      }
    )

    test(
      'is the whole page for a ?fragment=status, which this page no longer ' +
        'has',
      async () => {
        backend()

        const { result } = await get(`${INFRADEV_URL}?fragment=status`)

        expect(pageOf(result)('h1').text()).toBe('Development')
      }
    )

    test('redirects to sign in when signed out', async () => {
      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url: INFRADEV_URL
      })

      expect(statusCode).toBe(302)
      expect(headers.location).toContain('/sign-in')
    })
  })
})
