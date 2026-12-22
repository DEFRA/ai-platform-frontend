import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi, reply } from '../../../../fixtures/api-mock.js'
import {
  INFRADEV_URL,
  QA_URL,
  TEAM_PATH,
  applicationsOf,
  detail,
  environmentsRead,
  federatedApplication,
  operationsAnswer,
  summary
} from '../../../../fixtures/environments-helpers.js'
import {
  CONNECT_URL,
  FEDERATIONS_PATH,
  PRINCIPAL_ID,
  dryRun,
  queued
} from '../../../../fixtures/federation-helpers.js'
import {
  signInViaOidc,
  mergeCookies,
  cookieHeader
} from '../../../../fixtures/oidc-session-helpers.js'
import { expectTeamBar } from '../../../../fixtures/team-bar-helpers.js'
import {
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

const SERVICE_URL = `${CONNECT_URL}/service`
const PRINCIPAL_URL = `${CONNECT_URL}/principal-id`
const NAME_URL = `${CONNECT_URL}/name`
const ENVIRONMENTS_URL = `${CONNECT_URL}/environments`
const CHECK_URL = `${CONNECT_URL}/check`
const PROGRESS_URL = `${CONNECT_URL}/progress/a-journey`
const DONE_URL = `${CONNECT_URL}/done?id=3f2c1b7e-5d1a-4c7e-9a52-0d7c6b8e4f10`
const CHANGE_URL = `${INFRADEV_URL}/applications/app-1/change`
// Where a connection just made leads: its own page, by an id of its own.
const PROGRESS_PAGE = new RegExp(`^${CONNECT_URL}/progress/[0-9a-f-]{36}$`)
const CHECK_PATH = `${FEDERATIONS_PATH}/check`
const TITLE_SUFFIX = ', Flood Risk Team | AI Platform Portal'
// The address of each step of the journey, as `[method, url, payload]`.
const STEPS = [
  ['GET', CONNECT_URL, undefined],
  ['GET', SERVICE_URL, undefined],
  ['GET', PRINCIPAL_URL, undefined],
  ['GET', NAME_URL, undefined],
  ['GET', ENVIRONMENTS_URL, undefined],
  ['GET', CHECK_URL, undefined],
  ['GET', PROGRESS_URL, undefined],
  ['GET', DONE_URL, undefined],
  ['POST', CONNECT_URL, { host: 'cdp' }],
  ['POST', SERVICE_URL, { service: 'flood-api' }],
  ['POST', PRINCIPAL_URL, { principalId: PRINCIPAL_ID }],
  ['POST', NAME_URL, { name: 'flood-reports' }],
  ['POST', ENVIRONMENTS_URL, { environments: ['infradev'] }],
  ['POST', CHECK_URL, { key: 'k' }],
  // An answer that fails validation is still the same page.
  ['POST', CONNECT_URL, {}],
  ['POST', SERVICE_URL, { service: '' }],
  ['POST', PRINCIPAL_URL, { principalId: '' }],
  ['POST', NAME_URL, { name: '' }],
  ['POST', ENVIRONMENTS_URL, {}],
  ['POST', CHECK_URL, { key: ['a', 'b'] }]
]
// Slugs that are not an available environment: one that names no slot, a
// slot this instance does not offer, a registry code, and one that needs
// encoding.
const UNAVAILABLE_SLUGS = ['nowhere', 'pre-production', 'infradev', 'a%2Fb%3Fc']
const UNAVAILABLE_STEPS = UNAVAILABLE_SLUGS.flatMap((slug) =>
  STEPS.map(([method, url, payload]) => [
    method,
    url.replace('/development/', `/${slug}/`),
    payload
  ])
)

function text ($, selector) {
  return $(selector).text().replace(/\s+/g, ' ').trim()
}

function checkedValues ($) {
  return $('input[name="environments"][checked]')
    .map((_, el) => $(el).val())
    .get()
}

function offeredValues ($) {
  return $('input[name="environments"]')
    .map((_, el) => $(el).val())
    .get()
}

describe('connecting an application', () => {
  let server
  let cookies
  const configured = config.get('teamEnvironments')

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    config.set('teamEnvironments', configured)
    await server.stop({ timeout: 0 })
  })

  beforeEach(async () => {
    fetchMock.resetMocks()
    config.set('teamEnvironments', ['infradev', 'qa'])
    cookies = await signInViaOidc(server, fetchMock)
  })

  function backend ({ role = 'admin', ...routes } = {}) {
    mockApi(fetchMock, {
      'GET /v1/teams': { items: [sampleTeam] },
      'GET /v1/models': { items: [sampleModel] },
      'GET /v1/credentials': { items: [] },
      [`GET ${TEAM_PATH}`]: teamWithMembers(role),
      [`GET ${TEAM_PATH}/environments`]: environmentsRead([
        summary(),
        summary({ environment: 'qa' })
      ]),
      [`GET ${TEAM_PATH}/environments/infradev`]: detail(),
      [`GET ${TEAM_PATH}/operations`]: operationsAnswer(),
      [`POST ${CHECK_PATH}`]: dryRun(),
      [`POST ${FEDERATIONS_PATH}`]: queued(),
      ...routes
    })
  }

  async function get (url) {
    const response = await server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(cookies) }
    })

    cookies = mergeCookies(cookies, response)

    return { response, $: load(response.result ?? '') }
  }

  async function post (url, payload = {}) {
    const response = await server.inject({
      method: 'POST',
      url,
      headers: { cookie: cookieHeader(cookies) },
      payload: { crumb: cookies.crumb, ...payload }
    })

    cookies = mergeCookies(cookies, response)

    return { response, $: load(response.result ?? '') }
  }

  // The journey as far as the environments question, which comes straight
  // after where the application runs.
  async function toCdpEnvironments (start = CONNECT_URL) {
    return post(start, { host: 'cdp' })
  }

  // The journey through where it runs, the environments (both by default) and
  // the CDP service, which is the dry run's first sight of the name.
  async function toCdpService (
    service = 'flood-api',
    environments = ['infradev', 'qa']
  ) {
    await toCdpEnvironments()
    await post(ENVIRONMENTS_URL, { environments })

    return post(SERVICE_URL, { service })
  }

  async function toAzureName (
    name = 'flood-reports',
    environments = ['infradev', 'qa']
  ) {
    await post(CONNECT_URL, { host: 'azure' })
    await post(ENVIRONMENTS_URL, { environments })
    await post(PRINCIPAL_URL, { principalId: PRINCIPAL_ID })

    return post(NAME_URL, { name })
  }

  function calls (method, path) {
    return fetchMock.mock.calls.filter(
      ([url, init]) => init?.method === method && new URL(url).pathname === path
    )
  }

  function teamCalls () {
    return fetchMock.mock.calls.filter(([url]) =>
      new URL(url).pathname.startsWith('/v1/teams/')
    )
  }

  function bodyOf ([, init]) {
    return JSON.parse(init.body)
  }

  function keyOfCall (call) {
    return call[1].headers['idempotency-key']
  }

  describe('where the code runs', () => {
    test(
      'asks one question, on CDP or on Azure, with the environment as its ' +
        'caption and a Back link to the environment',
      async () => {
        backend()

        const { response, $ } = await get(CONNECT_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, '[data-testid="app-heading-caption"]')).toBe(
          'Development'
        )
        expect(text($, 'legend h1')).toBe('Where will your code run?')
        expect(text($, 'title')).toBe(
          `Where will your code run?${TITLE_SUFFIX}`
        )
        expectTeamBar($)
        expect(
          $('input[name="host"]')
            .map((_, el) => $(el).val())
            .get()
        ).toEqual(['cdp', 'azure'])
        expect(
          $('.govuk-radios__label')
            .map((_, el) => text($, el))
            .get()
        ).toEqual([
          'A service on the Core Delivery Platform (CDP)',
          'An Azure service'
        ])
        expect(
          $('.govuk-radios__hint')
            .map((_, el) => text($, el))
            .get()
        ).toEqual([
          'For example, flood-risk-api',
          'It must have a managed identity'
        ])
        expect(text($, 'main form button')).toBe('Continue')
        expect($('a.govuk-back-link').attr('href')).toBe(INFRADEV_URL)
        expect($('main form input[name="crumb"]')).toHaveLength(1)
      }
    )

    test('is one half of the page wide', async () => {
      backend()

      const { $ } = await get(CONNECT_URL)

      expect($('main .govuk-grid-column-one-half')).toHaveLength(1)
      expect($('main .govuk-grid-column-two-thirds')).toHaveLength(0)
    })

    test('names the environment of the address, and its page', async () => {
      backend()

      const { $ } = await get(`${QA_URL}/connect`)

      expect(text($, '[data-testid="app-heading-caption"]')).toBe('Test')
      expect($('a.govuk-back-link').attr('href')).toBe(QA_URL)
    })

    test(
      'shows an error summary linked to the radios when nothing is chosen',
      async () => {
        backend()

        const { response, $ } = await post(CONNECT_URL, {})

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, 'title')).toBe(
          `Error: Where will your code run?${TITLE_SUFFIX}`
        )
        expect(text($, '.govuk-error-summary')).toContain(
          'Select where your code will run'
        )
        expect($('.govuk-error-summary a').attr('href')).toBe('#host')
        expect(text($, '#host-error')).toContain(
          'Select where your code will run'
        )
        expectTeamBar($)
      }
    )

    test.each(['cdp', 'azure'])(
      'goes on to ask which environments, whichever way the %s ' +
        'application runs, when the team has more than one',
      async (host) => {
        backend()

        const { response } = await post(CONNECT_URL, { host })

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(ENVIRONMENTS_URL)
      }
    )

    test('lets any member of the team connect an application', async () => {
      backend({ role: 'user' })

      expect((await get(CONNECT_URL)).response.statusCode).toBe(
        statusCodes.ok
      )
    })

    test(
      'is a 404 with nothing about the team for a person who is not a ' +
        'member',
      async () => {
        backend({
          [`GET ${TEAM_PATH}`]: reply(404, {
            code: 'error',
            message: 'Not found'
          })
        })

        const { response, $ } = await get(CONNECT_URL)

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(text($, 'h1')).toBe('Page not found')
      }
    )

    test('says it is unavailable when the backend fails', async () => {
      backend({
        [`GET ${TEAM_PATH}`]: reply(502, { code: 'upstream-unavailable' })
      })

      const { response, $ } = await get(CONNECT_URL)

      expect(response.statusCode).toBe(statusCodes.serviceUnavailable)
      expect(text($, 'h1')).toBe('Applications are not available just now')
    })

    test(
      'keeps what was answered when the same answer is given again',
      async () => {
        backend()

        await toCdpService('flood-api')
        const { response } = await post(CONNECT_URL, { host: 'cdp' })
        const { $ } = await get(SERVICE_URL)

        expect(response.headers.location).toBe(ENVIRONMENTS_URL)
        expect($('#service').attr('value')).toBe('flood-api')
      }
    )

    test(
      'starts the other host’s questions afresh when the answer changes',
      async () => {
        backend()

        await toCdpService('flood-api')
        await post(CONNECT_URL, { host: 'azure' })
        const { response } = await get(SERVICE_URL)

        expect(response.headers.location).toBe(CONNECT_URL)
      }
    )

    test(
      'goes straight back to the check page when it was opened from there ' +
        'and the answer is the same',
      async () => {
        backend()
        await toCdpService('flood-api')

        const { response } = await post(`${CONNECT_URL}?change=check`, {
          host: 'cdp'
        })

        expect(response.headers.location).toBe(CHECK_URL)
      }
    )
  })

  describe('the environment of the address', () => {
    test.each(UNAVAILABLE_STEPS)(
      'is Page not found, with no backend call about the team, for %s %s %j',
      async (method, url, payload) => {
        backend()

        const { response, $ } = await (method === 'GET'
          ? get(url)
          : post(url, payload))

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(text($, 'h1')).toBe('Page not found')
        expect(teamCalls()).toHaveLength(0)
      }
    )

    test(
      'encodes a team slug that needs it on the path of the backend call',
      async () => {
        backend({
          'GET /v1/teams/a%2Fb%3Fc': reply(404, {
            code: 'error',
            message: 'Not found'
          })
        })

        const { response } = await get(
          '/teams/a%2Fb%3Fc/environments/development/connect'
        )

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(calls('GET', '/v1/teams/a%2Fb%3Fc')).toHaveLength(1)
        expect(calls('GET', '/v1/teams/a/b')).toHaveLength(0)
      }
    )
  })

  describe('the CDP service name', () => {
    test(
      'sends a person with no journey back to the first question',
      async () => {
        backend()

        const { response } = await get(SERVICE_URL)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(CONNECT_URL)
      }
    )

    test(
      'asks what the CDP service is called, with the rule in the hint, in ' +
        'a field 20 characters wide that does not change the case',
      async () => {
        backend()
        await toCdpEnvironments()

        const { response, $ } = await get(SERVICE_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, 'h1 label')).toBe('What is your CDP service called?')
        expect(text($, 'title')).toBe(
          `What is your CDP service called?${TITLE_SUFFIX}`
        )
        expect(text($, '[data-testid="app-heading-caption"]')).toBe(
          'Development'
        )
        expect(text($, '#service-hint')).toBe(
          'As it appears in the CDP portal, for example flood-risk-api.'
        )
        expect($('#service').hasClass('govuk-input--width-20')).toBe(true)
        expect($('#service').attr('autocapitalize')).toBe('none')
        expect($('#service').attr('spellcheck')).toBe('false')
        expect($('#service').attr('autocomplete')).toBe('off')
        expect($('main .govuk-grid-column-one-half')).toHaveLength(1)
        expect($('a.govuk-back-link').attr('href')).toBe(ENVIRONMENTS_URL)
        expectTeamBar($)
      }
    )

    test(
      'is not for a person who said the application runs on Azure',
      async () => {
        backend()
        await post(CONNECT_URL, { host: 'azure' })

        const { response } = await get(SERVICE_URL)

        expect(response.headers.location).toBe(CONNECT_URL)
      }
    )

    test.each([
      ['', 'Enter the name of your CDP service'],
      [
        'Flood API',
        'The CDP service name must use only lower-case letters, ' +
          'numbers and single hyphens'
      ],
      [
        'flood--api',
        'The CDP service name must use only lower-case letters, ' +
          'numbers and single hyphens'
      ],
      ['x'.repeat(33), 'The CDP service name must be 32 characters or fewer']
    ])(
      'refuses “%s” with an error summary and an inline error, keeping ' +
        'what was typed',
      async (service, message) => {
        backend()
        await post(CONNECT_URL, { host: 'cdp' })

        const { response, $ } = await post(SERVICE_URL, { service })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, 'title')).toBe(
          `Error: What is your CDP service called?${TITLE_SUFFIX}`
        )
        expect(text($, '.govuk-error-summary')).toContain(message)
        expect($('.govuk-error-summary a').attr('href')).toBe('#service')
        expect(text($, '#service-error')).toContain(message)
        expect($('#service').attr('value')).toBe(service)
      }
    )

    test(
      'goes on to the check with a valid name, the environments having ' +
        'been chosen already',
      async () => {
        backend()
        await toCdpEnvironments()
        await post(ENVIRONMENTS_URL, { environments: ['infradev', 'qa'] })

        const { response } = await post(SERVICE_URL, { service: 'flood-api' })

        expect(response.headers.location).toBe(CHECK_URL)
      }
    )

    test(
      'goes straight back to the check page when it was opened from there',
      async () => {
        backend()
        await toCdpService('flood-api')

        const { response } = await post(`${SERVICE_URL}?change=check`, {
          service: 'flood-api-v2'
        })

        expect(response.headers.location).toBe(CHECK_URL)
      }
    )
  })

  describe('the Azure application', () => {
    test(
      'asks for the managed identity’s principal ID, then a name for the ' +
        'application',
      async () => {
        backend()
        await post(CONNECT_URL, { host: 'azure' })

        const principal = await get(PRINCIPAL_URL)

        expectTeamBar(principal.$)
        expect(text(principal.$, 'h1 label')).toBe(
          'What is the managed identity’s principal ID?'
        )
        expect(text(principal.$, '#principalId-hint')).toContain(
          'A system-assigned identity cannot be used.'
        )
        expect(
          text(principal.$, '[data-testid="app-heading-caption"]')
        ).toBe('Development')

        const saved = await post(PRINCIPAL_URL, { principalId: PRINCIPAL_ID })

        expect(saved.response.headers.location).toBe(NAME_URL)

        const name = await get(NAME_URL)

        expect(text(name.$, 'h1 label')).toBe(
          'What do you want to call this application?'
        )
        expect(name.$('main .govuk-grid-column-one-half')).toHaveLength(1)
        expect(name.$('a.govuk-back-link').attr('href')).toBe(PRINCIPAL_URL)
      }
    )

    test('refuses a principal ID that is not a GUID', async () => {
      backend()
      await post(CONNECT_URL, { host: 'azure' })

      const { response, $ } = await post(PRINCIPAL_URL, {
        principalId: 'not-a-guid'
      })

      expect(response.statusCode).toBe(statusCodes.badRequest)
      expect(text($, 'title')).toMatch(/^Error: /)
      expect(text($, '#principalId-error')).toContain(
        'The principal ID must be a GUID'
      )
      expect($('#principalId').attr('value')).toBe('not-a-guid')
    })

    test(
      'refuses a name that is not lower-case letters, numbers and hyphens',
      async () => {
        backend()
        await post(CONNECT_URL, { host: 'azure' })
        await post(PRINCIPAL_URL, { principalId: PRINCIPAL_ID })

        const { response, $ } = await post(NAME_URL, { name: 'Flood Reports' })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect($('.govuk-error-summary a').attr('href')).toBe('#name')
      }
    )

    test(
      'goes on to the check after the name, the environments having been ' +
        'chosen already',
      async () => {
        backend()

        const { response } = await toAzureName()

        expect(response.headers.location).toBe(CHECK_URL)
      }
    )
  })

  describe('which environments, when the team has more than one', () => {
    test(
      'asks the backend’s dry run about every available environment, ' +
        'once the application is named',
      async () => {
        backend()
        await toCdpService('flood-api')

        await get(ENVIRONMENTS_URL)

        expect(calls('POST', CHECK_PATH)).toHaveLength(1)
        expect(bodyOf(calls('POST', CHECK_PATH)[0])).toEqual({
          host: 'cdp',
          service: 'flood-api',
          environments: ['infradev', 'qa']
        })
      }
    )

    test(
      'asks nothing of the dry run before the application is named, only ' +
        'what the team’s environments hold',
      async () => {
        backend()
        await toCdpEnvironments()

        const { response } = await get(ENVIRONMENTS_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(calls('POST', CHECK_PATH)).toHaveLength(0)
        expect(calls('GET', `${TEAM_PATH}/environments`)).toHaveLength(1)
      }
    )

    test(
      'sends a person with no journey back to the first question',
      async () => {
        backend()

        const { response } = await get(ENVIRONMENTS_URL)

        expect(response.headers.location).toBe(CONNECT_URL)
        expect(calls('POST', CHECK_PATH)).toHaveLength(0)
      }
    )

    test(
      'lists the environments with room as checkboxes, each saying which ' +
        'CDP environment it trusts, and ticks the one the journey is in',
      async () => {
        backend()
        await toCdpEnvironments()

        const { response, $ } = await get(ENVIRONMENTS_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expectTeamBar($)
        expect(text($, 'legend h1')).toBe(
          'Which environments should trust your application?'
        )
        expect(offeredValues($)).toEqual(['infradev', 'qa'])
        expect(checkedValues($)).toEqual(['infradev'])
        expect(text($, '#environments-item-hint')).toBe(
          'Trusts your application in CDP’s dev environment'
        )
        expect(text($, '#environments-2-item-hint')).toBe(
          'Trusts your application in CDP’s test environment'
        )
        expect(text($, '#environments-hint')).toBe(
          'Only environments your team has set up, with room for ' +
            'another application, are listed.'
        )
        expect($('main .govuk-grid-column-one-half')).toHaveLength(1)
        expect($('a.govuk-back-link').attr('href')).toBe(CONNECT_URL)
      }
    )

    test(
      'ticks the environment of the address the journey started from',
      async () => {
        backend()
        await toCdpEnvironments(`${QA_URL}/connect`)

        const { $ } = await get(`${QA_URL}/connect/environments`)

        expect(checkedValues($)).toEqual(['qa'])
        expect($('a.govuk-back-link').attr('href')).toBe(`${QA_URL}/connect`)
      }
    )

    test(
      'does not list an environment whose registration is full or that is ' +
        'not set up',
      async () => {
        config.set('teamEnvironments', ['infradev', 'qa', 'preprod'])
        backend({
          [`GET ${TEAM_PATH}/environments`]: environmentsRead([
            summary(),
            summary({
              environment: 'qa',
              applications: { used: 20, limit: 20 }
            }),
            summary({ environment: 'preprod', setUp: false })
          ])
        })
        await toCdpEnvironments()

        const { response, $ } = await get(ENVIRONMENTS_URL)

        // Only Infradev is left offered, and it is still asked.
        expect(response.statusCode).toBe(statusCodes.ok)
        expect(offeredValues($)).toEqual(['infradev'])
      }
    )

    test(
      'lists the environments left when some are full, and not the full ' +
        'one',
      async () => {
        config.set('teamEnvironments', ['infradev', 'qa', 'preprod'])
        backend({
          [`GET ${TEAM_PATH}/environments`]: environmentsRead([
            summary(),
            summary({
              environment: 'qa',
              applications: { used: 20, limit: 20 }
            }),
            summary({ environment: 'preprod' })
          ])
        })
        await toCdpEnvironments()

        const { $ } = await get(ENVIRONMENTS_URL)

        expect(offeredValues($)).toEqual(['infradev', 'preprod'])
        expect(text($, '#environments-hint')).toContain(
          'room for another application'
        )
      }
    )

    test(
      'does not list an environment this instance does not offer, though ' +
        'the team could use it elsewhere',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments`]: environmentsRead([
            summary(),
            summary({ environment: 'qa' }),
            summary({ environment: 'prod' })
          ])
        })
        await toCdpEnvironments()

        const { $ } = await get(ENVIRONMENTS_URL)

        expect(offeredValues($)).toEqual(['infradev', 'qa'])
      }
    )

    test(
      'still asks the question when only one environment has room, so ' +
        'people see where the credential will go',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments`]: environmentsRead([
            summary(),
            summary({
              environment: 'qa',
              applications: { used: 20, limit: 20 }
            })
          ])
        })
        await toCdpEnvironments()

        const { response, $ } = await get(ENVIRONMENTS_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(offeredValues($)).toEqual(['infradev'])
        expect(checkedValues($)).toEqual(['infradev'])

        await post(ENVIRONMENTS_URL, { environments: ['infradev'] })
        await post(SERVICE_URL, { service: 'flood-api' })
        const check = await get(CHECK_URL)

        expect(check.$('#change-environments')).toHaveLength(1)
        expect(check.$('a.govuk-back-link').attr('href')).toBe(SERVICE_URL)
      }
    )

    test(
      'goes on to the question of the host the application runs on, once ' +
        'environments are chosen',
      async () => {
        backend()
        await toCdpEnvironments()
        const cdp = await post(ENVIRONMENTS_URL, { environments: ['qa'] })

        await post(CONNECT_URL, { host: 'azure' })
        const azure = await post(ENVIRONMENTS_URL, {
          environments: ['infradev', 'qa']
        })

        expect(cdp.response.headers.location).toBe(SERVICE_URL)
        expect(azure.response.headers.location).toBe(PRINCIPAL_URL)
      }
    )

    test(
      'says it cannot read the environments just now when the backend ' +
        'fails before the application is named',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments`]: reply(502, {
            code: 'upstream-unavailable'
          })
        })
        await toCdpEnvironments()

        const { response, $ } = await get(ENVIRONMENTS_URL)

        expect(response.statusCode).toBe(statusCodes.serviceUnavailable)
        expect(text($, 'h1')).toBe('Applications are not available just now')
      }
    )

    test(
      'refuses, before the application is named, an environment the team ' +
        'does not have room in',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments`]: environmentsRead([
            summary(),
            summary({ environment: 'qa' }),
            summary({
              environment: 'preprod',
              applications: { used: 20, limit: 20 }
            })
          ])
        })
        await toCdpEnvironments()

        const { response, $ } = await post(ENVIRONMENTS_URL, {
          environments: ['preprod']
        })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '.govuk-error-summary')).toContain(
          'Select environments'
        )
      }
    )

    test(
      'says why when the only environment with room refuses the ' +
        'application, naming it and never another team',
      async () => {
        backend({
          [`POST ${CHECK_PATH}`]: dryRun({
            qa: 'federation-limit-reached',
            infradev: 'federation-trusted-elsewhere'
          })
        })
        await toCdpService('flood-api')

        const { response, $ } = await get(ENVIRONMENTS_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, '.govuk-error-summary')).toContain(
          'Development: another team already uses flood-api there'
        )
        expect($('.govuk-error-summary a').attr('href')).toBe('#environments')
      }
    )

    test(
      'says there is nowhere to connect it when no environment has room',
      async () => {
        backend({
          [`POST ${CHECK_PATH}`]: dryRun({
            infradev: 'federation-limit-reached',
            qa: 'environment-not-set-up'
          })
        })
        await toCdpService('flood-api')

        const { response, $ } = await get(ENVIRONMENTS_URL)

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text($, 'h1')).toBe(
          'flood-api cannot get a connected application anywhere just now'
        )
      }
    )

    test('asks for at least one environment', async () => {
      backend()
      await toCdpService('flood-api')

      const { response, $ } = await post(ENVIRONMENTS_URL, {})

      expect(response.statusCode).toBe(statusCodes.badRequest)
      expect(text($, 'title')).toMatch(/^Error: /)
      expect(text($, '.govuk-error-summary')).toContain(
        'Select at least one environment'
      )
      expect(text($, '#environments-error')).toContain(
        'Select at least one environment'
      )
    })

    test(
      'refuses an environment that is not an environment code, linking to ' +
        'the first checkbox',
      async () => {
        backend()
        await toCdpService('flood-api')

        const { response, $ } = await post(ENVIRONMENTS_URL, {
          environments: ['Not An Environment']
        })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect($('.govuk-error-summary a').attr('href')).toBe('#environments')
        expect(text($, '#environments-error')).toContain(
          'Select environments'
        )
      }
    )

    test('refuses an environment the page did not offer', async () => {
      backend()
      await toCdpService('flood-api')

      const { response, $ } = await post(ENVIRONMENTS_URL, {
        environments: ['prod']
      })

      expect(response.statusCode).toBe(statusCodes.badRequest)
      expect(text($, '.govuk-error-summary')).toContain(
        'Select environments'
      )
    })

    test.each([
      [
        'federation-exists',
        'Test: your team already has a connected application for ' +
          'flood-api there'
      ],
      [
        'federation-trusted-elsewhere',
        'Test: another team already uses flood-api there'
      ]
    ])(
      'refuses an environment where %s, naming the environment, with ' +
        'nothing queued',
      async (code, message) => {
        backend({ [`POST ${CHECK_PATH}`]: dryRun({ qa: code }) })
        await toCdpService('flood-api')

        const { response, $ } = await post(ENVIRONMENTS_URL, {
          environments: ['infradev', 'qa']
        })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '.govuk-error-summary')).toContain(message)
        expect(text($, '#environments-error')).toContain(message)
        expect(checkedValues($)).toContain('infradev')
        expect(calls('POST', FEDERATIONS_PATH)).toHaveLength(0)
      }
    )

    test('keeps the choice and goes on to check it', async () => {
      backend()
      await toCdpService('flood-api')

      const { response } = await post(ENVIRONMENTS_URL, {
        environments: ['infradev', 'qa']
      })
      const { $ } = await get(ENVIRONMENTS_URL)

      expect(response.headers.location).toBe(CHECK_URL)
      expect(checkedValues($)).toEqual(['infradev', 'qa'])
    })

    test('says it cannot check just now when the backend fails', async () => {
      backend({
        [`POST ${CHECK_PATH}`]: reply(502, { code: 'upstream-unavailable' })
      })
      await toCdpService('flood-api')

      const { response, $ } = await get(ENVIRONMENTS_URL)

      expect(response.statusCode).toBe(statusCodes.serviceUnavailable)
      expect(text($, 'h1')).toBe('Applications are not available just now')
    })
  })

  describe('when the team has one environment', () => {
    beforeEach(() => {
      config.set('teamEnvironments', ['infradev'])
    })

    test.each([
      ['cdp', SERVICE_URL],
      ['azure', PRINCIPAL_URL]
    ])(
      'does not ask which environments: the %s application’s own ' +
        'question comes straight after where it runs',
      async (host, next) => {
        backend()

        const { response } = await post(CONNECT_URL, { host })

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(next)
      }
    )

    test('goes back from the CDP service to where it runs', async () => {
      backend()
      await post(CONNECT_URL, { host: 'cdp' })

      const { response, $ } = await get(SERVICE_URL)

      expect(response.statusCode).toBe(statusCodes.ok)
      expect($('a.govuk-back-link').attr('href')).toBe(CONNECT_URL)
    })

    test('goes back from the principal ID to where it runs', async () => {
      backend()
      await post(CONNECT_URL, { host: 'azure' })

      const { $ } = await get(PRINCIPAL_URL)

      expect($('a.govuk-back-link').attr('href')).toBe(CONNECT_URL)
    })

    test(
      'sends a person who opens the environments question on to the ' +
        'application’s own question, as there is nothing to choose',
      async () => {
        backend()
        await post(CONNECT_URL, { host: 'cdp' })

        const { response } = await get(ENVIRONMENTS_URL)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(SERVICE_URL)
      }
    )

    test(
      'still says it cannot connect when the one environment has its ' +
        'credentials disabled, before asking for a service',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments`]: environmentsRead([
            summary({ credentialsDisabled: true })
          ])
        })

        const { response, $ } = await post(CONNECT_URL, { host: 'cdp' })

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text($, 'h1')).toBe('Credentials are disabled')
        expect(response.headers.location).toBeUndefined()
      }
    )

    test(
      'still says so when the one environment is not set up with room for ' +
        'another application',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments`]: environmentsRead([
            summary({ applications: { used: 20, limit: 20 } })
          ])
        })

        const { response, $ } = await post(CONNECT_URL, { host: 'azure' })

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text($, 'h1')).toContain('cannot get a connected application')
      }
    )

    test(
      'says on the check page, where the service can be changed, that the ' +
        'one environment refuses the application',
      async () => {
        backend({
          [`POST ${CHECK_PATH}`]: dryRun({ infradev: 'federation-exists' })
        })
        await post(CONNECT_URL, { host: 'cdp' })
        await post(SERVICE_URL, { service: 'flood-api' })

        const { response, $ } = await get(CHECK_URL)

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text($, 'h1')).toBe('Check your answers')
        expect(text($, 'title')).toContain('Error: Check your answers')
        expect(text($, '.govuk-error-summary')).toContain(
          'Development: your team already has a connected application for ' +
            'flood-api there'
        )
        expect($('#change-service')).toHaveLength(1)
        expect($('input[name="environments"]')).toHaveLength(0)
      }
    )

    test(
      'says on the check page when the backend refuses the one environment ' +
        'on confirming',
      async () => {
        backend({
          [`POST ${FEDERATIONS_PATH}`]: reply(409, {
            statusCode: 409,
            code: 'federation-refused',
            message: 'Refused',
            environments: [
              { environment: 'infradev', code: 'federation-trusted-elsewhere' }
            ]
          })
        })
        await post(CONNECT_URL, { host: 'cdp' })
        await post(SERVICE_URL, { service: 'flood-api' })
        const { $ } = await get(CHECK_URL)

        const { response, $: refused } = await post(CHECK_URL, {
          key: $('input[name="key"]').attr('value')
        })

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text(refused, 'h1')).toBe('Check your answers')
        expect(text(refused, '.govuk-error-summary')).toContain(
          'Development: another team already uses flood-api there'
        )
      }
    )

    test(
      'checks the answers with the environment of the address, which it ' +
        'does not offer to change',
      async () => {
        backend()
        await post(CONNECT_URL, { host: 'cdp' })
        await post(SERVICE_URL, { service: 'flood-api' })

        const { response, $ } = await get(CHECK_URL)
        const rows = $('.govuk-summary-list__row')

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(
          rows
            .map((_, el) => text($, $(el).find('dt')))
            .get()
        ).toEqual(['Runs on', 'Service', 'Environment'])
        expect(text($, rows.eq(2).find('dd').first())).toBe('Development')
        expect(rows.eq(2).find('a')).toHaveLength(0)
        expect($('#change-environments')).toHaveLength(0)
        expect($('a.govuk-back-link').attr('href')).toBe(SERVICE_URL)
      }
    )

    test(
      'connects the application in the environment of the address, with ' +
        'the key shown',
      async () => {
        backend()
        await post(CONNECT_URL, { host: 'cdp' })
        await post(SERVICE_URL, { service: 'flood-api' })
        const { $ } = await get(CHECK_URL)
        const key = $('input[name="key"]').attr('value')

        const { response } = await post(CHECK_URL, { key })
        const [call] = calls('POST', FEDERATIONS_PATH)

        expect(response.headers.location).toMatch(PROGRESS_PAGE)
        expect(bodyOf(call)).toEqual({
          host: 'cdp',
          service: 'flood-api',
          environments: ['infradev']
        })
        expect(keyOfCall(call)).toBe(key)
      }
    )

    test(
      'connects an Azure application in the environment of the address',
      async () => {
        backend()
        await post(CONNECT_URL, { host: 'azure' })
        await post(PRINCIPAL_URL, { principalId: PRINCIPAL_ID })
        await post(NAME_URL, { name: 'flood-reports' })
        const { $ } = await get(CHECK_URL)

        await post(CHECK_URL, { key: $('input[name="key"]').attr('value') })

        expect(bodyOf(calls('POST', FEDERATIONS_PATH)[0])).toEqual({
          host: 'azure',
          principalId: PRINCIPAL_ID,
          name: 'flood-reports',
          environments: ['infradev']
        })
      }
    )
  })

  describe('check your answers', () => {
    async function toCheck (environments = ['infradev', 'qa']) {
      await toCdpService('flood-api', environments)

      return get(CHECK_URL)
    }

    test(
      'sends a person with no answers back to the first question',
      async () => {
        backend()

        const { response } = await get(CHECK_URL)

        expect(response.headers.location).toBe(CONNECT_URL)
      }
    )

    test(
      'lists where it runs, the service and the environments, in the ' +
        'order they were asked, each with Change',
      async () => {
        backend()

        const { response, $ } = await toCheck()
        const rows = $('.govuk-summary-list__row')

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, 'h1')).toBe('Check your answers')
        expect(text($, 'title')).toBe(
          `Check your answers${TITLE_SUFFIX}`
        )
        expectTeamBar($)
        expect(
          rows
            .map((_, el) => text($, $(el).find('dt')))
            .get()
        ).toEqual(['Runs on', 'Service', 'Environments'])
        expect(
          rows
            .map((_, el) => text($, $(el).find('dd').first()))
            .get()
        ).toEqual(['CDP', 'flood-api', 'Development and Test'])
        expect(
          $('.govuk-summary-list__actions a')
            .map((_, el) => $(el).attr('href'))
            .get()
        ).toEqual([
          `${CONNECT_URL}?change=check`,
          `${SERVICE_URL}?change=check`,
          `${ENVIRONMENTS_URL}?change=check`
        ])
        expect(text($, '#change-service .govuk-visually-hidden')).toBe(
          'the service'
        )
        expect($('a.govuk-back-link').attr('href')).toBe(SERVICE_URL)
      }
    )

    test(
      'is one half of the page wide, with a Connect button and nothing ' +
        'else to read between the answers and it',
      async () => {
        backend()

        const { $ } = await toCheck()

        expect($('main .govuk-grid-column-one-half')).toHaveLength(1)
        expect(text($, 'main form button')).toBe('Connect')
        expect(text($, 'main')).not.toContain('Now create')
        expect($('main h2')).toHaveLength(0)
      }
    )

    test(
      'says what the application would be refused in before it is ' +
        'confirmed, on the environments question, with nothing queued',
      async () => {
        backend({
          [`POST ${CHECK_PATH}`]: dryRun({ qa: 'federation-exists' })
        })

        const { response, $ } = await toCheck()

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text($, '.govuk-error-summary')).toContain(
          'Test: your team already has a connected application for ' +
            'flood-api there'
        )
        expect(checkedValues($)).toContain('infradev')
        expect($('a.govuk-back-link').attr('href')).toBe(SERVICE_URL)
        expect(calls('POST', FEDERATIONS_PATH)).toHaveLength(0)
      }
    )

    test(
      'goes on to the check once the refused environment is left out',
      async () => {
        backend({
          [`POST ${CHECK_PATH}`]: dryRun({ qa: 'federation-exists' })
        })
        await toCheck()

        const { response } = await post(ENVIRONMENTS_URL, {
          environments: ['infradev']
        })
        const { response: check } = await get(CHECK_URL)

        expect(response.headers.location).toBe(CHECK_URL)
        expect(check.statusCode).toBe(statusCodes.ok)
      }
    )

    test(
      'shows the check when the environments cannot be checked just now, ' +
        'as confirming says if one refuses',
      async () => {
        backend({
          [`POST ${CHECK_PATH}`]: reply(502, { code: 'upstream-unavailable' })
        })

        const { response, $ } = await toCheck()

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, 'h1')).toBe('Check your answers')
      }
    )

    test(
      'lists an Azure application by its principal ID and name, with Change',
      async () => {
        backend()
        await toAzureName()
        await post(ENVIRONMENTS_URL, { environments: ['infradev'] })

        const { $ } = await get(CHECK_URL)
        const rows = $('.govuk-summary-list__row')

        expect(
          rows
            .map((_, el) => text($, $(el).find('dt')))
            .get()
        ).toEqual(['Runs on', 'Principal ID', 'Name', 'Environment'])
        expect(text($, '.govuk-summary-list')).toContain(
          `Principal ID ${PRINCIPAL_ID}`
        )
        expect(text($, '.govuk-summary-list')).toContain('Name flood-reports')
        expect($('#change-principalId').attr('href')).toBe(
          `${PRINCIPAL_URL}?change=check`
        )
        expect($('#change-name').attr('href')).toBe(`${NAME_URL}?change=check`)
        expect(text($, 'main form button')).toBe('Connect')
      }
    )

    test(
      'shows the check again, without the dry run, after a confirmation ' +
        'that timed out, so confirming again replays it with its key',
      async () => {
        backend({
          [`POST ${FEDERATIONS_PATH}`]: reply(502, {
            code: 'upstream-unavailable'
          })
        })
        const { $ } = await toCheck(['infradev', 'qa'])
        const key = $('input[name="key"]').attr('value')

        const timedOut = await post(CHECK_URL, { key })

        expect(timedOut.response.statusCode).toBe(
          statusCodes.serviceUnavailable
        )

        // The backend made it after all: the dry run would now say it exists.
        backend({
          [`POST ${CHECK_PATH}`]: dryRun({
            infradev: 'federation-exists',
            qa: 'federation-exists'
          })
        })
        const checksBefore = calls('POST', CHECK_PATH).length
        const again = await get(CHECK_URL)

        expect(again.response.statusCode).toBe(statusCodes.ok)
        expect(text(again.$, 'h1')).toBe('Check your answers')
        expect(again.$('input[name="key"]').attr('value')).toBe(key)
        expect(calls('POST', CHECK_PATH)).toHaveLength(checksBefore)

        const replay = await post(CHECK_URL, { key })
        const sent = calls('POST', FEDERATIONS_PATH)

        expect(replay.response.headers.location).toMatch(PROGRESS_PAGE)
        expect(keyOfCall(sent.at(-1))).toBe(key)
      }
    )

    test(
      'asks the dry run again once the answers are changed after a ' +
        'confirmation that timed out',
      async () => {
        backend({
          [`POST ${FEDERATIONS_PATH}`]: reply(502, {
            code: 'upstream-unavailable'
          })
        })
        const { $ } = await toCheck(['infradev', 'qa'])

        await post(CHECK_URL, { key: $('input[name="key"]').attr('value') })
        await post(ENVIRONMENTS_URL, { environments: ['infradev'] })
        const checksBefore = calls('POST', CHECK_PATH).length

        await get(CHECK_URL)

        expect(calls('POST', CHECK_PATH)).toHaveLength(checksBefore + 1)
      }
    )

    test(
      'keeps the same key for the same answers and gives different answers ' +
        'another',
      async () => {
        backend()
        const first = await toCheck(['infradev'])
        const keyOf = ($) => $('input[name="key"]').attr('value')

        await post(ENVIRONMENTS_URL, { environments: ['infradev'] })
        const again = await get(CHECK_URL)
        await post(ENVIRONMENTS_URL, { environments: ['infradev', 'qa'] })
        const changed = await get(CHECK_URL)

        expect(keyOf(first.$)).toMatch(/^[0-9a-f-]{36}$/)
        expect(keyOf(again.$)).toBe(keyOf(first.$))
        expect(keyOf(changed.$)).not.toBe(keyOf(first.$))
      }
    )

    test(
      'makes one request for every environment chosen, with the key ' +
        'shown, and follows its progress',
      async () => {
        backend()
        const { $ } = await toCheck(['infradev', 'qa'])
        const key = $('input[name="key"]').attr('value')

        const { response } = await post(CHECK_URL, { key })
        const [call] = calls('POST', FEDERATIONS_PATH)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toMatch(PROGRESS_PAGE)
        expect(calls('POST', FEDERATIONS_PATH)).toHaveLength(1)
        expect(bodyOf(call)).toEqual({
          host: 'cdp',
          service: 'flood-api',
          environments: ['infradev', 'qa']
        })
        expect(keyOfCall(call)).toBe(key)
      }
    )

    test(
      'follows its progress in the environment of the address it was ' +
        'confirmed in',
      async () => {
        backend()
        await toCdpEnvironments(`${QA_URL}/connect`)
        await post(`${QA_URL}/connect/environments`, { environments: ['qa'] })
        await post(`${QA_URL}/connect/service`, { service: 'flood-api' })
        const { $ } = await get(`${QA_URL}/connect/check`)

        const { response } = await post(`${QA_URL}/connect/check`, {
          key: $('input[name="key"]').attr('value')
        })

        expect(response.headers.location).toMatch(
          new RegExp(`^${QA_URL}/connect/progress/[0-9a-f-]{36}$`)
        )
      }
    )

    test(
      'sends an Azure application with its principal ID and name, and no ' +
        'other identity',
      async () => {
        backend()
        await toAzureName()
        await post(ENVIRONMENTS_URL, { environments: ['infradev'] })
        const { $ } = await get(CHECK_URL)

        await post(CHECK_URL, { key: $('input[name="key"]').attr('value') })

        expect(bodyOf(calls('POST', FEDERATIONS_PATH)[0])).toEqual({
          host: 'azure',
          principalId: PRINCIPAL_ID,
          name: 'flood-reports',
          environments: ['infradev']
        })
      }
    )

    test(
      'refuses a confirmation of answers that changed in another window, ' +
        'and queues nothing',
      async () => {
        backend()
        const { $ } = await toCheck(['infradev'])
        const key = $('input[name="key"]').attr('value')

        await post(ENVIRONMENTS_URL, { environments: ['infradev', 'qa'] })
        const { response, $: page } = await post(CHECK_URL, { key })

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text(page, '.govuk-error-summary')).toContain(
          'Your answers changed in another window'
        )
        expect(calls('POST', FEDERATIONS_PATH)).toHaveLength(0)
      }
    )

    test(
      'gives the check page again for a key that is not text, and queues ' +
        'nothing',
      async () => {
        backend()
        await toCheck(['infradev'])

        const { response, $ } = await post(CHECK_URL, { key: ['a', 'b'] })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '.govuk-error-summary')).toContain(
          'We could not read your answers'
        )
        expect(calls('POST', FEDERATIONS_PATH)).toHaveLength(0)
      }
    )

    test(
      'says which environment refused it when the backend refuses at ' +
        'confirmation, and nothing is queued',
      async () => {
        backend({
          [`POST ${FEDERATIONS_PATH}`]: reply(409, {
            code: 'federation-refused',
            message: 'Refused',
            environments: [{ environment: 'qa', code: 'federation-exists' }]
          })
        })
        const { $ } = await toCheck(['infradev', 'qa'])

        const { response, $: page } = await post(CHECK_URL, {
          key: $('input[name="key"]').attr('value')
        })

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text(page, '.govuk-error-summary')).toContain(
          'Test: your team already has a connected application for ' +
            'flood-api there'
        )
        expect(checkedValues(page)).toContain('infradev')
      }
    )

    test(
      'starts again when the backend says the key was used for other ' +
        'answers',
      async () => {
        backend({
          [`POST ${FEDERATIONS_PATH}`]: reply(409, {
            code: 'idempotency-key-reused',
            message: 'Used'
          })
        })
        const { $ } = await toCheck(['infradev'])

        const { response, $: page } = await post(CHECK_URL, {
          key: $('input[name="key"]').attr('value')
        })

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text(page, 'h1')).toBe('Check your answers again')
        expect(page('main a[href="' + CONNECT_URL + '"]')).toHaveLength(1)
        expect((await get(CHECK_URL)).response.headers.location).toBe(
          CONNECT_URL
        )
      }
    )

    test(
      'keeps the answers and says so when the backend fails, so the same ' +
        'request can be tried again',
      async () => {
        backend({
          [`POST ${FEDERATIONS_PATH}`]: reply(502, {
            code: 'upstream-unavailable'
          })
        })
        const { $ } = await toCheck(['infradev'])
        const key = $('input[name="key"]').attr('value')

        const { response, $: page } = await post(CHECK_URL, { key })

        expect(response.statusCode).toBe(statusCodes.serviceUnavailable)
        expect(text(page, '.govuk-error-summary')).toContain(
          'We could not make this change just now'
        )
        expect(page('input[name="key"]').attr('value')).toBe(key)
      }
    )

    test(
      'is a 404 when the backend says the team is not the person’s',
      async () => {
        backend({
          [`POST ${FEDERATIONS_PATH}`]: reply(404, {
            code: 'error',
            message: 'Not found'
          })
        })
        const { $ } = await toCheck(['infradev'])

        const { response } = await post(CHECK_URL, {
          key: $('input[name="key"]').attr('value')
        })

        expect(response.statusCode).toBe(statusCodes.notFound)
      }
    )

    test(
      'lets a Member connect an application (any member can, the backend ' +
        'decides)',
      async () => {
        backend({ role: 'user' })
        const { $ } = await toCheck(['infradev'])

        const { response } = await post(CHECK_URL, {
          key: $('input[name="key"]').attr('value')
        })

        expect(response.headers.location).toMatch(PROGRESS_PAGE)
      }
    )
  })

  describe('a person who is not a member of the team', () => {
    const notMember = {
      [`GET ${TEAM_PATH}`]: reply(404, { code: 'error', message: 'Not found' })
    }

    test.each(STEPS)(
      'gets a 404 with nothing about the team for %s %s %j',
      async (method, url, payload) => {
        backend(notMember)

        const send = method === 'GET' ? get(url) : post(url, payload)
        const { response, $ } = await send

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(text($, 'h1')).toBe('Page not found')
        expect(calls('POST', FEDERATIONS_PATH)).toHaveLength(0)
        expect(calls('POST', CHECK_PATH)).toHaveLength(0)
      }
    )

    test(
      'is an error, not a page, when the backend answers a team read in a ' +
        'way the page does not know',
      async () => {
        backend({ [`GET ${TEAM_PATH}`]: reply(400, { code: 'something-new' }) })

        const { response } = await get(CONNECT_URL)

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )
  })

  describe('the answers of another environment', () => {
    test.each([
      ['the check page', 'GET', 'check', undefined],
      ['a question', 'GET', 'service', undefined],
      ['a confirmation', 'POST', 'check', { key: 'k' }]
    ])(
      'are not used at %s of another environment: it asks again from the ' +
        'first question',
      async (_name, method, step, payload) => {
        backend()
        await toCdpService('flood-api', ['infradev', 'qa'])

        const answered = await get(CHECK_URL)
        const other = await (method === 'GET'
          ? get(`${QA_URL}/connect/${step}`)
          : post(`${QA_URL}/connect/${step}`, payload))

        expect(answered.response.statusCode).toBe(statusCodes.ok)
        expect(other.response.statusCode).toBe(statusCodes.seeOther)
        expect(other.response.headers.location).toBe(`${QA_URL}/connect`)
        expect(calls('POST', FEDERATIONS_PATH)).toHaveLength(0)
      }
    )

    test('are forgotten: a journey is for one environment', async () => {
      backend()
      await toCdpService('flood-api', ['infradev', 'qa'])

      await get(`${QA_URL}/connect/check`)
      const { response } = await get(CHECK_URL)

      expect(response.statusCode).toBe(statusCodes.seeOther)
      expect(response.headers.location).toBe(CONNECT_URL)
    })

    test(
      'are kept while another environment’s progress or result page is ' +
        'only read, unlike a question of its own',
      async () => {
        backend()
        await toCdpService('flood-api', ['infradev', 'qa'])

        await get(`${QA_URL}/connect/progress/a-journey`)
        await get(
          `${QA_URL}/connect/done?id=3f2c1b7e-5d1a-4c7e-9a52-0d7c6b8e4f10`
        )
        const { response } = await get(CHECK_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
      }
    )

    test('are used again in the environment they were given in', async () => {
      backend()
      await toCdpService('flood-api', ['infradev', 'qa'])

      const { response } = await get(CHECK_URL)

      expect(response.statusCode).toBe(statusCodes.ok)
    })
  })

  describe('a question reached without its journey', () => {
    test.each([
      ['a valid answer', SERVICE_URL, { service: 'flood-api' }],
      ['an invalid answer', SERVICE_URL, { service: '' }],
      ['a valid name', NAME_URL, { name: 'flood-reports' }]
    ])(
      'sends %s to %s back to the first question',
      async (_name, url, payload) => {
        backend()

        const { response } = await post(url, payload)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(CONNECT_URL)
      }
    )

    test(
      'sends a confirmation with no answers, and a malformed one, back to ' +
        'the first question',
      async () => {
        backend()

        const valid = await post(CHECK_URL, { key: 'k' })
        const malformed = await post(CHECK_URL, { key: ['a', 'b'] })

        expect(valid.response.headers.location).toBe(CONNECT_URL)
        expect(malformed.response.headers.location).toBe(CONNECT_URL)
        expect(calls('POST', FEDERATIONS_PATH)).toHaveLength(0)
      }
    )

    test(
      'asks the first question afresh, ticking nothing, after a change to ' +
        'an application was started',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/environments/infradev`]: detail({
            applications: applicationsOf([federatedApplication()])
          })
        })

        await get(CHANGE_URL)
        const { $ } = await get(CONNECT_URL)

        expect($('input[name="host"][checked]')).toHaveLength(0)
      }
    )
  })

  describe('the questions the journey asks again', () => {
    test(
      'goes back to the check page from the environments when it was ' +
        'opened from there',
      async () => {
        backend()
        await toCdpService('flood-api')
        await post(ENVIRONMENTS_URL, { environments: ['infradev', 'qa'] })

        const { $ } = await get(`${ENVIRONMENTS_URL}?change=check`)

        expect($('a.govuk-back-link').attr('href')).toBe(CHECK_URL)
        expect(checkedValues($)).toEqual(['infradev', 'qa'])
      }
    )

    test(
      'says an Azure application is trusted from the Defra tenant, not by ' +
        'a CDP environment',
      async () => {
        backend()
        await toAzureName()

        const { $ } = await get(ENVIRONMENTS_URL)

        expect(text($, '#environments-item-hint')).toBe(
          'Trusts flood-reports from the Defra tenant'
        )
      }
    )

    test(
      'says it is not found when the backend does not know the team at the ' +
        'dry run',
      async () => {
        backend({ [`POST ${CHECK_PATH}`]: reply(404, { code: 'error' }) })
        await toCdpService('flood-api')

        const { response } = await get(ENVIRONMENTS_URL)

        expect(response.statusCode).toBe(statusCodes.notFound)
      }
    )

    test(
      'is an error when the dry run refuses in a way the page does not know',
      async () => {
        backend({
          [`POST ${CHECK_PATH}`]: reply(400, { code: 'something-new' })
        })
        await toCdpService('flood-api')

        const { response } = await get(ENVIRONMENTS_URL)

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )
  })

  describe('a confirmation the backend answers in another way', () => {
    async function confirmWith (answer) {
      backend({ [`POST ${FEDERATIONS_PATH}`]: answer })
      await toCdpService('flood-api')
      await post(ENVIRONMENTS_URL, { environments: ['infradev', 'qa'] })
      const { $ } = await get(CHECK_URL)

      return post(CHECK_URL, { key: $('input[name="key"]').attr('value') })
    }

    test(
      'is a 404 for an environment the backend says is not available',
      async () => {
        const { response, $ } = await confirmWith(
          reply(404, { code: 'environment-not-available' })
        )

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(text($, 'h1')).toBe('Page not found')
      }
    )

    test(
      'is an error when the backend refuses without saying which ' +
        'environments, so it is not hidden',
      async () => {
        const { response } = await confirmWith(
          reply(409, { code: 'federation-refused', message: 'Refused' })
        )

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )

    test(
      'says it cannot check just now when the environments cannot be read ' +
        'again after a refusal',
      async () => {
        const { response } = await confirmWith(
          reply(409, {
            code: 'federation-refused',
            message: 'Refused',
            environments: [{ environment: 'qa', code: 'federation-exists' }]
          })
        )

        expect(response.statusCode).toBe(statusCodes.conflict)

        backend({
          [`POST ${FEDERATIONS_PATH}`]: reply(409, {
            code: 'federation-refused',
            environments: [{ environment: 'qa', code: 'federation-exists' }]
          }),
          [`POST ${CHECK_PATH}`]: reply(502, { code: 'upstream-unavailable' })
        })
        const { $ } = await get(CHECK_URL)
        const again = await post(CHECK_URL, {
          key: $('input[name="key"]').attr('value')
        })

        expect(again.response.statusCode).toBe(statusCodes.serviceUnavailable)
      }
    )

    test(
      'is an error for a refusal the page does not know, so it is not ' +
        'hidden',
      async () => {
        const { response } = await confirmWith(
          reply(409, { code: 'something-new', message: 'New' })
        )

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )

    test(
      'says a Member cannot, when the backend refuses with admin-required',
      async () => {
        const { response, $ } = await confirmWith(
          reply(403, { code: 'admin-required', message: 'No' })
        )

        expect(response.statusCode).toBe(statusCodes.forbidden)
        expect(text($, 'h1')).toBe('You cannot change this application')
      }
    )
  })
})
