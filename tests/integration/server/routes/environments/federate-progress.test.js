import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi, reply } from '../../../../fixtures/api-mock.js'
import {
  OVERVIEW_URL,
  INFRADEV_URL,
  QA_URL,
  TEAM_PATH,
  detail,
  doneOperation,
  environmentsRead,
  failedOperation,
  openOperation,
  operationsAnswer,
  steps,
  summary
} from '../../../../fixtures/environments-helpers.js'
import {
  CONNECT_URL,
  FEDERATIONS_PATH,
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

const UNKNOWN_PROGRESS_URL = `${CONNECT_URL}/progress/not-a-journey`
const UNKNOWN_ID = '3f2c1b7e-5d1a-4c7e-9a52-0d7c6b8e4f10'
const CHECK_PATH = `${FEDERATIONS_PATH}/check`
const TITLE_SUFFIX = ', Flood Risk Team | AI Platform Portal'
const FEDERATION_CHANGE = {
  kind: 'federation',
  change: 'add',
  application: { name: 'flood-api', host: 'cdp', service: 'flood-api' }
}

const FEDERATION_LABELS = [
  'Request received',
  'Checks passed',
  'Adding to your team’s registration',
  'Verified',
  'Ready to use'
]

const ALL_DONE = ['done', 'done', 'done', 'done', 'done']
const OPEN = ['done', 'current', 'todo', 'todo', 'todo']

// A federation's operation in one environment, at the given step statuses.
function federationOperation (environment, statuses, overrides = {}) {
  return {
    ...openOperation({
      id: `op-${environment}`,
      environment,
      kind: 'federation',
      changes: [FEDERATION_CHANGE]
    }),
    steps: steps(statuses).map((step, index) => ({
      ...step,
      label: FEDERATION_LABELS[index]
    })),
    ...overrides
  }
}

function readyOperation (environment, overrides = {}) {
  return federationOperation(environment, ALL_DONE, {
    open: false,
    state: 'active',
    ...overrides
  })
}

function text ($, selector) {
  return $(selector).text().replace(/\s+/g, ' ').trim()
}

describe('the pages that follow a connection', () => {
  let server
  let cookies
  // Where the last connection made leads: each one has its own page.
  let progressUrl
  let doneUrl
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

  function backend (routes = {}, role = 'admin') {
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

  async function send (method, url, payload) {
    const response = await server.inject({
      method,
      url,
      headers: { cookie: cookieHeader(cookies) },
      ...(payload && { payload: { crumb: cookies.crumb, ...payload } })
    })

    cookies = mergeCookies(cookies, response)

    return { response, $: load(response.result ?? '') }
  }

  async function confirm () {
    const { $ } = await send('GET', `${CONNECT_URL}/check`)
    const confirmed = await send('POST', `${CONNECT_URL}/check`, {
      key: $('input[name="key"]').attr('value')
    })

    progressUrl = confirmed.response.headers.location
    doneUrl = `${CONNECT_URL}/done?id=${progressUrl.split('/').at(-1)}`

    return confirmed
  }

  // Connects flood-api in the environments, as a person would.
  async function connected (
    environments = ['infradev', 'qa'],
    service = 'flood-api'
  ) {
    await send('POST', CONNECT_URL, { host: 'cdp' })
    await send('POST', `${CONNECT_URL}/environments`, { environments })
    await send('POST', `${CONNECT_URL}/service`, { service })

    return confirm()
  }

  // The same, in a team with one environment, which asks nothing about them.
  async function connectedInOne (service = 'flood-api') {
    config.set('teamEnvironments', ['infradev'])
    await send('POST', CONNECT_URL, { host: 'cdp' })
    await send('POST', `${CONNECT_URL}/service`, { service })

    return confirm()
  }

  function operationRoutes (operations) {
    return Object.fromEntries(
      operations.map((operation) => [
        `GET ${TEAM_PATH}/operations/${operation.id}`,
        operation
      ])
    )
  }

  function operationReads () {
    return fetchMock.mock.calls
      .map(([url]) => new URL(url).pathname)
      .filter((path) => path.includes('/operations/'))
      .sort()
  }

  describe('the page that follows a connection', () => {
    test(
      'sends a person who has not just connected anything to the list of ' +
        'environments',
      async () => {
        backend()

        const { response } = await send('GET', UNKNOWN_PROGRESS_URL)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(OVERVIEW_URL)
      }
    )

    test(
      'gives each connection its own page, so two made in one session each ' +
        'follow their own operations',
      async () => {
        const operations = operationRoutes([
          federationOperation('infradev', OPEN),
          federationOperation('qa', OPEN),
          readyOperation('infradev', { id: 'op-infradev-2' }),
          readyOperation('qa', { id: 'op-qa-2' })
        ])

        backend(operations)
        await connected(['infradev', 'qa'], 'flood-api')

        const first = progressUrl
        const firstDone = doneUrl

        backend({
          ...operations,
          [`POST ${FEDERATIONS_PATH}`]: queued({
            infradev: 'op-infradev-2',
            qa: 'op-qa-2'
          })
        })
        await connected(['infradev', 'qa'], 'flood-worker')

        const second = progressUrl
        fetchMock.mockClear()

        const firstPage = await send('GET', first)
        const firstRead = operationReads()
        const secondPage = await send('GET', second)

        expect(second).not.toBe(first)
        expect(text(firstPage.$, 'h1')).toBe(
          'Creating a connected application for flood-api'
        )
        expect(firstRead).toEqual([
          `${TEAM_PATH}/operations/op-infradev`,
          `${TEAM_PATH}/operations/op-qa`
        ])
        expect(secondPage.response.headers.location).toBe(doneUrl)
        expect(doneUrl).not.toBe(firstDone)
      }
    )

    test(
      'shows a step list for each environment asked for, in a polite live ' +
        'region, with Check progress',
      async () => {
        backend(
          operationRoutes([
            federationOperation('infradev', [
              'done',
              'done',
              'current',
              'todo',
              'todo'
            ]),
            federationOperation('qa', OPEN)
          ])
        )
        await connected()

        const { response, $ } = await send('GET', progressUrl)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, 'h1')).toBe(
          'Creating a connected application for flood-api'
        )
        expect(text($, 'title')).toBe(
          `Creating a connected application for flood-api${TITLE_SUFFIX}`
        )
        expectTeamBar($)
        expect(
          $('[aria-live="polite"][data-progress-refresh]').attr(
            'data-progress-refresh'
          )
        ).toBe(`${progressUrl}?fragment=status`)
        expect($('[data-in-progress]').attr('data-in-progress')).toBe('true')
        expect(
          $('[data-testid="federate-environment"] h2')
            .map((_, el) => $(el).text())
            .get()
        ).toEqual(['Development', 'Test'])
        expect($('[data-testid="step-list"]')).toHaveLength(2)
        expect(
          $('[data-testid="step-list"]')
            .first()
            .find('[data-testid="step-list-item"]')
            .map((_, el) =>
              $(el)
                .find('.app-step-list__label')
                .text()
                .replace(/\s+/g, ' ')
                .trim()
            )
            .get()
        ).toEqual([
          'Done: Request received',
          'In progress: Setting up the application',
          'Not started: Checking it works'
        ])
        expect(text($, '[data-testid="check-progress"]')).toBe(
          'Check progress'
        )
        expect($('[data-testid="check-progress"]').attr('href')).toBe(
          progressUrl
        )
      }
    )

    test(
      'names the environment of the address as its caption, in a column ' +
        'one half of the page wide, with no Back link',
      async () => {
        backend(
          operationRoutes([
            federationOperation('infradev', OPEN),
            federationOperation('qa', OPEN)
          ])
        )
        await connected()

        const { $ } = await send('GET', progressUrl)

        expect(text($, '[data-testid="app-heading-caption"]')).toBe(
          'Development'
        )
        expect($('main .govuk-grid-column-one-half')).toHaveLength(1)
        expect($('main .govuk-grid-column-two-thirds')).toHaveLength(0)
        expect($('a.govuk-back-link')).toHaveLength(0)
        expect(text($, '[data-testid="federate-lead"]')).toBe(
          'This usually takes a few minutes. You can leave this page and ' +
            'come back. Progress also shows on each environment’s page.'
        )
      }
    )

    test.each([
      [
        'the second step is in progress',
        ['done', 'done', 'done', 'current', 'todo'],
        [
          'Done: Request received',
          'Done: Setting up the application',
          'In progress: Checking it works'
        ]
      ],
      [
        'the first step is in progress',
        ['current', 'todo', 'todo', 'todo', 'todo'],
        [
          'In progress: Request received',
          'Not started: Setting up the application',
          'Not started: Checking it works'
        ]
      ],
      [
        'the last step is in progress',
        ['done', 'done', 'done', 'done', 'current'],
        [
          'Done: Request received',
          'Done: Setting up the application',
          'In progress: Checking it works'
        ]
      ]
    ])(
      'shows three steps, not the backend’s five, when %s',
      async (_name, statuses, expected) => {
        backend(
          operationRoutes([
            federationOperation('infradev', statuses),
            federationOperation('qa', OPEN)
          ])
        )
        await connected()

        const { $, response } = await send('GET', progressUrl)
        const first = $('[data-testid="step-list"]').first()

        expect(
          first
            .find('.app-step-list__label')
            .map((_, el) => text($, el))
            .get()
        ).toEqual(expected)

        for (const label of FEDERATION_LABELS.slice(1)) {
          expect(response.result).not.toContain(label)
        }
      }
    )

    test('keeps the time of each step as its hint', async () => {
      backend(
        operationRoutes([
          federationOperation('infradev', [
            'done',
            'done',
            'current',
            'todo',
            'todo'
          ]),
          federationOperation('qa', OPEN)
        ])
      )
      await connected()

      const { $ } = await send('GET', progressUrl)

      expect(
        $('[data-testid="step-list"]')
          .first()
          .find('.app-step-list__hint')
          .map((_, el) => text($, el))
          .get()
      ).toEqual(['10:41', 'Started at 10:42'])
    })

    test(
      'is at the address of the environment the request was for, when the ' +
        'address names another',
      async () => {
        backend(operationRoutes([federationOperation('qa', OPEN)]))
        await connected(['qa'])
        const id = progressUrl.split('/').at(-1)

        const { response } = await send('GET', `${progressUrl}?x=1`)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(
          `${QA_URL}/connect/progress/${id}?x=1`
        )
      }
    )
    test('reads each environment’s own operation, in the team', async () => {
      backend(
        operationRoutes([
          federationOperation('infradev', OPEN),
          federationOperation('qa', OPEN)
        ])
      )
      await connected()
      fetchMock.mockClear()

      await send('GET', progressUrl)

      expect(operationReads()).toEqual([
        `${TEAM_PATH}/operations/op-infradev`,
        `${TEAM_PATH}/operations/op-qa`
      ])
    })

    test(
      'is the status on its own at ?fragment=status, never cached, saying ' +
        'whether anything is in progress',
      async () => {
        backend(
          operationRoutes([
            federationOperation('infradev', OPEN),
            readyOperation('qa')
          ])
        )
        await connected()

        const { response, $ } = await send(
          'GET',
          `${progressUrl}?fragment=status`
        )

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(response.headers['cache-control']).toBe('no-store')
        expect(response.headers.etag).toBeDefined()
        expect($('[data-in-progress]').attr('data-in-progress')).toBe('true')
        expect($('h1')).toHaveLength(0)
      }
    )

    test(
      'says on the status on its own that nothing is in progress once every ' +
        'environment is ready',
      async () => {
        backend(
          operationRoutes([readyOperation('infradev'), readyOperation('qa')])
        )
        await connected()

        const { response, $ } = await send(
          'GET',
          `${progressUrl}?fragment=status`
        )

        expect(response.statusCode).toBe(statusCodes.ok)
        expect($('[data-in-progress]').attr('data-in-progress')).toBe('false')
      }
    )

    test(
      'goes on to the page that says it is connected once every ' +
        'environment is ready',
      async () => {
        backend(
          operationRoutes([readyOperation('infradev'), readyOperation('qa')])
        )
        await connected()

        const { response } = await send('GET', progressUrl)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(doneUrl)
        expect(doneUrl).toMatch(
          new RegExp(`^${CONNECT_URL}/done\\?id=[0-9a-f-]{36}$`)
        )
      }
    )

    test(
      'stays here, with why one environment failed and that the other is ' +
        'ready, so a failure in one leaves the other unchanged',
      async () => {
        backend(
          operationRoutes([
            readyOperation('infradev'),
            failedOperation({
              id: 'op-qa',
              environment: 'qa',
              kind: 'federation',
              changes: [FEDERATION_CHANGE]
            })
          ])
        )
        await connected()

        const { response, $ } = await send('GET', progressUrl)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, 'h1')).toBe(
          'We could not create a connected application for flood-api ' +
            'everywhere'
        )
        expect($('[data-in-progress]').attr('data-in-progress')).toBe('false')
        expect(text($, '[data-testid="failure"]')).toContain(
          'The platform checks refused the change.'
        )
        expect($('[data-testid="failure"] a').attr('href')).toBe(
          'https://github.com/DEFRA/ai-platform-tenants/actions/runs/42'
        )
        expect($('[data-testid="federate-environment"]')).toHaveLength(2)
        expect(text($, '[data-testid="check-progress"]')).toBe(
          'See the result'
        )
        expect($('[data-testid="connected-panel"]')).toHaveLength(0)
      }
    )

    test(
      'is a 404 for the status on its own when the backend does not know ' +
        'the operation, and an error for an answer it does not know',
      async () => {
        backend({
          ...operationRoutes([federationOperation('infradev', OPEN)]),
          [`GET ${TEAM_PATH}/operations/op-qa`]: reply(404, { code: 'error' })
        })
        await connected()

        const fragment = await send('GET', `${progressUrl}?fragment=status`)

        expect(fragment.response.statusCode).toBe(statusCodes.notFound)

        backend({
          [`GET ${TEAM_PATH}/operations/op-infradev`]: reply(400, {
            code: 'something-new'
          }),
          [`GET ${TEAM_PATH}/operations/op-qa`]: reply(400, {
            code: 'something-new'
          })
        })

        const unknown = await send('GET', progressUrl)

        expect(unknown.response.statusCode).toBe(
          statusCodes.internalServerError
        )
      }
    )

    test('is a 404 when the backend does not know the operation', async () => {
      backend({
        ...operationRoutes([federationOperation('infradev', OPEN)]),
        [`GET ${TEAM_PATH}/operations/op-qa`]: reply(404, { code: 'error' })
      })
      await connected()

      const { response } = await send('GET', progressUrl)

      expect(response.statusCode).toBe(statusCodes.notFound)
    })

    test(
      'says it could not read how it is going when the backend fails, and ' +
        'the fragment answers 503 so the page keeps what it has',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/operations/op-infradev`]: reply(502, {
            code: 'upstream-unavailable'
          }),
          [`GET ${TEAM_PATH}/operations/op-qa`]: reply(502, {
            code: 'upstream-unavailable'
          })
        })
        await connected()

        const page = await send('GET', progressUrl)
        const fragment = await send('GET', `${progressUrl}?fragment=status`)

        expect(page.response.statusCode).toBe(statusCodes.serviceUnavailable)
        expect(text(page.$, 'h1')).toBe(
          'Applications are not available just now'
        )
        expect(fragment.response.statusCode).toBe(
          statusCodes.serviceUnavailable
        )
      }
    )

    test(
      'is not another team’s: a connection for one team is not shown ' +
        'under another',
      async () => {
        backend(
          operationRoutes([
            federationOperation('infradev', OPEN),
            federationOperation('qa', OPEN)
          ])
        )
        await connected()
        backend({
          ...operationRoutes([doneOperation()]),
          'GET /v1/teams/coastal-team': teamWithMembers('admin', {
            ...sampleTeam,
            slug: 'coastal-team'
          })
        })

        const { response } = await send(
          'GET',
          progressUrl.replace(sampleTeam.slug, 'coastal-team')
        )

        expect(response.headers.location).toBe(
          '/teams/coastal-team/environments'
        )
      }
    )
  })

  describe('the page that says an application is connected', () => {
    test(
      'shows a blue panel naming the application and the environments, ' +
        'and what happens next',
      async () => {
        backend(
          operationRoutes([readyOperation('infradev'), readyOperation('qa')])
        )
        await connected()

        const { response, $ } = await send('GET', doneUrl)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, 'title')).toBe(
          `flood-api is connected${TITLE_SUFFIX}`
        )
        expectTeamBar($)
        expect(text($, '.govuk-panel__title')).toBe('flood-api is connected')
        expect(text($, '.govuk-panel__body')).toBe('to Development and Test')
        expect($('[data-testid="connected-panel"]').hasClass(
          'app-panel--blue'
        )).toBe(true)
        expect(text($, 'main h2')).toBe('What happens next')
        expect(text($, 'main')).toContain(
          'Your service can now call the models in Development and Test. ' +
            'There is no secret to store.'
        )
        expect($('main .govuk-grid-column-one-half')).toHaveLength(1)
      }
    )

    test(
      'links to an example call and to the environment of the address',
      async () => {
        backend(
          operationRoutes([readyOperation('infradev'), readyOperation('qa')])
        )
        await connected()

        const { $ } = await send('GET', doneUrl)

        expect(text($, '[data-testid="see-example-call"]')).toBe(
          'See an example call'
        )
        expect($('[data-testid="see-example-call"]').attr('href')).toBe(
          `${INFRADEV_URL}#how-to-get-a-token`
        )
        expect(text($, '[data-testid="go-to-environment"]')).toBe(
          'Go to Development'
        )
        expect($('[data-testid="go-to-environment"]').attr('href')).toBe(
          INFRADEV_URL
        )
      }
    )

    test(
      'names the one environment of a team that has one, and reads only ' +
        'its operation',
      async () => {
        backend(operationRoutes([readyOperation('infradev')]))
        await connectedInOne()
        fetchMock.mockClear()

        const { response, $ } = await send('GET', doneUrl)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, '.govuk-panel__body')).toBe('to Development')
        expect(text($, 'main')).toContain(
          'Your service can now call the models in Development.'
        )
        expect(operationReads()).toEqual([
          `${TEAM_PATH}/operations/op-infradev`
        ])
      }
    )

    test(
      'reads no credentials, as there is no secret to show',
      async () => {
        backend(
          operationRoutes([readyOperation('infradev'), readyOperation('qa')])
        )
        await connected()
        fetchMock.mockClear()

        await send('GET', doneUrl)

        expect(
          fetchMock.mock.calls.filter(([url]) =>
            new URL(url).pathname.startsWith('/v1/credentials')
          )
        ).toHaveLength(0)
      }
    )

    test(
      'is at the address of the environment the request was for, and links ' +
        'to that environment, when the address names another',
      async () => {
        backend(operationRoutes([readyOperation('qa')]))
        await connected(['qa'])

        const { response } = await send('GET', doneUrl)
        const id = doneUrl.split('=').at(-1)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(
          `${QA_URL}/connect/done?id=${id}`
        )

        const { $ } = await send('GET', response.headers.location)

        expect($('[data-testid="go-to-environment"]').attr('href')).toBe(QA_URL)
        expect(text($, '[data-testid="connected-panel"]')).toContain('to Test')
      }
    )

    test(
      'goes back to the progress page while an environment is still being ' +
        'set up',
      async () => {
        backend(
          operationRoutes([
            readyOperation('infradev'),
            federationOperation('qa', OPEN)
          ])
        )
        await connected()

        const { response } = await send('GET', doneUrl)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(progressUrl)
      }
    )

    test(
      'goes back to the progress page, which says why, when an ' +
        'environment failed',
      async () => {
        backend(
          operationRoutes([
            readyOperation('infradev'),
            failedOperation({
              id: 'op-qa',
              environment: 'qa',
              kind: 'federation',
              changes: [FEDERATION_CHANGE]
            })
          ])
        )
        await connected()

        const { response } = await send('GET', doneUrl)
        const progress = await send('GET', response.headers.location)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(progressUrl)
        expect(text(progress.$, '[data-testid="failure"]')).toContain(
          'The platform checks refused the change.'
        )
      }
    )

    test(
      'sends an id that is a connection the session does not remember to ' +
        'the list of environments',
      async () => {
        backend()

        const { response } = await send(
          'GET',
          `${CONNECT_URL}/done?id=${UNKNOWN_ID}`
        )

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(OVERVIEW_URL)
      }
    )

    test(
      'sends an address with no id to the list of environments',
      async () => {
        backend()

        const { response } = await send('GET', `${CONNECT_URL}/done`)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(OVERVIEW_URL)
      }
    )

    test.each([
      ['an id that is not a UUID', 'id=not-a-uuid'],
      ['an id with a path in it', 'id=..%2F..%2Fadmin'],
      ['a query it does not know', `id=${UNKNOWN_ID}&team=other`]
    ])(
      'refuses %s as a bad request, with no backend call about the team',
      async (_name, query) => {
        backend()

        const { response } = await send('GET', `${CONNECT_URL}/done?${query}`)

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(
          fetchMock.mock.calls.filter(([url]) =>
            new URL(url).pathname.startsWith('/v1/teams/')
          )
        ).toHaveLength(0)
      }
    )

    test(
      'is not another team’s: a connection for one team is not shown ' +
        'under another',
      async () => {
        backend(
          operationRoutes([readyOperation('infradev'), readyOperation('qa')])
        )
        await connected()
        backend({
          ...operationRoutes([doneOperation()]),
          'GET /v1/teams/coastal-team': teamWithMembers('admin', {
            ...sampleTeam,
            slug: 'coastal-team'
          })
        })

        const { response } = await send(
          'GET',
          doneUrl.replace(sampleTeam.slug, 'coastal-team')
        )

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(
          '/teams/coastal-team/environments'
        )
      }
    )

    test(
      'is not another person’s: someone else who signs in on the same ' +
        'session is not shown it',
      async () => {
        backend(
          operationRoutes([readyOperation('infradev'), readyOperation('qa')])
        )
        await connected()
        fetchMock.mockResponseOnce(
          JSON.stringify({
            user: {
              _id: 'user-2',
              email: 'someone.else@defra.gov.uk',
              displayName: 'Someone Else'
            },
            team: null
          })
        )
        cookies = mergeCookies(
          cookies,
          await server.inject({
            method: 'GET',
            url: '/auth/login',
            headers: { cookie: cookieHeader(cookies) }
          })
        )
        cookies = mergeCookies(
          cookies,
          await server.inject({
            method: 'GET',
            url: '/auth/callback?code=abc&state=state-123',
            headers: { cookie: cookieHeader(cookies) }
          })
        )

        const { response, $ } = await send('GET', doneUrl)

        expect($('.govuk-panel__title')).toHaveLength(0)
        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(OVERVIEW_URL)
      }
    )

    test(
      'says it could not read how it is going when the backend fails',
      async () => {
        backend({
          [`GET ${TEAM_PATH}/operations/op-infradev`]: reply(502, {
            code: 'upstream-unavailable'
          }),
          [`GET ${TEAM_PATH}/operations/op-qa`]: reply(502, {
            code: 'upstream-unavailable'
          })
        })
        await connected()

        const { response, $ } = await send('GET', doneUrl)

        expect(response.statusCode).toBe(statusCodes.serviceUnavailable)
        expect(text($, 'h1')).toBe('Applications are not available just now')
      }
    )
  })
})
