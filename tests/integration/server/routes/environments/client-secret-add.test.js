import { load } from 'cheerio'
import { randomUUID } from 'node:crypto'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi, reply } from '../../../../fixtures/api-mock.js'
import {
  // In this file `INFRADEV_URL` is where the create journey used to live (under
  // `/environments`, by registry code) and `INFRADEV_PAGE_URL` the page of the
  // environment, under the team.
  INFRADEV_JOURNEY_URL as INFRADEV_URL,
  INFRADEV_URL as INFRADEV_PAGE_URL,
  OVERVIEW_URL,
  QA_URL,
  TEAM_PATH,
  clientSecretItem,
  clientSecretsOf,
  detail,
  operationsAnswer
} from '../../../../fixtures/environments-helpers.js'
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

const ADD_URL = `${INFRADEV_URL}/client-secrets/add`
const ADDED_URL = `${INFRADEV_URL}/client-secrets/added`
const ADD_PATH = `${TEAM_PATH}/environments/infradev/client-secrets`
const SECRET = 'cs_live_9f8e7d6c5b4a39281706f5e4d3c2b1a0'
const KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const NOT_MEMBER = reply(404, { code: 'not-a-member', message: 'Not found' })
const ADDED = {
  credential: {
    id: 'cred-9',
    keyHint: 'b1c2',
    expiresAt: '2027-02-14T00:00:00.000Z',
    environment: 'infradev'
  },
  secret: SECRET
}
const REPLAY = { credential: ADDED.credential }
// Where the create journey is now: the page that names the secret, and the
// page that shows it.
const NEW_URL = `${INFRADEV_PAGE_URL}/client-secrets/new`
const REVEALED_URL = `${INFRADEV_PAGE_URL}/client-secrets/cred-9/revealed`
const CREDENTIAL = {
  _id: 'cred-9',
  tier: 'team',
  teamId: 'team-1',
  environment: 'infradev',
  issuerKey: 'entra',
  expiresAt: '2027-02-14T00:00:00.000Z'
}

function text ($, selector) {
  return $(selector).text().replace(/\s+/g, ' ').trim()
}

describe('creating a client secret', () => {
  let server
  let cookies
  let logged
  let watching = false
  const configured = config.get('teamEnvironments')

  beforeAll(async () => {
    server = await createServer()

    // Call-through spies on every request's real logger.
    server.ext('onRequest', (request, h) => {
      if (watching) {
        for (const level of ['info', 'warn', 'error', 'debug']) {
          const original = request.logger[level].bind(request.logger)

          request.logger[level] = (...args) => {
            logged.push(args)

            return original(...args)
          }
        }
      }

      return h.continue
    })

    await server.initialize()
  })

  afterAll(async () => {
    config.set('teamEnvironments', configured)
    await server.stop({ timeout: 0 })
  })

  beforeEach(async () => {
    fetchMock.resetMocks()
    logged = []
    cookies = await signInViaOidc(server, fetchMock)
  })

  afterEach(() => {
    watching = false
    config.set('teamEnvironments', configured)
  })

  function backend ({ role = 'admin', environment = {}, ...routes } = {}) {
    mockApi(fetchMock, {
      'GET /v1/teams': { items: [sampleTeam] },
      'GET /v1/models': { items: [sampleModel] },
      [`GET ${TEAM_PATH}`]: teamWithMembers(role),
      [`GET ${TEAM_PATH}/environments/infradev`]: detail({
        clientSecrets: clientSecretsOf([clientSecretItem()]),
        ...environment
      }),
      [`GET ${TEAM_PATH}/operations`]: operationsAnswer(),
      [`POST ${ADD_PATH}`]: reply(201, ADDED),
      'GET /v1/credentials/cred-9': CREDENTIAL,
      ...routes
    })
  }

  function get (url, jar = cookies) {
    return server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(jar) }
    })
  }

  function post (url, payload, jar = cookies) {
    return server.inject({
      method: 'POST',
      url,
      headers: { cookie: cookieHeader(jar) },
      payload: { crumb: jar.crumb, ...payload }
    })
  }

  // What a person's browser does: the page that names it, and the key it shows.
  async function shownKey (jar = cookies) {
    const response = await get(NEW_URL, jar)

    return load(response.result)('input[name="key"]').attr('value')
  }

  // The creates sent to the backend.
  function createCalls () {
    return fetchMock.mock.calls.filter(
      ([url, init]) =>
        init?.method === 'POST' && url.includes('/client-secrets')
    )
  }

  function keySent (call) {
    return call[1].headers['idempotency-key']
  }

  // An admin creates a client secret: the page, then its post.
  async function created () {
    const key = await shownKey()
    const response = await post(NEW_URL, { key })

    return { response, key, jar: mergeCookies({ ...cookies }, response) }
  }

  describe(`GET ${NEW_URL}`, () => {
    test(
      'is the short page that names it, with a form that posts a key ' +
        'and the CSRF token, and no long explanation',
      async () => {
        backend()

        const { statusCode, result } = await get(NEW_URL)
        const $ = load(result)

        expect(statusCode).toBe(statusCodes.ok)
        expect(text($, 'h1')).toBe('Create a client secret in Development')
        expectTeamBar($)
        expect(text($, '[data-testid="app-heading-caption"]')).toBe(
          'Flood Risk Team'
        )
        expect($('title').text()).toContain(
          'Create a client secret in Development'
        )
        expect($('main').text()).not.toMatch(/shown once|connected application/)
        expect($('main ul')).toHaveLength(0)
        expect($('a.govuk-back-link').attr('href')).toBe(INFRADEV_PAGE_URL)
        expect($('main a:contains("Cancel")').attr('href')).toBe(
          INFRADEV_PAGE_URL
        )
        expect($('main form').attr('method')).toBe('post')
        expect($('main form input[name="crumb"]')).toHaveLength(1)
        expect($('main form input[name="key"]').attr('value')).toMatch(
          KEY_PATTERN
        )
        expect(text($, '#create-client-secret')).toBe('Create a client secret')
      }
    )

    test(
      'asks for an optional name, with ' + 'a hint, and nothing in it yet',
      async () => {
        backend()

        const { result } = await get(NEW_URL)
        const $ = load(result)

        expect(text($, 'label[for="name"]')).toBe('Name (optional)')
        expect(text($, '#name-hint')).toBe(
          'A short name so you can tell your secrets apart, for ' +
            'example local-dev. Up to 30 characters: letters, numbers, ' +
            'spaces, hyphens, underscores and full stops.'
        )
        expect($('input#name').attr('name')).toBe('name')
        expect($('input#name').attr('type')).toBe('text')
        expect($('input#name').attr('value')).toBeUndefined()
        expect($('input#name').attr('aria-describedby')).toBe('name-hint')
        expect($('.govuk-error-summary')).toHaveLength(0)
      }
    )

    test('gives each showing of the form a key of its own', async () => {
      backend()

      const first = await shownKey()
      const second = await shownKey()

      expect(first).not.toBe(second)
    })

    test('is 403 for a member, who is offered nothing to create', async () => {
      backend({ role: 'user' })

      const { statusCode, result } = await get(NEW_URL)
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(text($, 'h1')).toBe('You cannot create a client secret')
      expect(text($, 'main')).toContain(
        'Only a team admin can create a client secret in Development.'
      )
      expect($('main form')).toHaveLength(0)
    })

    test(
      'is 404 for a person who is not a member, with nothing about the ' +
        'team',
      async () => {
        backend({ [`GET ${TEAM_PATH}/environments/infradev`]: NOT_MEMBER })

        const { statusCode, result } = await get(NEW_URL)

        expect(statusCode).toBe(statusCodes.notFound)
        expect(text(load(result), 'main')).not.toContain('Flood Risk Team')
      }
    )

    test('is 404 for an environment the backend does not offer', async () => {
      backend({
        [`GET ${TEAM_PATH}/environments/infradev`]: reply(404, {
          code: 'environment-not-available'
        })
      })

      const { statusCode, result } = await get(NEW_URL)

      expect(statusCode).toBe(statusCodes.notFound)
      expect(text(load(result), 'h1')).toBe('Page not found')
    })

    test.each(['test', 'nowhere'])(
      'is 404 for %s, which is not an available environment',
      async (slug) => {
        backend()

        const { statusCode } = await get(
          `${OVERVIEW_URL}/${slug}/client-secrets/new`
        )

        expect(statusCode).toBe(statusCodes.notFound)
      }
    )

    test.each([
      [
        'where client secrets are not allowed',
        clientSecretsOf([], { allowed: false }),
        {},
        'You cannot create a client secret in Development',
        'Client secrets are not available in Development. Applications ' +
          'there use a passwordless credential.'
      ],
      [
        'where the environment is not set up',
        clientSecretsOf([]),
        { setUp: false, limits: null, limitBounds: null, models: [] },
        'Development is not set up yet',
        'Add a model in Development first.'
      ],
      [
        'when the limit is reached',
        clientSecretsOf([
          clientSecretItem(),
          clientSecretItem({ id: 'cred-2' }),
          clientSecretItem({ id: 'cred-3' })
        ]),
        {},
        'Development has the most client secrets it can',
        'Revoke one, or wait for one to expire, to create another.'
      ],
      [
        'while the team’s credentials are disabled',
        clientSecretsOf([clientSecretItem()]),
        { credentialsDisabled: true },
        'Credentials are disabled in Development',
        'You cannot create a client secret in Development while your ' +
          'team’s credentials are disabled there.'
      ]
    ])(
      'is 409, with no form, %s',
      async (_name, clientSecrets, environment, heading, message) => {
        backend({ environment: { clientSecrets, ...environment } })

        const { statusCode, result } = await get(NEW_URL)
        const $ = load(result)

        expect(statusCode).toBe(statusCodes.conflict)
        expect(text($, 'h1')).toBe(heading)
        expect(text($, 'main')).toContain(message)
        expect($('main form')).toHaveLength(0)
        expect($(`main a[href="${INFRADEV_PAGE_URL}"]`)).not.toHaveLength(0)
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

        const { statusCode, result } = await get(NEW_URL)

        expect(statusCode).toBe(statusCodes.serviceUnavailable)
        expect(text(load(result), 'main')).toContain(
          'We could not read Development just now.'
        )
      }
    )

    test('redirects to sign in when signed out', async () => {
      const { statusCode } = await server.inject({
        method: 'GET',
        url: NEW_URL
      })

      expect(statusCode).toBe(statusCodes.found)
    })
  })

  describe(`POST ${NEW_URL}`, () => {
    test(
      'asks the backend for one client secret with the form’s key as ' +
        'the Idempotency-Key and no body when it has no name, then goes ' +
        'straight to "Your client secret"',
      async () => {
        backend()

        const { response, key } = await created()
        const [call] = createCalls()

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(REVEALED_URL)
        expect(createCalls()).toHaveLength(1)
        expect(call[0]).toContain(ADD_PATH)
        expect(keySent(call)).toBe(key)
        expect(call[1].body).toBeUndefined()
      }
    )

    test(
      'sends no body when no name ' + 'is given, or when it is blank',
      async () => {
        backend()

        for (const name of [undefined, '', '   ']) {
          const key = await shownKey()
          const response = await post(NEW_URL, { key, name })

          expect(response.statusCode).toBe(statusCodes.seeOther)
        }

        expect(createCalls()).toHaveLength(3)
        expect(createCalls().map((call) => call[1].body)).toEqual([
          undefined,
          undefined,
          undefined
        ])
      }
    )

    test('sends the name, trimmed, as the body, and the same key', async () => {
      backend()

      const key = await shownKey()
      const response = await post(NEW_URL, { key, name: '  local-dev  ' })
      const [call] = createCalls()

      expect(response.statusCode).toBe(statusCodes.seeOther)
      expect(response.headers.location).toBe(REVEALED_URL)
      expect(JSON.parse(call[1].body)).toEqual({ name: 'local-dev' })
      expect(keySent(call)).toBe(key)
    })

    test(
      'accepts 30 characters of letters, numbers, spaces, hyphens, ' +
        'underscores and full stops',
      async () => {
        backend()

        const name = 'a1 _.-'.repeat(5)
        const response = await post(NEW_URL, {
          key: await shownKey(),
          name
        })

        expect(name).toHaveLength(30)
        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(JSON.parse(createCalls()[0][1].body)).toEqual({ name })
      }
    )

    test.each([
      [
        'more than 30 characters',
        'a'.repeat(31),
        'Name must be 30 characters or fewer'
      ],
      [
        'a character that is not allowed',
        'dev/<b>',
        'Name must only include letters, numbers, spaces, hyphens, ' +
          'underscores and full stops'
      ],
      [
        'an accented letter',
        'café',
        'Name must only include letters, numbers, spaces, hyphens, ' +
          'underscores and full stops'
      ],
      [
        'two names',
        ['a', 'b'],
        'Name must only include letters, numbers, spaces, hyphens, ' +
          'underscores and full stops'
      ]
    ])(
      'shows the form again, with an error summary, an inline error ' +
        'and the name kept, for %s, and asks the backend for nothing',
      async (_label, name, message) => {
        backend()

        const key = await shownKey()
        const response = await post(NEW_URL, { key, name })
        const $ = load(response.result)

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect($('title').text()).toContain('Error: Create a client secret')
        expect(text($, '.govuk-error-summary')).toContain(message)
        expect($('.govuk-error-summary a').attr('href')).toBe('#name')
        expect(text($, '#name-error')).toBe(`Error: ${message}`)
        expect($('input#name').attr('aria-describedby')).toContain('name-error')
        expect(
          $('input#name').closest('.govuk-form-group--error')
        ).toHaveLength(1)
        expect($('input[name="key"]').attr('value')).toBe(key)

        if (typeof name === 'string') {
          expect($('input#name').attr('value')).toBe(name)
        }

        expect(createCalls()).toHaveLength(0)
      }
    )

    test(
      'shows the form again with the same name, an error summary and ' +
        'Try again at the same address when the backend is unavailable',
      async () => {
        backend()

        const key = await shownKey()

        backend({
          [`POST ${ADD_PATH}`]: reply(502, { code: 'upstream-unavailable' })
        })

        const response = await post(NEW_URL, { key, name: 'local-dev' })
        const $ = load(response.result)

        expect(response.statusCode).toBe(statusCodes.serviceUnavailable)
        expect($('title').text()).toContain('Error: Create a client secret')
        expect(text($, '.govuk-error-summary')).toContain(
          'We could not create a client secret just now. Try again in a moment.'
        )
        expect($('.govuk-error-summary a').attr('href')).toBe(
          '#create-client-secret'
        )
        expect($('input#name').attr('value')).toBe('local-dev')
        expect($('input[name="key"]').attr('value')).toBe(key)
        expect($('main form').attr('action')).toBeUndefined()
        expect(
          $('input#name').closest('.govuk-form-group--error')
        ).toHaveLength(0)

        // Trying again is the form's own post, to the same address, with the
        // same key.
        backend()

        const again = await post(NEW_URL, { key, name: 'local-dev' })

        expect(again.statusCode).toBe(statusCodes.seeOther)
        expect(keySent(createCalls().at(-1))).toBe(key)
      }
    )

    test(
      'does not show a name that is ' + 'not valid to a member, who is 403',
      async () => {
        backend({ role: 'member' })

        const response = await post(NEW_URL, {
          key: randomUUID(),
          name: 'a'.repeat(31)
        })

        expect(response.statusCode).toBe(statusCodes.forbidden)
        expect(createCalls()).toHaveLength(0)
      }
    )

    test(
      'sends the same key when the same form is submitted twice, and ' +
        'another when the form is shown again',
      async () => {
        backend()

        const key = await shownKey()

        await post(NEW_URL, { key })
        await post(NEW_URL, { key })
        await post(NEW_URL, { key: await shownKey() })

        const keys = createCalls().map(keySent)

        expect(keys[0]).toBe(key)
        expect(keys[1]).toBe(key)
        expect(keys[2]).not.toBe(key)
      }
    )

    test('refuses a post without the CSRF token', async () => {
      backend()

      const response = await server.inject({
        method: 'POST',
        url: NEW_URL,
        headers: { cookie: cookieHeader(cookies) },
        payload: { key: await shownKey() }
      })

      expect(response.statusCode).toBe(statusCodes.forbidden)
      expect(createCalls()).toHaveLength(0)
    })

    test.each([
      ['no key', {}],
      ['a key that is not a version 4 UUID', { key: 'not-a-key' }],
      ['two keys', { key: ['a', 'b'] }]
    ])(
      'shows the form again, to be given a key, for %s, and asks the ' +
        'backend for nothing',
      async (_name, payload) => {
        backend()

        const response = await post(NEW_URL, payload)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(NEW_URL)
        expect(createCalls()).toHaveLength(0)
      }
    )

    test.each(['test', 'nowhere'])(
      'is 404 for %s, which is not an available environment, with or ' +
        'without a key',
      async (slug) => {
        backend()

        const url = `${OVERVIEW_URL}/${slug}/client-secrets/new`

        for (const payload of [{ key: await shownKey() }, {}]) {
          const { statusCode } = await post(url, payload)

          expect(statusCode).toBe(statusCodes.notFound)
        }

        expect(createCalls()).toHaveLength(0)
      }
    )

    test.each([
      [
        'client-secrets-not-allowed',
        'Client secrets are not available in Development. Applications ' +
          'there use a passwordless credential.'
      ],
      [
        'credential-limit-reached',
        'Your team already has the most client secrets it can in ' +
          'Development. Revoke one, or wait for one to expire, to create ' +
          'another.'
      ],
      [
        'environment-not-set-up',
        'Add a model in Development first. You can create a client ' +
          'secret once it is set up.'
      ],
      [
        'admin-required',
        'Only a team admin can create a client secret in Development.'
      ],
      [
        'idempotency-key-reused',
        'That request could not be used to create a client secret in ' +
          'Development. Try creating it again.'
      ],
      [
        'credentials-disabled',
        'You cannot create a client secret in Development while your ' +
          'team’s credentials are disabled there.'
      ]
    ])(
      'says %s in words, as a banner on the environment’s page',
      async (code, message) => {
        backend({ [`POST ${ADD_PATH}`]: reply(409, { code, message: 'x' }) })

        const { response, jar } = await created()

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(INFRADEV_PAGE_URL)

        const page = await get(INFRADEV_PAGE_URL, jar)

        expect(
          text(load(page.result), '[data-testid="team-notification"]')
        ).toContain(message)
        // Said once.
        expect(
          load((await get(INFRADEV_PAGE_URL, jar)).result)(
            '[data-testid="team-notification"]'
          )
        ).toHaveLength(0)
      }
    )

    test(
      'says a member cannot, when the ' + 'backend refuses them with 403',
      async () => {
        backend({
          role: 'user',
          [`POST ${ADD_PATH}`]: reply(403, { code: 'admin-required' })
        })

        // A member is not shown the form, so this is a post made without it.
        const response = await post(NEW_URL, { key: randomUUID() })

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(INFRADEV_PAGE_URL)

        const page = await get(
          INFRADEV_PAGE_URL,
          mergeCookies({ ...cookies }, response)
        )

        expect(
          text(load(page.result), '[data-testid="team-notification"]')
        ).toContain(
          'Only a team admin can create a client secret in Development.'
        )
      }
    )

    test('is 404 for a person who is not a member', async () => {
      backend()

      const key = await shownKey()

      backend({ [`POST ${ADD_PATH}`]: NOT_MEMBER })

      const response = await post(NEW_URL, { key })

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect(text(load(response.result), 'h1')).toBe('Page not found')
    })

    test('is 404 when the backend does not offer the environment', async () => {
      backend()

      const key = await shownKey()

      backend({
        [`POST ${ADD_PATH}`]: reply(404, {
          code: 'environment-not-available'
        })
      })

      const response = await post(NEW_URL, { key })

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect(text(load(response.result), 'h1')).toBe('Page not found')
    })

    test(
      'says it could not read the environment when the form cannot be ' +
        'shown again',
      async () => {
        backend()

        const key = await shownKey()

        backend({
          [`POST ${ADD_PATH}`]: reply(502, { code: 'upstream-unavailable' }),
          [`GET ${TEAM_PATH}/environments/infradev`]: reply(502, {
            code: 'upstream-unavailable'
          })
        })

        const response = await post(NEW_URL, { key })

        expect(response.statusCode).toBe(statusCodes.serviceUnavailable)
        expect(text(load(response.result), 'main')).toContain(
          'We could not read Development just now.'
        )
      }
    )

    test(
      'keeps the key and name when the form cannot be read again, and ' +
        'uses them when the page is opened again, so a request that was ' +
        'made is not made twice',
      async () => {
        backend()

        const key = await shownKey()

        backend({
          [`POST ${ADD_PATH}`]: reply(502, { code: 'upstream-unavailable' }),
          [`GET ${TEAM_PATH}/environments/infradev`]: reply(502, {
            code: 'upstream-unavailable'
          })
        })

        const timedOut = await post(NEW_URL, { key, name: 'local-dev' })

        expect(timedOut.statusCode).toBe(statusCodes.serviceUnavailable)

        backend()

        const $ = load((await get(NEW_URL)).result)

        expect($('input[name="key"]').attr('value')).toBe(key)
        expect($('input[name="name"]').attr('value')).toBe('local-dev')

        await post(NEW_URL, {
          key: $('input[name="key"]').attr('value'),
          name: $('input[name="name"]').attr('value')
        })
        const [, second] = createCalls()

        expect(keySent(second)).toBe(key)
        expect(JSON.parse(second[1].body)).toEqual({ name: 'local-dev' })
      }
    )

    test(
      'shows the form again with its key when the team is now full, as ' +
        'the request that timed out may be the one that filled the last ' +
        'place',
      async () => {
        backend()

        const key = await shownKey()

        backend({
          [`POST ${ADD_PATH}`]: reply(502, { code: 'upstream-unavailable' }),
          environment: { clientSecrets: clientSecretsOf([], { used: 3 }) }
        })

        const timedOut = await post(NEW_URL, { key })

        expect(timedOut.statusCode).toBe(statusCodes.serviceUnavailable)

        const again = await get(NEW_URL)

        expect(again.statusCode).toBe(statusCodes.ok)
        expect(load(again.result)('input[name="key"]').attr('value')).toBe(key)
      }
    )

    test(
      'is a refusal, not a form, when the team is full and no create is ' +
        'waiting to be answered',
      async () => {
        backend({
          environment: { clientSecrets: clientSecretsOf([], { used: 3 }) }
        })

        const { statusCode } = await get(NEW_URL)

        expect(statusCode).toBe(statusCodes.conflict)
      }
    )

    test(
      'does not keep a create the backend refused for good, so the next ' +
        'one has a key of its own',
      async () => {
        backend()

        const key = await shownKey()

        backend({
          [`POST ${ADD_PATH}`]: reply(409, {
            code: 'credential-limit-reached',
            message: 'x'
          })
        })
        await post(NEW_URL, { key, name: 'local-dev' })

        backend()

        const $ = load((await get(NEW_URL)).result)

        expect($('input[name="key"]').attr('value')).not.toBe(key)
        expect($('input[name="name"]').attr('value')).toBeUndefined()
      }
    )

    test(
      'says why it cannot be created when the backend failed and the ' +
        'environment no longer allows one',
      async () => {
        backend()

        const key = await shownKey()

        backend({
          [`POST ${ADD_PATH}`]: reply(502, { code: 'upstream-unavailable' }),
          environment: {
            clientSecrets: clientSecretsOf([], { allowed: false })
          }
        })

        const response = await post(NEW_URL, { key })

        expect(response.statusCode).toBe(statusCodes.conflict)
      }
    )

    test(
      'is a fault, not a page, for ' + 'a refusal it cannot explain',
      async () => {
        backend({
          [`POST ${ADD_PATH}`]: reply(400, { code: 'validation-error' })
        })

        const { response } = await created()

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )
  })

  describe('the old addresses of the create journey', () => {
    test.each([
      ['the form', ADD_URL],
      ['the result', ADDED_URL]
    ])(
      '%s moves permanently to the page that names it, keeping the query',
      async (_what, old) => {
        const { statusCode, headers } = await get(`${old}?x=1`)

        expect(statusCode).toBe(statusCodes.movedPermanently)
        expect(headers.location).toBe(`${NEW_URL}?x=1`)
      }
    )

    test('has no old POST: the form posts to the new address', async () => {
      backend()

      const { statusCode } = await post(ADD_URL, { key: randomUUID() })

      expect(statusCode).toBe(statusCodes.notFound)
      expect(createCalls()).toHaveLength(0)
    })
  })

  describe('then "Your client secret", at once', () => {
    test(
      'shows the secret in a block, with the warning, Copy secret, when ' +
        'it expires and a green button to the environment, never cached ' +
        'and never logged',
      async () => {
        backend()
        watching = true

        const { jar } = await created()
        const response = await get(REVEALED_URL, jar)
        const $ = load(response.result)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(response.headers['cache-control']).toContain('no-store')
        expect(text($, 'h1')).toBe('Your client secret')
        expect($('title').text()).toContain('Your client secret')
        expect($('title').text()).not.toContain(SECRET)
        expectTeamBar($)
        expect(text($, '.govuk-warning-text')).toContain(
          'Copy it now. To see it again, you’ll need to give a reason.'
        )
        expect(text($, '[data-testid="show-secret-value"]')).toBe(SECRET)
        expect(text($, '[data-testid="show-secret-copy"]')).toBe('Copy secret')
        expect(text($, '[data-testid="show-secret-expiry"]')).toBe(
          'It expires on 14 February 2027.'
        )
        expect(text($, '[data-testid="show-secret-continue"]')).toBe(
          'Go to Development'
        )
        expect($('[data-testid="show-secret-continue"]').attr('href')).toBe(
          INFRADEV_PAGE_URL
        )
        // No "shown once" (D12), and no placeholder notice for a real secret.
        expect($('main').text()).not.toMatch(/shown once/i)
        expect($('[data-testid="placeholder-credential-notice"]')).toHaveLength(
          0
        )

        // Gone once shown: not in the session, not on the page it returns to,
        // not in a log.
        const again = await get(REVEALED_URL, jar)

        expect(again.statusCode).toBe(statusCodes.seeOther)
        expect(again.headers.location).toBe(INFRADEV_PAGE_URL)

        const back = await get(
          INFRADEV_PAGE_URL,
          mergeCookies({ ...jar }, again)
        )

        expect(back.result).not.toContain(SECRET)
        expect(
          load(back.result)('[data-testid="team-notification"]')
        ).toHaveLength(0)
        expect(JSON.stringify(logged)).not.toContain(SECRET)
      }
    )

    test(
      'is not taken by a visit to the personal credential page between ' +
        'the create and the page, which share a slot but not a credential',
      async () => {
        backend()

        const { jar } = await created()
        const personal = await get('/keys/new/ready', jar)

        // Nothing issued for a personal key: it goes back to Your keys, and
        // leaves the team secret to be shown.
        expect(personal.statusCode).toBe(statusCodes.found)

        const response = await get(
          REVEALED_URL,
          mergeCookies({ ...jar }, personal)
        )

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text(load(response.result), '[data-testid="show-secret-value"]'))
          .toBe(SECRET)
      }
    )

    describe('with a personal key made before either result is shown', () => {
      const PERSONAL_ID = '64b7f0a1c2d3e4f5a6b7c8d1'
      const PERSONAL_SECRET = 'personal_mock_secret'
      const PERSONAL_REVEALED_URL = `/keys/${PERSONAL_ID}/revealed`

      function personalKeyBackend () {
        backend({
          [`GET /v1/credentials/${PERSONAL_ID}`]: {
            _id: PERSONAL_ID,
            tier: 'research',
            status: 'active',
            modelSlug: 'gpt-4o',
            expiresAt: '2027-02-14T00:00:00.000Z'
          },
          [`POST /v1/credentials/${PERSONAL_ID}/reveal`]: {
            secret: PERSONAL_SECRET
          }
        })
      }

      // A person asks for their own key to be shown, and has not been shown.
      async function personalKeyAsked (jar) {
        const response = await post(
          `/keys/${PERSONAL_ID}/view`,
          { reason: 'Debugging' },
          jar
        )

        expect(response.statusCode).toBe(statusCodes.seeOther)

        return mergeCookies({ ...jar }, response)
      }

      async function shown (url, jar) {
        const response = await get(url, jar)

        expect(response.statusCode).toBe(statusCodes.ok)

        return {
          secret: text(
            load(response.result),
            '[data-testid="show-secret-value"]'
          ),
          jar: mergeCookies({ ...jar }, response)
        }
      }

      test(
        'is still shown, once, when the secret was made first and the ' +
          'key second',
        async () => {
          personalKeyBackend()

          const { jar: made } = await created()
          const jar = await personalKeyAsked(made)

          const team = await shown(REVEALED_URL, jar)
          const personal = await shown(PERSONAL_REVEALED_URL, team.jar)

          expect(team.secret).toBe(SECRET)
          expect(personal.secret).toBe(PERSONAL_SECRET)

          // Each is shown once.
          expect((await get(REVEALED_URL, personal.jar)).statusCode).toBe(
            statusCodes.seeOther
          )
          expect(
            (await get(PERSONAL_REVEALED_URL, personal.jar)).statusCode
          ).toBe(statusCodes.seeOther)
        }
      )

      test(
        'is still shown, once, when the key was made first and the ' +
          'secret second',
        async () => {
          personalKeyBackend()

          const asked = await personalKeyAsked(cookies)
          const key = load((await get(NEW_URL, asked)).result)(
            'input[name="key"]'
          ).attr('value')
          const response = await post(NEW_URL, { key }, asked)
          const jar = mergeCookies({ ...asked }, response)

          const personal = await shown(PERSONAL_REVEALED_URL, jar)
          const team = await shown(REVEALED_URL, personal.jar)

          expect(personal.secret).toBe(PERSONAL_SECRET)
          expect(team.secret).toBe(SECRET)
          expect((await get(REVEALED_URL, team.jar)).statusCode).toBe(
            statusCodes.seeOther
          )
        }
      )
    })

    test('names no name: the page is the secret, not the form', async () => {
      backend({
        [`POST ${ADD_PATH}`]: reply(201, {
          ...ADDED,
          credential: { ...ADDED.credential, name: 'local-dev' }
        })
      })

      const { jar } = await created()
      const $ = load((await get(REVEALED_URL, jar)).result)

      expect($('main .govuk-summary-list')).toHaveLength(0)
      expect($('main input[name="name"]')).toHaveLength(0)
    })

    test(
      'is the secret of the first answer when a double submit made the ' +
        'second a replay, with no value of its own',
      async () => {
        let calls = 0

        backend({
          [`POST ${ADD_PATH}`]: () =>
            ++calls === 1 ? reply(201, ADDED) : reply(200, REPLAY)
        })

        const key = await shownKey()
        const first = await post(NEW_URL, { key })
        const second = await post(
          NEW_URL,
          { key },
          mergeCookies({ ...cookies }, first)
        )

        expect(second.statusCode).toBe(statusCodes.seeOther)
        expect(second.headers.location).toBe(REVEALED_URL)

        const shown = await get(
          REVEALED_URL,
          mergeCookies(mergeCookies({ ...cookies }, first), second)
        )

        expect(
          text(load(shown.result), '[data-testid="show-secret-value"]')
        ).toBe(SECRET)
      }
    )

    test(
      'goes back to the environment, with nothing said, for a replay ' +
        'after the secret was taken',
      async () => {
        let calls = 0

        backend({
          [`POST ${ADD_PATH}`]: () =>
            ++calls === 1 ? reply(201, ADDED) : reply(200, REPLAY)
        })

        const key = await shownKey()
        const first = await post(NEW_URL, { key })
        const jar = mergeCookies({ ...cookies }, first)

        await get(REVEALED_URL, jar)

        const second = await post(NEW_URL, { key }, jar)
        const next = await get(REVEALED_URL, mergeCookies(jar, second))

        expect(second.headers.location).toBe(REVEALED_URL)
        expect(next.statusCode).toBe(statusCodes.seeOther)
        expect(next.headers.location).toBe(INFRADEV_PAGE_URL)

        const page = await get(INFRADEV_PAGE_URL, mergeCookies(jar, next))

        expect(
          load(page.result)('[data-testid="team-notification"]')
        ).toHaveLength(0)
      }
    )

    test(
      'says the secret is a placeholder, under the expiry line, when the ' +
        'mock issuer made it',
      async () => {
        backend({
          'GET /v1/credentials/cred-9': { ...CREDENTIAL, issuerKey: 'mock' }
        })

        const { jar } = await created()
        const $ = load((await get(REVEALED_URL, jar)).result)

        expect(
          text($, '[data-testid="placeholder-credential-notice"]')
        ).toContain('This client secret is a placeholder.')
        expect(
          $('[data-testid="show-secret-expiry"]').nextAll(
            '[data-testid="placeholder-credential-notice"]'
          )
        ).toHaveLength(1)
        expect(text($, '[data-testid="show-secret-value"]')).toBe(SECRET)
      }
    )

    test('leaves the expiry line out for a secret with none', async () => {
      backend({
        [`POST ${ADD_PATH}`]: reply(201, {
          ...ADDED,
          credential: { ...ADDED.credential, expiresAt: null }
        })
      })

      const { jar } = await created()
      const $ = load((await get(REVEALED_URL, jar)).result)

      expect($('[data-testid="show-secret-expiry"]')).toHaveLength(0)
      expect($('body').text()).not.toMatch(/Does not expire|Stops working/)
    })

    test(
      'is not shown to a person who is no longer an admin, and is left ' +
        'for an admin to see',
      async () => {
        backend()

        const { jar } = await created()

        backend({ role: 'user' })

        const refused = await get(REVEALED_URL, jar)

        expect(refused.statusCode).toBe(statusCodes.notFound)
        expect(refused.result).not.toContain(SECRET)

        backend()

        expect(
          text(
            load((await get(REVEALED_URL, jar)).result),
            '[data-testid="show-secret-value"]'
          )
        ).toBe(SECRET)
      }
    )

    test(
      'is not shown at another environment’s address, which leaves it ' +
        'for its own',
      async () => {
        config.set('teamEnvironments', ['infradev', 'qa'])
        backend()

        const { jar } = await created()
        const other = await get(`${QA_URL}/client-secrets/cred-9/revealed`, jar)

        expect(other.statusCode).toBe(statusCodes.notFound)
        expect(other.result).not.toContain(SECRET)
        expect(
          text(
            load((await get(REVEALED_URL, jar)).result),
            '[data-testid="show-secret-value"]'
          )
        ).toBe(SECRET)
      }
    )

    test(
      'keeps the secret to show when the credential cannot be read, says ' +
        'so with a Try again to the same address, and does not show it then',
      async () => {
        backend({
          'GET /v1/credentials/cred-9': reply(502, {
            code: 'upstream-unavailable'
          })
        })

        const { jar } = await created()
        const failed = await get(REVEALED_URL, jar)
        const $failed = load(failed.result)

        expect(failed.statusCode).toBe(statusCodes.serviceUnavailable)
        expect(failed.result).not.toContain(SECRET)
        expect(text($failed, 'h1')).toBe(
          'Client secrets are not available just now'
        )
        expect($failed('main a.govuk-button').text().trim()).toBe('Try again')
        expect($failed('main a.govuk-button').attr('href')).toBe(REVEALED_URL)

        backend()

        const shown = await get(REVEALED_URL, jar)

        expect(
          text(load(shown.result), '[data-testid="show-secret-value"]')
        ).toBe(SECRET)
      }
    )
  })
})
