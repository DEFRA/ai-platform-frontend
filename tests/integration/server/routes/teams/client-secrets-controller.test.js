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
  detail,
  operationsAnswer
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
const TEAM_URL = `/teams/${sampleTeam.slug}`
// Where a client secret's pages go back to: the page of its environment.
const ENVIRONMENT_URL = INFRADEV_URL
const CREDENTIAL_ID = '64b7f0a1c2d3e4f5a6b7c8d1'
// A personal key's id: real ones are 24 hexadecimal characters.
const KEY_ID = '64b7f0a1c2d3e4f5a6b7c8e1'
const SECRETS_URL = `${ENVIRONMENT_URL}/client-secrets`
const SECRET_URL = `${SECRETS_URL}/${CREDENTIAL_ID}`
const CREDENTIAL_PATH = `/v1/credentials/${CREDENTIAL_ID}`
const NOT_FOUND = reply(404, { code: 'not-found', message: 'Not Found' })

const credential = {
  _id: CREDENTIAL_ID,
  tier: 'team',
  teamId: 'team-1',
  environment: 'infradev',
  status: 'active',
  keyHint: 'ab12',
  allowedDeployments: ['gpt-4o', 'gpt-4-1-nano'],
  expiresAt: null
}

function text ($, selector) {
  return $(selector).text().replace(/\s+/g, ' ').trim()
}

describe('client secrets', () => {
  const configured = config.get('teamEnvironments')
  let server
  let cookies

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
    cookies = await signInViaOidc(server, fetchMock)
  })

  afterEach(() => {
    config.set('teamEnvironments', configured)
  })

  // What a person's environment page and these pages read. `role: null` is a
  // person who is not on the team, such as one with only their own keys.
  function backend ({ role = 'admin', current = credential, ...routes } = {}) {
    mockApi(fetchMock, {
      [`GET ${TEAM_PATH}`]: role ? teamWithMembers(role) : NOT_FOUND,
      [`GET ${CREDENTIAL_PATH}`]: current,
      'GET /v1/models': { items: [sampleModel, nanoModel] },
      [`GET ${TEAM_PATH}/deployments`]: { items: [] },
      [`GET ${TEAM_PATH}/environments/infradev`]: detail(),
      [`GET ${TEAM_PATH}/operations`]: operationsAnswer(),
      'GET /v1/credentials': { items: [current] },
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

  function post (url, payload = {}, jar = cookies) {
    return server.inject({
      method: 'POST',
      url,
      headers: { cookie: cookieHeader(jar) },
      payload: { crumb: jar.crumb, ...payload }
    })
  }

  function calledWith (method, text) {
    return fetchMock.mock.calls.some(
      ([url, init]) => url.includes(text) && init.method === method
    )
  }

  describe('who can reach it', () => {
    test.each([
      ['view', 'GET'],
      ['view', 'POST'],
      ['revealed', 'GET'],
      ['rotate', 'GET'],
      ['rotate', 'POST'],
      ['revoke', 'GET'],
      ['revoke', 'POST']
    ])(
      '%s (%s) is not found for a member who is not an admin',
      async (step, method) => {
        backend({ role: 'user' })

        const response =
          method === 'GET'
            ? await get(`${SECRET_URL}/${step}`)
            : await post(`${SECRET_URL}/${step}`, {
              reason: 'Debugging a failed call'
            })

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(response.result).toContain('Client secret not found')
        expect(calledWith('POST', '/reveal')).toBe(false)
        expect(calledWith('POST', '/rotate')).toBe(false)
        expect(calledWith('DELETE', '/v1/credentials')).toBe(false)
      }
    )

    test(
      'is not found for a person who is not on the team, such as one ' +
        'with only their own keys',
      async () => {
        backend({ role: null })

        const { statusCode, result } = await get(`${SECRET_URL}/view`)

        expect(statusCode).toBe(statusCodes.notFound)
        expect(result).toContain('Client secret not found')
        expect(
          fetchMock.mock.calls.some(([url]) => url.includes(CREDENTIAL_PATH))
        ).toBe(false)
      }
    )

    test.each([
      [
        'another team’s client secret',
        { current: { ...credential, teamId: 'team-2' } }
      ],
      ['a personal key', { current: { ...credential, tier: 'research' } }],
      ['one that does not exist', { [`GET ${CREDENTIAL_PATH}`]: NOT_FOUND }]
    ])('is not found for %s, even for an admin', async (_what, overrides) => {
      backend(overrides)

      const { statusCode } = await get(`${SECRET_URL}/view`)

      expect(statusCode).toBe(statusCodes.notFound)
    })

    test(
      'is not found at the address of another environment, which does ' +
        'not hold it',
      async () => {
        config.set('teamEnvironments', ['infradev', 'qa'])
        backend()

        const other = `${OVERVIEW_URL}/test/client-secrets/${CREDENTIAL_ID}`

        for (const step of ['view', 'rotate', 'revoke', 'revealed']) {
          const { statusCode, result } = await get(`${other}/${step}`)

          expect(statusCode).toBe(statusCodes.notFound)
          expect(result).toContain('Client secret not found')
        }
      }
    )

    test.each(['nowhere', 'sandbox', 'test'])(
      'is Page not found for %s, which is not an available environment, ' +
        'before the backend is asked',
      async (environment) => {
        backend()

        const { statusCode, result } = await get(
          `${OVERVIEW_URL}/${environment}/client-secrets/${CREDENTIAL_ID}/view`
        )

        expect(statusCode).toBe(statusCodes.notFound)
        expect(text(load(result), 'h1')).toBe('Page not found')
        expect(
          fetchMock.mock.calls.some(([url]) => url.includes(CREDENTIAL_PATH))
        ).toBe(false)
      }
    )

    test('fails rather than hiding a backend fault', async () => {
      backend({
        [`GET ${CREDENTIAL_PATH}`]: reply(502, { code: 'upstream-unavailable' })
      })

      const { statusCode } = await get(`${SECRET_URL}/view`)

      expect(statusCode).toBe(statusCodes.internalServerError)
    })

    test('is for signed-in people only', async () => {
      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url: `${SECRET_URL}/view`
      })

      expect(statusCode).toBe(302)
      expect(headers.location).toContain('/sign-in')
    })
  })

  describe('showing it', () => {
    test(
      'asks an admin why, names the environment and the team, and goes ' +
        'back to the environment page',
      async () => {
        backend()

        const { statusCode, result } = await get(`${SECRET_URL}/view`)

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain(
          'View the Development client secret for Flood Risk Team'
        )
        expect(result).toContain('Why do you need to see this?')
        expect(result).toContain(
          `<a href="${ENVIRONMENT_URL}" class="govuk-back-link">Back</a>`
        )
      }
    )

    test('asks for a reason, keeping what was typed', async () => {
      backend()

      const { statusCode, result } = await post(`${SECRET_URL}/view`, {
        reason: '   '
      })

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(result).toContain('There is a problem')
      expect(result).toContain('Enter why you need to see this')
      expect(calledWith('POST', '/reveal')).toBe(false)
    })

    test(
      'keeps a client secret that is not the admin’s to show as not ' +
        'found when the reason is missing',
      async () => {
        backend({ role: 'user' })

        const { statusCode } = await post(`${SECRET_URL}/view`, { reason: '' })

        expect(statusCode).toBe(statusCodes.notFound)
      }
    )

    test(
      'reveals it once on "Your client secret", with the reason ' +
        'recorded, never cached',
      async () => {
        backend({
          [`POST ${CREDENTIAL_PATH}/reveal`]: { secret: 'full_client_secret' }
        })

        const revealed = await post(`${SECRET_URL}/view`, {
          reason: 'Setting up our pipeline'
        })

        expect(revealed.statusCode).toBe(statusCodes.seeOther)
        expect(revealed.headers.location).toBe(`${SECRET_URL}/revealed`)

        const [, init] = fetchMock.mock.calls.find(
          ([url, options]) =>
            url.includes(`${CREDENTIAL_PATH}/reveal`) &&
            options.method === 'POST'
        )

        expect(JSON.parse(init.body)).toEqual({
          reason: 'Setting up our pipeline'
        })

        const jar = mergeCookies(cookies, revealed)
        const page = await get(`${SECRET_URL}/revealed`, jar)
        const $ = load(page.result)

        expect(page.statusCode).toBe(statusCodes.ok)
        expect(page.headers['cache-control']).toContain('no-store')
        expect(text($, 'h1')).toBe('Your client secret')
        expect(text($, '[data-testid="show-secret-value"]')).toBe(
          'full_client_secret'
        )
        expect(text($, '.govuk-warning-text')).toContain(
          'Copy it now. To see it again, you’ll need to give a reason.'
        )
        expect(text($, '[data-testid="show-secret-copy"]')).toBe('Copy secret')
        expect(text($, '[data-testid="show-secret-continue"]')).toBe(
          'Go to Development'
        )
        expect($('[data-testid="show-secret-continue"]').attr('href')).toBe(
          ENVIRONMENT_URL
        )
        // Said "shown once" nowhere (D12), and no expiry line for no expiry.
        expect($('main').text()).not.toMatch(/shown once/i)
        expect($('[data-testid="show-secret-expiry"]')).toHaveLength(0)

        const again = await get(
          `${SECRET_URL}/revealed`,
          mergeCookies(jar, page)
        )

        expect(again.statusCode).toBe(statusCodes.seeOther)
        expect(again.headers.location).toBe(ENVIRONMENT_URL)
      }
    )

    test('says when it expires, when it does', async () => {
      backend({
        current: { ...credential, expiresAt: '2027-02-14T00:00:00.000Z' },
        [`POST ${CREDENTIAL_PATH}/reveal`]: { secret: 'full_client_secret' }
      })

      const revealed = await post(`${SECRET_URL}/view`, { reason: 'Testing' })
      const page = await get(
        `${SECRET_URL}/revealed`,
        mergeCookies(cookies, revealed)
      )

      expect(
        text(load(page.result), '[data-testid="show-secret-expiry"]')
      ).toBe('It expires on 14 February 2027.')
    })

    test(
      'warns that a mocked secret will not work against the gateway, ' +
        'under the expiry line',
      async () => {
        backend({
          current: {
            ...credential,
            issuerKey: 'mock',
            expiresAt: '2027-02-14T00:00:00.000Z'
          },
          [`POST ${CREDENTIAL_PATH}/reveal`]: { secret: 'full_client_secret' }
        })

        const revealed = await post(`${SECRET_URL}/view`, { reason: 'Testing' })
        const page = await get(
          `${SECRET_URL}/revealed`,
          mergeCookies(cookies, revealed)
        )
        const $ = load(page.result)

        expect(
          text($, '[data-testid="placeholder-credential-notice"]')
        ).toContain('This client secret is a placeholder.')
        expect(
          $('[data-testid="show-secret-expiry"]').nextAll(
            '[data-testid="placeholder-credential-notice"]'
          )
        ).toHaveLength(1)
      }
    )

    test('says nothing of a placeholder for a real secret', async () => {
      backend({
        [`POST ${CREDENTIAL_PATH}/reveal`]: { secret: 'full_client_secret' }
      })

      const revealed = await post(`${SECRET_URL}/view`, { reason: 'Testing' })
      const page = await get(
        `${SECRET_URL}/revealed`,
        mergeCookies(cookies, revealed)
      )

      expect(
        load(page.result)('[data-testid="placeholder-credential-notice"]')
      ).toHaveLength(0)
    })

    test(
      'does not show a secret revealed ' + 'for another client secret',
      async () => {
        backend({
          'GET /v1/credentials/cred-2': { ...credential, _id: 'cred-2' },
          [`POST ${CREDENTIAL_PATH}/reveal`]: { secret: 'full_client_secret' }
        })

        const revealed = await post(`${SECRET_URL}/view`, { reason: 'Testing' })
        const page = await get(
          `${SECRETS_URL}/cred-2/revealed`,
          mergeCookies(cookies, revealed)
        )

        expect(page.statusCode).toBe(statusCodes.seeOther)
        expect(page.result).not.toContain('full_client_secret')
      }
    )

    test(
      'does not show a secret revealed for the same address with no ' +
        'result pending',
      async () => {
        backend()

        const page = await get(`${SECRET_URL}/revealed`)

        expect(page.statusCode).toBe(statusCodes.seeOther)
        expect(page.headers.location).toBe(ENVIRONMENT_URL)
      }
    )

    test.each([
      ['admin-required', 409, 'Only a team admin can view this client secret.'],
      ['credential-revoked', 409, 'This client secret has been revoked.'],
      ['not-found', 404, 'This client secret could not be found.']
    ])(
      'explains a refusal (%s) on the environment page',
      async (code, status, message) => {
        backend({
          [`POST ${CREDENTIAL_PATH}/reveal`]: reply(status, {
            code,
            message: 'No'
          })
        })

        const refused = await post(`${SECRET_URL}/view`, { reason: 'Testing' })

        expect(refused.statusCode).toBe(statusCodes.seeOther)
        expect(refused.headers.location).toBe(ENVIRONMENT_URL)

        const page = await get(ENVIRONMENT_URL, mergeCookies(cookies, refused))

        expect(page.result).toContain(message)
      }
    )

    test('fails rather than hiding a broken backend', async () => {
      backend({
        [`POST ${CREDENTIAL_PATH}/reveal`]: reply(502, {
          code: 'upstream-unavailable'
        })
      })

      const { statusCode } = await post(`${SECRET_URL}/view`, {
        reason: 'Testing'
      })

      expect(statusCode).toBe(statusCodes.internalServerError)
    })
  })

  describe('rotating it', () => {
    test(
      'asks an admin to confirm, on the shared confirm page: the end of ' +
        'the secret, the line, the warning, one red button and Cancel',
      async () => {
        backend()

        const { statusCode, result } = await get(`${SECRET_URL}/rotate`)
        const $ = load(result)

        expect(statusCode).toBe(statusCodes.ok)
        expect(text($, 'h1')).toBe('Rotate the client secret ending ab12?')
        expect($('title').text()).toContain(
          'Rotate the client secret ending ab12?'
        )
        expect(text($, '[data-testid="confirm-action-caption"]')).toBe(
          'Development'
        )
        expect(text($, '[data-testid="confirm-action-line"]')).toBe(
          'You’ll get a new secret on the next page.'
        )
        expect(text($, '.govuk-warning-text')).toContain(
          'Anything using the old secret stops working straight away.'
        )
        expect($('main button')).toHaveLength(1)
        expect(text($, 'main button')).toBe('Rotate client secret')
        expect($('main button').hasClass('govuk-button--warning')).toBe(true)
        expect($('[data-testid="confirm-action-cancel"]').attr('href')).toBe(
          ENVIRONMENT_URL
        )
        expect($('.govuk-back-link').attr('href')).toBe(ENVIRONMENT_URL)
        expect($('input[type="radio"], .govuk-summary-list')).toHaveLength(0)
        expect($('main form input[name="crumb"]')).toHaveLength(1)
        // Nothing is asked of the backend for the models it covers.
        expect(calledWith('GET', '/v1/models')).toBe(false)
      }
    )

    test(
      'rotates it and shows "Your client secret" once, never cached, ' +
        'with no page that says it was rotated',
      async () => {
        backend({
          [`POST ${CREDENTIAL_PATH}/rotate`]: {
            credential: {
              ...credential,
              expiresAt: '2027-05-01T00:00:00.000Z'
            },
            secret: 'new_client_secret'
          }
        })

        const rotated = await post(`${SECRET_URL}/rotate`)

        expect(rotated.statusCode).toBe(statusCodes.seeOther)
        expect(rotated.headers.location).toBe(`${SECRET_URL}/revealed`)

        const jar = mergeCookies(cookies, rotated)
        const page = await get(`${SECRET_URL}/revealed`, jar)
        const $ = load(page.result)

        expect(page.statusCode).toBe(statusCodes.ok)
        expect(page.headers['cache-control']).toContain('no-store')
        expect(text($, 'h1')).toBe('Your client secret')
        expect(text($, '[data-testid="show-secret-value"]')).toBe(
          'new_client_secret'
        )
        expect(text($, '[data-testid="show-secret-expiry"]')).toBe(
          'It expires on 1 May 2027.'
        )
        expect(page.result).not.toContain('Client secret rotated')
        expect(text($, '[data-testid="show-secret-continue"]')).toBe(
          'Go to Development'
        )

        const again = await get(
          `${SECRET_URL}/revealed`,
          mergeCookies(jar, page)
        )

        expect(again.statusCode).toBe(statusCodes.seeOther)
        expect(again.headers.location).toBe(ENVIRONMENT_URL)
      }
    )

    test.each([
      ['rotate', `POST ${CREDENTIAL_PATH}/rotate`],
      ['view', `POST ${CREDENTIAL_PATH}/reveal`]
    ])(
      'shows the Credentials are disabled page, not a banner, when ' +
        'the backend refuses to %s a secret with credentials-disabled',
      async (step, route) => {
        backend({
          [route]: reply(409, {
            code: 'credentials-disabled',
            message: 'Credentials are disabled.'
          })
        })

        const { statusCode, result } = await post(`${SECRET_URL}/${step}`, {
          reason: 'Debugging a failed call'
        })

        expect(statusCode).toBe(statusCodes.conflict)
        expect(result).toContain('Credentials are disabled')
        expect(result).toContain(`href="${OVERVIEW_URL}"`)
      }
    )

    test(
      'says so on the environment page when the backend refuses a ' +
        'person who is no longer an admin',
      async () => {
        backend({
          [`POST ${CREDENTIAL_PATH}/rotate`]: reply(403, {
            code: 'admin-required',
            message: 'No'
          })
        })

        const refused = await post(`${SECRET_URL}/rotate`)

        expect(refused.statusCode).toBe(statusCodes.seeOther)
        expect(refused.headers.location).toBe(ENVIRONMENT_URL)

        const page = await get(ENVIRONMENT_URL, mergeCookies(cookies, refused))

        expect(page.result).toContain(
          'Only a team admin can rotate this client secret.'
        )
      }
    )

    test('says it could not be rotated for any other refusal', async () => {
      backend({
        [`POST ${CREDENTIAL_PATH}/rotate`]: reply(409, {
          code: 'credential-revoked',
          message: 'No'
        })
      })

      const refused = await post(`${SECRET_URL}/rotate`)
      const page = await get(ENVIRONMENT_URL, mergeCookies(cookies, refused))

      expect(page.result).toContain('This client secret could not be rotated.')
    })
  })

  describe('the once-only result page decides who may see it again', () => {
    // A secret is issued by viewing it (with a reason) or by rotating it, and
    // both show it on the same page.
    const issuing = {
      view: {
        issue: (url = SECRET_URL) =>
          post(`${url}/view`, { reason: 'Testing' }),
        routes: (id = CREDENTIAL_ID) => ({
          [`POST /v1/credentials/${id}/reveal`]: { secret: 'team_secret' }
        })
      },
      rotate: {
        issue: (url = SECRET_URL) => post(`${url}/rotate`),
        routes: (id = CREDENTIAL_ID) => ({
          [`POST /v1/credentials/${id}/rotate`]: {
            credential,
            secret: 'team_secret'
          }
        })
      }
    }

    test.each(['view', 'rotate'])(
      'a secret issued by %s is not shown on the page of another team',
      async (how) => {
        backend(issuing[how].routes())

        const issued = await issuing[how].issue()

        backend({
          ...issuing[how].routes(),
          'GET /v1/teams/coastal-team': {
            ...teamWithMembers('admin'),
            team: { _id: 'team-2', slug: 'coastal-team', name: 'Coastal Team' }
          }
        })

        const page = await get(
          '/teams/coastal-team/environments/development/client-secrets/' +
            `${CREDENTIAL_ID}/revealed`,
          mergeCookies(cookies, issued)
        )

        expect(page.statusCode).toBe(statusCodes.notFound)
        expect(page.result).not.toContain('team_secret')
      }
    )

    test.each(['view', 'rotate'])(
      'a secret issued by %s is not shown once the person is no longer an ' +
        'admin',
      async (how) => {
        backend(issuing[how].routes())

        const issued = await issuing[how].issue()

        backend({ role: 'user', ...issuing[how].routes() })

        const page = await get(
          `${SECRET_URL}/revealed`,
          mergeCookies(cookies, issued)
        )

        expect(page.statusCode).toBe(statusCodes.notFound)
        expect(page.result).not.toContain('team_secret')
      }
    )

    test(
      'a personal key just shown is not shown on the page of a team, and ' +
        'is left for the person’s own page',
      async () => {
        const key = {
          _id: KEY_ID,
          tier: 'research',
          modelSlug: 'gpt-4o',
          status: 'active'
        }

        backend({
          [`GET /v1/credentials/${KEY_ID}`]: key,
          [`POST /v1/credentials/${KEY_ID}/reveal`]: { secret: 'personal_key' }
        })

        const issued = await post(`/keys/${KEY_ID}/view`, {
          reason: 'Testing'
        })

        expect(issued.statusCode).toBe(statusCodes.seeOther)

        const page = await get(
          `${SECRETS_URL}/${KEY_ID}/revealed`,
          mergeCookies(cookies, issued)
        )

        expect(page.statusCode).toBe(statusCodes.notFound)
        expect(page.result).not.toContain('personal_key')

        const own = await get(
          `/keys/${KEY_ID}/revealed`,
          mergeCookies(cookies, page)
        )

        expect(own.statusCode).toBe(statusCodes.ok)
        expect(own.result).toContain('personal_key')
      }
    )

    test.each(['view', 'rotate'])(
      'a result issued by %s for one client secret is left for its own ' +
        'page when another’s is opened, and shown there once',
      async (how) => {
        const other = { ...credential, _id: 'cred-2' }
        const otherUrl = `${SECRETS_URL}/cred-2`

        backend({
          'GET /v1/credentials/cred-2': other,
          'POST /v1/credentials/cred-2/reveal': { secret: 'secret_for_b' },
          'POST /v1/credentials/cred-2/rotate': {
            credential: other,
            secret: 'secret_for_b'
          }
        })

        let jar = mergeCookies(cookies, await issuing[how].issue(otherUrl))
        const wrongPage = await get(`${SECRET_URL}/revealed`, jar)

        expect(wrongPage.statusCode).toBe(statusCodes.seeOther)
        expect(wrongPage.headers.location).toBe(ENVIRONMENT_URL)
        expect(wrongPage.result).not.toContain('secret_for_b')

        jar = mergeCookies(jar, wrongPage)

        const rightPage = await get(`${otherUrl}/revealed`, jar)

        expect(rightPage.statusCode).toBe(statusCodes.ok)
        expect(rightPage.result).toContain('secret_for_b')

        const again = await get(
          `${otherUrl}/revealed`,
          mergeCookies(jar, rightPage)
        )

        expect(again.statusCode).toBe(statusCodes.seeOther)
      }
    )

    test(
      'a personal key just shown is left for its own page when a team ' +
        'secret’s result page is opened, and the other way round',
      async () => {
        const key = {
          _id: KEY_ID,
          tier: 'research',
          modelSlug: 'gpt-4o',
          status: 'active'
        }

        backend({
          [`GET /v1/credentials/${KEY_ID}`]: key,
          [`POST /v1/credentials/${KEY_ID}/reveal`]: { secret: 'personal_key' },
          ...issuing.view.routes()
        })

        // A personal key is pending; the team secret's page does not take it.
        let jar = mergeCookies(
          cookies,
          await post(`/keys/${KEY_ID}/view`, { reason: 'Testing' })
        )
        const teamPage = await get(`${SECRET_URL}/revealed`, jar)

        expect(teamPage.statusCode).toBe(statusCodes.seeOther)

        jar = mergeCookies(jar, teamPage)

        const keyPage = await get(`/keys/${KEY_ID}/revealed`, jar)

        expect(keyPage.statusCode).toBe(statusCodes.ok)
        expect(keyPage.result).toContain('personal_key')

        // A team secret is pending; the personal key's page does not take it.
        jar = mergeCookies(jar, keyPage)
        jar = mergeCookies(jar, await issuing.view.issue())

        const wrongKeyPage = await get(`/keys/${KEY_ID}/revealed`, jar)

        expect(wrongKeyPage.statusCode).toBe(statusCodes.seeOther)
        expect(wrongKeyPage.result).not.toContain('team_secret')

        const secretPage = await get(
          `${SECRET_URL}/revealed`,
          mergeCookies(jar, wrongKeyPage)
        )

        expect(secretPage.statusCode).toBe(statusCodes.ok)
        expect(secretPage.result).toContain('team_secret')
      }
    )

    test(
      'a team secret just shown is not ' + 'shown on the personal keys’ page',
      async () => {
        backend(issuing.view.routes())

        const issued = await issuing.view.issue()
        const page = await get(
          `/keys/${CREDENTIAL_ID}/revealed`,
          mergeCookies(cookies, issued)
        )

        expect(page.statusCode).toBe(statusCodes.seeOther)
        expect(page.headers.location).toBe('/keys')
        expect(page.result).not.toContain('team_secret')
      }
    )
  })

  describe('revoking it', () => {
    test(
      'asks an admin to confirm, on the shared confirm page: the end of ' +
        'the secret, a warning, one red button and Cancel, no radios',
      async () => {
        backend()

        const { statusCode, result } = await get(`${SECRET_URL}/revoke`)
        const $ = load(result)

        expect(statusCode).toBe(statusCodes.ok)
        expect(text($, 'h1')).toBe('Revoke the client secret ending ab12?')
        expect($('[data-testid="confirm-action-line"]')).toHaveLength(0)
        expect(text($, '.govuk-warning-text')).toContain(
          'Anything using this secret stops working straight away.'
        )
        expect($('main button')).toHaveLength(1)
        expect(text($, 'main button')).toBe('Revoke client secret')
        expect($('main button').hasClass('govuk-button--warning')).toBe(true)
        expect($('[data-testid="confirm-action-cancel"]').attr('href')).toBe(
          ENVIRONMENT_URL
        )
        expect($('.govuk-back-link').attr('href')).toBe(ENVIRONMENT_URL)
        expect($('input[type="radio"], .govuk-summary-list')).toHaveLength(0)
        expect(calledWith('GET', '/v1/models')).toBe(false)
      }
    )

    test(
      'is not found, rather than a form, for a client secret that is ' +
        'not the admin’s to revoke',
      async () => {
        backend({ role: 'user' })

        const { statusCode } = await post(`${SECRET_URL}/revoke`)

        expect(statusCode).toBe(statusCodes.notFound)
      }
    )

    test(
      'revokes it with no answer to give, and says so on the ' +
        'environment page',
      async () => {
        backend({ [`DELETE ${CREDENTIAL_PATH}`]: reply(204) })

        const revoked = await post(`${SECRET_URL}/revoke`)

        expect(revoked.statusCode).toBe(statusCodes.seeOther)
        expect(revoked.headers.location).toBe(ENVIRONMENT_URL)
        expect(calledWith('DELETE', CREDENTIAL_PATH)).toBe(true)

        const page = await get(ENVIRONMENT_URL, mergeCookies(cookies, revoked))

        expect(page.result).toContain('Client secret revoked.')
        expect(page.result).toContain('govuk-notification-banner--success')
      }
    )

    test(
      'says so on the environment page when the backend refuses a ' +
        'person who is no longer an admin',
      async () => {
        backend({
          [`DELETE ${CREDENTIAL_PATH}`]: reply(403, {
            code: 'admin-required',
            message: 'No'
          })
        })

        const refused = await post(`${SECRET_URL}/revoke`)
        const page = await get(ENVIRONMENT_URL, mergeCookies(cookies, refused))

        expect(page.result).toContain(
          'Only a team admin can revoke this client secret.'
        )
      }
    )

    test('says it could not be revoked for any other refusal', async () => {
      backend({
        [`DELETE ${CREDENTIAL_PATH}`]: reply(404, {
          code: 'not-found',
          message: 'No'
        })
      })

      const refused = await post(`${SECRET_URL}/revoke`)
      const page = await get(ENVIRONMENT_URL, mergeCookies(cookies, refused))

      expect(page.result).toContain('This client secret could not be revoked.')
    })
  })

  describe('the old addresses, which had no environment', () => {
    const OLD_URL = `${TEAM_URL}/client-secrets/${CREDENTIAL_ID}`

    test.each([
      ['view', 'view'],
      ['revealed', 'revealed'],
      ['rotate', 'rotate'],
      ['rotated', 'rotate'],
      ['revoke', 'revoke']
    ])(
      '%s moves permanently to %s in the environment the secret is in',
      async (from, to) => {
        backend()

        const { statusCode, headers } = await get(`${OLD_URL}/${from}`)

        expect(statusCode).toBe(statusCodes.movedPermanently)
        expect(headers.location).toBe(`${SECRET_URL}/${to}`)
      }
    )

    test('keeps the query', async () => {
      backend()

      const { headers } = await get(`${OLD_URL}/view?x=1`)

      expect(headers.location).toBe(`${SECRET_URL}/view?x=1`)
    })

    test('names the environment the secret is in, not the first', async () => {
      config.set('teamEnvironments', ['infradev', 'qa'])
      backend({ current: { ...credential, environment: 'qa' } })

      const { headers } = await get(`${OLD_URL}/revoke`)

      expect(headers.location).toBe(
        `${OVERVIEW_URL}/test/client-secrets/${CREDENTIAL_ID}/revoke`
      )
    })

    test('is Page not found for a secret in an environment with no slug',
      async () => {
        backend({ current: { ...credential, environment: 'elsewhere' } })

        const { statusCode, result } = await get(`${OLD_URL}/view`)

        expect(statusCode).toBe(statusCodes.notFound)
        expect(text(load(result), 'h1')).toBe('Page not found')
      }
    )

    test.each([
      ['a member who is not an admin', { role: 'user' }],
      ['a person who is not on the team', { role: null }],
      [
        'another team’s secret',
        { current: { ...credential, teamId: 'team-2' } }
      ],
      ['one that does not exist', { [`GET ${CREDENTIAL_PATH}`]: NOT_FOUND }]
    ])(
      'is not found for %s, so it says nothing of the secret',
      async (_who, overrides) => {
        backend(overrides)

        const { statusCode, result } = await get(`${OLD_URL}/view`)

        expect(statusCode).toBe(statusCodes.notFound)
        expect(result).toContain('Client secret not found')
      }
    )

    test('has no old POST', async () => {
      backend()

      for (const step of ['view', 'rotate', 'revoke']) {
        const { statusCode } = await post(`${OLD_URL}/${step}`, {
          reason: 'Testing'
        })

        expect(statusCode).toBe(statusCodes.notFound)
      }

      expect(calledWith('POST', '/reveal')).toBe(false)
      expect(calledWith('POST', '/rotate')).toBe(false)
      expect(calledWith('DELETE', '/v1/credentials')).toBe(false)
    })

    test('is for signed-in people only', async () => {
      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url: `${OLD_URL}/view`
      })

      expect(statusCode).toBe(302)
      expect(headers.location).toContain('/sign-in')
    })
  })

  describe('the team bar', () => {
    const TEAMS_PATH = 'GET /v1/teams'
    const teams = (count) => ({
      items: Array.from({ length: count }, (_, index) => ({
        _id: `team-${index + 1}`
      }))
    })

    // Each page of a team's client secret, as the person reaches it.
    const pages = {
      'the view form': {
        routes: {},
        open: () => get(`${SECRET_URL}/view`)
      },
      'the view form with an error': {
        routes: {},
        open: () => post(`${SECRET_URL}/view`, { reason: '   ' })
      },
      'the revoke confirmation': {
        routes: {},
        open: () => get(`${SECRET_URL}/revoke`)
      },
      'the rotate confirmation': {
        routes: {},
        open: () => get(`${SECRET_URL}/rotate`)
      },
      'the revealed secret': {
        routes: {
          [`POST ${CREDENTIAL_PATH}/reveal`]: { secret: 'team_secret' }
        },
        open: async () => {
          const issued = await post(`${SECRET_URL}/view`, { reason: 'Testing' })

          return get(`${SECRET_URL}/revealed`, mergeCookies(cookies, issued))
        }
      },
      'the rotated secret': {
        routes: {
          [`POST ${CREDENTIAL_PATH}/rotate`]: {
            credential,
            secret: 'team_secret'
          }
        },
        open: async () => {
          const issued = await post(`${SECRET_URL}/rotate`)

          return get(`${SECRET_URL}/revealed`, mergeCookies(cookies, issued))
        }
      }
    }

    test.each(Object.keys(pages))(
      '%s names the team and offers Change team to a person in several teams',
      async (name) => {
        backend({ ...pages[name].routes, [TEAMS_PATH]: teams(2) })

        const response = await pages[name].open()
        const $ = load(response.result)

        expect(response.statusCode).toBeLessThan(statusCodes.notFound)
        expect($('[data-testid="team-bar-name"]').text()).toBe(sampleTeam.name)
        expect($('[data-testid="team-bar-change"]').attr('href')).toBe('/teams')
      }
    )

    test.each(Object.keys(pages))(
      '%s leaves out Change team for a person in one team',
      async (name) => {
        backend({ ...pages[name].routes, [TEAMS_PATH]: teams(1) })

        const response = await pages[name].open()
        const $ = load(response.result)

        expect($('[data-testid="team-bar-name"]').text()).toBe(sampleTeam.name)
        expect($('[data-testid="team-bar-change"]')).toHaveLength(0)
      }
    )
  })
})
