import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi, reply } from '../../../../fixtures/api-mock.js'
import {
  cookieHeader,
  mergeCookies,
  signInViaOidc
} from '../../../../fixtures/oidc-session-helpers.js'
import {
  CHECK_URL,
  CURRENT_SETTINGS,
  DEPLOY_API,
  DEPLOY_URL,
  EARLIER_SETTINGS,
  NEWER_SETTINGS,
  OLDEST_SETTINGS,
  OPERATION_ID,
  OPERATION_URL,
  PLATFORM_API,
  PLATFORM_URL,
  QA_CHECK_URL,
  QA_DEPLOY_API,
  QA_DEPLOY_URL,
  QA_RELEASES_API,
  QA_SETTINGS_API,
  RELEASES_API,
  SETTINGS_API,
  platformEnvironment,
  platformRead,
  platformRelease,
  platformSettings,
  qaReleasesRead,
  qaSettingsRead,
  releasesRead,
  settingsRead
} from '../../../../fixtures/platform-helpers.js'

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

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const MAX_REASON = 500

const FORBIDDEN = reply(403, {
  statusCode: 403,
  error: 'Forbidden',
  message: 'Forbidden',
  code: 'platform-admin-required'
})
const BAD_GATEWAY = reply(502, {
  statusCode: 502,
  code: 'upstream-unavailable',
  message: 'Bad gateway'
})

function refusal (status, code) {
  return reply(status, { statusCode: status, code, message: code })
}

const ACCEPTED = {
  operation: {
    id: OPERATION_ID,
    state: 'requested',
    environment: 'infradev',
    release: 'v0.15.0',
    previousRelease: 'v0.14.0',
    order: 'in-order'
  }
}

function text (root, selector) {
  const found =
    typeof root === 'function' ? root(selector) : root.find(selector)

  return found.text().replace(/\s+/g, ' ').trim()
}

describe('the admin Platform deploy journey', () => {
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
    config.set('teamEnvironments', ['infradev', 'qa'])
    cookies = await signInViaOidc(server, fetchMock, { isPlatformAdmin: true })
  })

  function backend (routes = {}) {
    mockApi(fetchMock, {
      [`GET ${PLATFORM_API}`]: platformRead({
        environments: [
          platformEnvironment(),
          platformEnvironment({ name: 'qa' })
        ]
      }),
      [`GET ${RELEASES_API}`]: releasesRead(),
      [`GET ${QA_RELEASES_API}`]: qaReleasesRead(),
      [`GET ${SETTINGS_API}`]: settingsRead(),
      [`GET ${QA_SETTINGS_API}`]: qaSettingsRead(),
      ...routes
    })
  }

  async function get (url, jar = cookies) {
    const response = await server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(jar) }
    })

    return { response, $: load(response.result ?? '') }
  }

  // The question is answered with both selects: unless a test says otherwise,
  // the settings are the ones the pin names, so the answers are about the
  // release alone.
  async function post (url, payload = {}, jar = cookies) {
    const answers = url.endsWith('/deploy')
      ? { settings: CURRENT_SETTINGS, ...payload }
      : payload
    const response = await server.inject({
      method: 'POST',
      url,
      headers: { cookie: cookieHeader(jar) },
      payload: { crumb: jar.crumb, ...answers }
    })

    return { response, $: load(response.result ?? ''), jar }
  }

  // A release (and settings) chosen: the jar holds them, ready for the check
  // page.
  async function choose (release, { url = DEPLOY_URL, ...answers } = {}) {
    const { response } = await post(url, { release, ...answers })

    expect(response.statusCode).toBe(statusCodes.seeOther)

    return mergeCookies(cookies, response)
  }

  // What the check page's form posts: its key and what it showed, as a
  // browser would send them.
  async function confirm (url, payload, jar) {
    const { $ } = await get(url, jar)
    const key = $('input[name="key"]').attr('value')
    const shown = $('input[name="shown"]').attr('value')

    return post(url, { key, shown, ...payload }, jar)
  }

  // Records what the backend was asked to deploy.
  function deployRecorder (answer = reply(202, ACCEPTED)) {
    const calls = []
    const route = async (request) => {
      calls.push({
        key: request.headers.get('idempotency-key'),
        body: await request.json()
      })

      return answer
    }

    return { calls, route }
  }

  describe('choosing the release (02, 02b, 03, 11, 11b, 11c)', () => {
    test(
      'asks which release in one select, newest first, each with its ' +
        'date, the release the environment has marked "(current)" and ' +
        'chosen already (AC4, AC13)',
      async () => {
        backend()

        const { response, $ } = await get(DEPLOY_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect($('title').text()).toContain('Deploy to Infradev - Admin')
        expect(text($, 'h1')).toBe('Deploy to Infradev')
        expect(text($, '.govuk-caption-xl, .govuk-caption-l')).toBe(
          'Platform deployments'
        )
        expect(text($, 'label[for="release"]')).toBe('Which release?')
        expect(text($, '#release-hint')).toBe(
          'Newest first, 6 at a time. Only published releases of the ' +
            'platform are listed.'
        )
        expect(
          $('#release option')
            .map((_, option) => [[$(option).attr('value'), $(option).text()]])
            .get()
        ).toEqual([
          ['v0.15.0', 'v0.15.0, released 25 November 2026'],
          ['v0.14.0', 'v0.14.0, released 19 November 2026 (current)'],
          ['v0.13.2', 'v0.13.2, released 14 November 2026'],
          ['v0.13.1', 'v0.13.1, released 13 November 2026']
        ])
        expect($('#release option[selected]').attr('value')).toBe('v0.14.0')
      }
    )

    test(
      'has a first option that is not a release only when the ' +
        'environment has no current release listed',
      async () => {
        backend({
          [`GET ${RELEASES_API}`]: releasesRead({
            releases: [platformRelease('v0.15.0')]
          })
        })

        const { $ } = await get(DEPLOY_URL)

        expect($('#release option').first().text()).toBe('Choose a release')
        expect($('#release option[selected]').attr('value')).toBe('')
      }
    )

    test('names the heading for QA by its own name (11)', async () => {
      backend()

      const { $ } = await get(QA_DEPLOY_URL)

      expect(text($, 'h1')).toBe('Deploy to QA')
      expect($('#release option[selected]').attr('value')).toBe('v0.13.2')
      expect($('#release option[selected]').text()).toBe(
        'v0.13.2, released 14 November 2026 (current)'
      )
    })

    test(
      'offers Show more releases as a second submit button of the same ' +
        'form when there are more, and no JavaScript is needed (AC12)',
      async () => {
        backend({ [`GET ${RELEASES_API}`]: releasesRead({ hasMore: true }) })

        const { $ } = await get(DEPLOY_URL)
        const more = $('button[data-testid="show-more-releases"]')

        expect(more.text().trim()).toBe('Show more releases')
        expect(more.attr('type')).toBe('submit')
        expect(more.attr('name')).toBe('action')
        expect(more.attr('value')).toBe('more')
        expect(more.attr('formaction')).toBeUndefined()
        expect(more.hasClass('govuk-button--secondary')).toBe(true)
        expect(more.closest('form').attr('action')).toBe(DEPLOY_URL)
        expect($('input[name="limit"]').attr('value')).toBe('6')
        expect($('button[data-testid="release-continue"]').attr('value')).toBe(
          'continue'
        )
      }
    )

    test('has no Show more releases when there are no more', async () => {
      backend()

      const { $ } = await get(DEPLOY_URL)

      expect($('[data-testid="show-more-releases"]').length).toBe(0)
    })

    test(
      'asks the backend for 6 more and keeps the answer when Show more ' +
        'releases is pressed',
      async () => {
        backend({
          [`GET ${RELEASES_API}`]: releasesRead({ hasMore: true }),
          [`GET ${RELEASES_API}&limit=12`]: releasesRead({
            releases: [
              platformRelease('v0.15.0'),
              platformRelease('v0.14.0', { current: true }),
              platformRelease('v0.13.2'),
              platformRelease('v0.13.1'),
              platformRelease('v0.13.0'),
              platformRelease('v0.12.0')
            ]
          })
        })

        const { response, $ } = await post(DEPLOY_URL, {
          release: 'v0.13.2',
          action: 'more',
          limit: '6'
        })

        expect(response.statusCode).toBe(statusCodes.ok)
        expect($('#release option').length).toBe(6)
        expect($('#release option[selected]').attr('value')).toBe('v0.13.2')
        expect($('input[name="limit"]').attr('value')).toBe('12')
        expect($('[data-testid="show-more-releases"]').length).toBe(0)
        expect($('.govuk-error-summary').length).toBe(0)
        expect(response.headers.location).toBeUndefined()
      }
    )

    test('keeps asking for 6 more each time', async () => {
      backend({
        [`GET ${RELEASES_API}&limit=18`]: releasesRead({ hasMore: true })
      })

      const { $ } = await post(DEPLOY_URL, {
        release: 'v0.15.0',
        action: 'more',
        limit: '12'
      })

      expect($('input[name="limit"]').attr('value')).toBe('18')
      expect($('[data-testid="show-more-releases"]').length).toBe(1)
    })

    // The backend refuses a `limit` above 600 with 400, which the page showed
    // as a fault (P2-F2).
    describe('at the most the backend lists (600)', () => {
      const asked = () =>
        fetchMock.mock.calls
          .map(([url]) => new URL(url).search)
          .filter((search) => search.includes('limit='))

      test(
        'offers no Show more releases once 600 are asked for, though ' +
          'the backend has more',
        async () => {
          backend({
            [`GET ${RELEASES_API}&limit=600`]: releasesRead({ hasMore: true })
          })

          const { response, $ } = await post(DEPLOY_URL, {
            release: 'v0.15.0',
            action: 'more',
            limit: '594'
          })

          expect(response.statusCode).toBe(statusCodes.ok)
          expect($('input[name="limit"]').attr('value')).toBe('600')
          expect($('[data-testid="show-more-releases"]').length).toBe(0)
        }
      )

      test(
        'asks for 600, not 606, when Show more releases is posted at ' + '600',
        async () => {
          backend({
            [`GET ${RELEASES_API}&limit=600`]: releasesRead({ hasMore: true }),
            [`GET ${RELEASES_API}&limit=606`]: refusal(400, 'invalid-request')
          })
          fetchMock.mockClear()

          const { response, $ } = await post(DEPLOY_URL, {
            release: 'v0.15.0',
            action: 'more',
            limit: '600'
          })

          expect(response.statusCode).toBe(statusCodes.ok)
          expect(asked()).toEqual(['?environment=infradev&limit=600'])
          expect($('input[name="limit"]').attr('value')).toBe('600')
          expect($('[data-testid="show-more-releases"]').length).toBe(0)
        }
      )

      test('still offers Show more releases one step below it', async () => {
        backend({
          [`GET ${RELEASES_API}&limit=594`]: releasesRead({ hasMore: true })
        })

        const { $ } = await post(DEPLOY_URL, {
          release: 'v0.15.0',
          action: 'more',
          limit: '588'
        })

        expect($('[data-testid="show-more-releases"]').length).toBe(1)
      })
    })

    test(
      'comes back with the list as long as it was when the choice is ' +
        'changed from the check page',
      async () => {
        backend({
          [`GET ${RELEASES_API}&limit=12`]: releasesRead({
            releases: [
              platformRelease('v0.15.0'),
              platformRelease('v0.14.0', { current: true }),
              platformRelease('v0.12.0', { order: 'rollback' })
            ],
            hasMore: true
          })
        })
        const { response } = await post(DEPLOY_URL, {
          release: 'v0.12.0',
          limit: '12'
        })
        const jar = mergeCookies(cookies, response)

        const { $ } = await get(DEPLOY_URL, jar)

        expect($('#release option[selected]').attr('value')).toBe('v0.12.0')
        expect($('input[name="limit"]').attr('value')).toBe('12')
      }
    )

    test(
      'says what Infradev runs, with its settings, and that either can ' +
        'be chosen (AC12)',
      async () => {
        backend()

        const { $ } = await get(DEPLOY_URL)

        expect(text($, 'main .govuk-body')).toContain(
          'Infradev runs v0.14.0 with settings v0.3.0. Choose a ' +
            'release, settings or both.'
        )
      }
    )

    test(
      'leaves out the settings the environment runs when they cannot ' +
        'be read',
      async () => {
        backend({ [`GET ${SETTINGS_API}`]: settingsRead({ runs: null }) })

        const { $ } = await get(DEPLOY_URL)

        expect(text($, 'main .govuk-body')).toContain(
          'Infradev runs v0.14.0. Choose a release, settings or both.'
        )
        expect(text($, 'main .govuk-body')).not.toContain('with settings')
      }
    )

    test(
      'says QA usually follows Infradev, ' + 'and what Infradev runs (AC3)',
      async () => {
        backend()

        const { $ } = await get(QA_DEPLOY_URL)

        expect(text($, 'h1')).toBe('Deploy to QA')
        expect(text($, 'main .govuk-body')).toContain(
          'QA runs v0.13.2. Releases usually reach QA after Infradev ' +
            'has run them; Infradev runs v0.14.0.'
        )
      }
    )

    test(
      'names the settings QA runs before the sentence about the ' +
        'environment before it (11)',
      async () => {
        backend({
          [`GET ${QA_SETTINGS_API}`]: qaSettingsRead({
            runs: { settings: CURRENT_SETTINGS, settingsSha: 'a'.repeat(40) }
          })
        })

        const { $ } = await get(QA_DEPLOY_URL)

        expect(text($, 'main .govuk-body')).toContain(
          'QA runs v0.13.2 with settings v0.3.0. Releases usually ' +
            'reach QA after Infradev has run them; Infradev runs v0.14.0.'
        )
        expect(text($, 'main .govuk-body')).not.toContain(
          'Choose a release, settings or both'
        )
      }
    )

    test(
      'says it does not know what an environment runs when the backend ' +
        'has no record',
      async () => {
        backend({
          [`GET ${RELEASES_API}`]: releasesRead({ runs: null })
        })

        const { $ } = await get(DEPLOY_URL)

        expect(text($, 'main .govuk-body')).toContain(
          'We do not know which release Infradev runs yet.'
        )
      }
    )

    test(
      'offers the release an environment still runs after a failed ' +
        'apply, as the backend lists it, beside the pin marked current ' +
        '(AC7d)',
      async () => {
        backend({
          [`GET ${RELEASES_API}`]: releasesRead({
            pinned: { release: 'v0.15.0', schemaVersion: 1 },
            releases: [
              platformRelease('v0.15.0', { current: true }),
              platformRelease('v0.14.0', {
                publishedAt: '2026-11-19T09:00:00.000Z',
                order: 'rollback'
              })
            ]
          })
        })

        const { $ } = await get(DEPLOY_URL)

        expect($('#release option[value="v0.14.0"]').text()).toBe(
          'v0.14.0, released 19 November 2026'
        )
        expect($('#release option[selected]').attr('value')).toBe('v0.15.0')
      }
    )

    test(
      'has a back link and Cancel to the Platform tab, a CSRF token ' +
        'and Continue',
      async () => {
        backend()

        const { $ } = await get(DEPLOY_URL)

        expect($('.govuk-back-link').attr('href')).toBe(PLATFORM_URL)
        expect($('a.govuk-link[href="/admin/platform"]').text()).toBe('Cancel')
        expect($(`form[action="${DEPLOY_URL}"]`).attr('method')).toBe('post')
        expect(
          $(`form[action="${DEPLOY_URL}"] input[name="crumb"]`).attr('value')
        ).toBeTruthy()
        expect($(`form[action="${DEPLOY_URL}"] button`).text().trim()).toBe(
          'Continue'
        )
      }
    )

    test(
      'keeps the release already chosen selected on coming back with ' +
        'Change',
      async () => {
        backend()
        const jar = await choose('v0.13.2')

        const { $ } = await get(DEPLOY_URL, jar)

        expect($('#release option[selected]').attr('value')).toBe('v0.13.2')
      }
    )

    test(
      'shows the 403 page to a person ' + 'who is not a Platform Admin (AC9)',
      async () => {
        backend({ [`GET ${RELEASES_API}`]: FORBIDDEN })

        const { response, $ } = await get(DEPLOY_URL)

        expect(response.statusCode).toBe(statusCodes.forbidden)
        expect(text($, 'h1')).toBe('Only a Platform Admin can use this page')
      }
    )

    test('says there is no such environment, with a way back', async () => {
      backend({
        [`GET ${RELEASES_API}`]: refusal(404, 'environment-not-found')
      })

      const { response, $ } = await get(DEPLOY_URL)

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect(text($, 'h1')).toBe('Environment not found')
      expect($('a[href="/admin/platform"]').length).toBeGreaterThan(0)
    })

    // The backend answers 400 for a code that is not `[a-z0-9-]{1,40}`, which
    // the page would show as a fault (P2-F2).
    describe.each([
      ['capitals', 'INFRADEV'],
      ['an underscore', 'infra_dev'],
      ['a dot', 'infra.dev'],
      ['41 characters', 'a'.repeat(41)]
    ])(
      'an environment in the address that cannot be one: %s',
      (_name, code) => {
        const backendCalls = () =>
          fetchMock.mock.calls.filter(([url]) => `${url}`.includes('/v1/admin'))

        test.each([
          ['the question', `/admin/platform/${code}/deploy`],
          ['the check', `/admin/platform/${code}/deploy/check`]
        ])(
          'is the Environment not found page for %s, asked of no one',
          async (_page, url) => {
            backend()
            fetchMock.mockClear()

            const { response, $ } = await get(url)

            expect(response.statusCode).toBe(statusCodes.notFound)
            expect(text($, 'h1')).toBe('Environment not found')
            expect($('a[href="/admin/platform"]').length).toBeGreaterThan(0)
            expect(backendCalls()).toHaveLength(0)
          }
        )

        test.each([
          [
            'the question',
            `/admin/platform/${code}/deploy`,
            { release: 'v0.15.0' }
          ],
          ['the check', `/admin/platform/${code}/deploy/check`, { key: 'any' }]
        ])(
          'is the same page when %s is posted, asked of no one',
          async (_page, url, payload) => {
            backend()
            fetchMock.mockClear()

            const { response, $ } = await post(url, payload)

            expect(response.statusCode).toBe(statusCodes.notFound)
            expect(text($, 'h1')).toBe('Environment not found')
            expect(backendCalls()).toHaveLength(0)
          }
        )
      }
    )

    test(
      'still asks the backend about a code that can be an environment, ' +
        'so it can say there is none',
      async () => {
        backend({
          [`GET ${PLATFORM_API}/releases?environment=a-1`]: refusal(
            404,
            'environment-not-found'
          )
        })

        const { response, $ } = await get('/admin/platform/a-1/deploy')

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(text($, 'h1')).toBe('Environment not found')
      }
    )

    test(
      'says it could not load the ' + 'page when the backend is down',
      async () => {
        backend({ [`GET ${RELEASES_API}`]: BAD_GATEWAY })

        const { response, $ } = await get(DEPLOY_URL)

        expect(response.statusCode).toBe(statusCodes.badGateway)
        expect(text($, 'h1')).toBe('We could not load this page')
      }
    )

    test(
      'asks to choose a different release or different settings when ' +
        'both are sent unchanged, in the summary and on the release, ' +
        'keeping both selected, and goes nowhere (03, 11b, 25)',
      async () => {
        backend({ [`GET ${RELEASES_API}`]: releasesRead({ hasMore: true }) })

        const { response, $ } = await post(DEPLOY_URL, {
          release: 'v0.14.0',
          settings: CURRENT_SETTINGS,
          action: 'continue',
          limit: '6'
        })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect($('title').text()).toContain('Error: Deploy to Infradev')
        expect(text($, '.govuk-error-summary')).toContain(
          'Choose a different release or different settings'
        )
        expect($('.govuk-error-summary a').attr('href')).toBe('#release')
        expect(text($, '#release-error')).toBe(
          'Error: Choose a different release or different settings'
        )
        expect($('#release option[selected]').attr('value')).toBe('v0.14.0')
        expect($('#settings option[selected]').attr('value')).toBe(
          CURRENT_SETTINGS
        )
        expect(text($, '#settings-error')).toBe(
          'Error: Choose a different release or different settings'
        )
        expect($('.govuk-error-summary li').length).toBe(1)
        expect($('[data-testid="show-more-releases"]').length).toBe(1)
        expect(response.headers.location).toBeUndefined()
      }
    )

    test(
      'asks to choose a release when none was chosen, in the summary ' +
        'and on the field',
      async () => {
        backend({
          [`GET ${RELEASES_API}`]: releasesRead({
            releases: [platformRelease('v0.15.0')]
          })
        })

        const { response, $ } = await post(DEPLOY_URL, { release: '' })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '.govuk-error-summary')).toContain(
          'Choose a release to deploy'
        )
        expect(text($, '#release-error')).toBe(
          'Error: Choose a release to deploy'
        )
      }
    )

    test('does not accept a release the backend does not list', async () => {
      backend()

      const { response, $ } = await post(DEPLOY_URL, { release: 'v9.9.9' })

      expect(response.statusCode).toBe(statusCodes.badRequest)
      expect(text($, '#release-error')).toBe(
        'Error: Choose a release from the list'
      )
    })

    test.each([
      ['not one text field', { release: ['v0.15.0', 'v0.13.2'] }],
      ['an unknown action', { release: 'v0.15.0', action: 'skip' }],
      [
        'a limit that is not a multiple of 6',
        { release: 'v0.15.0', limit: '7' }
      ],
      ['a limit that is not a number', { release: 'v0.15.0', limit: 'many' }],
      ['a limit that is too large', { release: 'v0.15.0', limit: '6000' }],
      [
        'a settings limit that is not a multiple of 6',
        { release: 'v0.15.0', settingsLimit: '7' }
      ],
      [
        'a settings limit that is too large',
        { release: 'v0.15.0', settingsLimit: '6000' }
      ],
      [
        'settings that are not one text field',
        { release: 'v0.15.0', settings: [CURRENT_SETTINGS, NEWER_SETTINGS] }
      ]
    ])(
      'asks again, with the select, when the answers are %s',
      async (_name, payload) => {
        backend()

        const { response, $ } = await post(DEPLOY_URL, payload)

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '#release-error')).toBe(
          'Error: Choose a release to deploy'
        )
        expect($('input[name="limit"]').attr('value')).toBe('6')
      }
    )

    test('refuses a post without the CSRF token', async () => {
      backend()

      const response = await server.inject({
        method: 'POST',
        url: DEPLOY_URL,
        headers: { cookie: cookieHeader(cookies) },
        payload: { release: 'v0.15.0' }
      })

      expect(response.statusCode).toBe(statusCodes.forbidden)
    })

    test('goes to the check page with a release chosen', async () => {
      backend()

      const { response } = await post(DEPLOY_URL, { release: 'v0.15.0' })

      expect(response.statusCode).toBe(statusCodes.seeOther)
      expect(response.headers.location).toBe(CHECK_URL)
    })

    test('shows the 403 page when the role is refused on posting', async () => {
      backend({ [`GET ${RELEASES_API}`]: FORBIDDEN })

      const { response } = await post(DEPLOY_URL, { release: 'v0.15.0' })

      expect(response.statusCode).toBe(statusCodes.forbidden)
    })
  })

  describe('choosing the settings (17, 17b, 25, 25b; AC12, AC13, D14)', () => {
    const settingsAsked = () =>
      fetchMock.mock.calls
        .map(([url]) => new URL(String(url)))
        .filter(({ pathname }) => pathname === SETTINGS_API)
        .map(({ search }) => search)

    const optionsOf = ($, selector) =>
      $(`${selector} option`)
        .map((_, option) => [[$(option).attr('value'), $(option).text()]])
        .get()

    // A backend that lists the newest two settings, and, as the real one
    // does, any other published settings release it is asked to `include`.
    function listing (offGroup = [], { hasMore = true } = {}) {
      return (request) => {
        const include = new URL(request.url).searchParams.get('include')
        const asked = offGroup.find((tag) => tag === include)

        return settingsRead({
          settings: [
            platformSettings(NEWER_SETTINGS),
            platformSettings(CURRENT_SETTINGS, { current: true, runs: true }),
            ...(asked ? [platformSettings(asked)] : [])
          ],
          hasMore
        })
      }
    }

    test(
      'asks which settings in a second select after the release, ' +
        'newest first, as releases with their dates, never commits, the ' +
        'pin’s marked "(current)" and chosen already (AC12)',
      async () => {
        backend()

        const { response, $ } = await get(DEPLOY_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, 'label[for="settings"]')).toBe('Which settings?')
        expect(text($, '#settings-hint')).toBe(
          'Releases of Infradev’s settings in ' +
            'ai-platform-environments, newest first, 6 at a time.'
        )
        expect(optionsOf($, '#settings')).toEqual([
          [NEWER_SETTINGS, 'v0.4.0, released 2 December 2026'],
          [CURRENT_SETTINGS, 'v0.3.0, released 26 November 2026 (current)'],
          [OLDEST_SETTINGS, 'v0.2.0, released 24 November 2026'],
          [EARLIER_SETTINGS, 'v0.1.0, released 20 November 2026']
        ])
        expect($('#settings option[selected]').attr('value')).toBe(
          CURRENT_SETTINGS
        )
        const html = $('main').html()

        expect(html.indexOf('id="release"')).toBeLessThan(
          html.indexOf('id="settings"')
        )
      }
    )

    test(
      'shows the pin’s settings as "{tag} (current)", with no date, ' +
        'when the backend gives none (BR3-F2-1)',
      async () => {
        backend({
          [`GET ${SETTINGS_API}`]: settingsRead({
            settings: [
              platformSettings(NEWER_SETTINGS),
              platformSettings(CURRENT_SETTINGS, {
                current: true,
                runs: true,
                publishedAt: null
              })
            ]
          })
        })

        const { $ } = await get(DEPLOY_URL)

        expect(optionsOf($, '#settings')).toEqual([
          [NEWER_SETTINGS, 'v0.4.0, released 2 December 2026'],
          [CURRENT_SETTINGS, 'v0.3.0 (current)']
        ])
        expect($('#settings option[selected]').attr('value')).toBe(
          CURRENT_SETTINGS
        )
      }
    )

    test(
      'lists the settings by version when the backend gives another ' + 'order',
      async () => {
        backend({
          [`GET ${SETTINGS_API}`]: settingsRead({
            settings: [
              platformSettings('v0.9.0'),
              platformSettings('v0.10.0'),
              platformSettings(CURRENT_SETTINGS, { current: true })
            ]
          })
        })

        const { $ } = await get(DEPLOY_URL)

        expect(optionsOf($, '#settings').map(([value]) => value)).toEqual([
          'v0.10.0',
          'v0.9.0',
          CURRENT_SETTINGS
        ])
      }
    )

    test(
      'links to the releases of ai-platform-environments below the ' +
        'settings question, as the release question links to its ' +
        'releases, in a new tab with its own words (Q7 A)',
      async () => {
        backend()

        const { $ } = await get(DEPLOY_URL)
        const link = $('[data-testid="settings-releases-link"]')
        const html = $('main').html()

        expect(link.text()).toBe(
          'See what changed in each settings release (opens in new tab)'
        )
        expect(link.attr('href')).toBe(
          'https://github.com/DEFRA/ai-platform-environments/releases'
        )
        expect(link.attr('target')).toBe('_blank')
        expect(link.attr('rel')).toBe('noreferrer noopener')
        expect(html.indexOf('id="settings"')).toBeLessThan(
          html.indexOf('settings-releases-link')
        )
        expect(
          $('a[href="https://github.com/DEFRA/ai-platform-infra/releases"]')
            .length
        ).toBe(1)
      }
    )

    test(
      'asks for the settings once, with nothing but the environment, ' +
        'when no choice has been made',
      async () => {
        backend()
        fetchMock.mockClear()

        await get(DEPLOY_URL)

        expect(settingsAsked()).toEqual([''])
      }
    )

    test(
      'starts on "Choose settings" ' + 'when the pin names none (25b)',
      async () => {
        backend()

        const { $ } = await get(QA_DEPLOY_URL)

        expect($('#settings option').first().text()).toBe('Choose settings')
        expect($('#settings option[selected]').attr('value')).toBe('')
      }
    )

    test(
      'asks to choose settings when none is chosen, in the summary and ' +
        'on the field, and goes nowhere (25b)',
      async () => {
        backend()

        const { response, $ } = await post(QA_DEPLOY_URL, {
          release: 'v0.14.0',
          settings: ''
        })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect($('title').text()).toContain('Error: Deploy to QA')
        expect(text($, '.govuk-error-summary')).toContain(
          'Choose settings to deploy'
        )
        expect($('.govuk-error-summary a').attr('href')).toBe('#settings')
        expect(text($, '#settings-error')).toBe(
          'Error: Choose settings to deploy'
        )
        expect($('#release-error').length).toBe(0)
        expect(response.headers.location).toBeUndefined()
      }
    )

    test(
      'names both problems in the summary, each linked to its field, ' +
        'when neither a release nor settings is chosen',
      async () => {
        backend()

        const { response, $ } = await post(QA_DEPLOY_URL, {
          release: '',
          settings: ''
        })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(
          $('.govuk-error-summary a')
            .map((_, a) => [[$(a).attr('href'), $(a).text()]])
            .get()
        ).toEqual([
          ['#release', 'Choose a release to deploy'],
          ['#settings', 'Choose settings to deploy']
        ])
      }
    )

    test.each([
      ['not a release the backend lists', 'v9.9.9'],
      ['a commit ID: settings are releases, not commits', 'a'.repeat(40)],
      ['not a tag', 'not-a-tag']
    ])(
      'asks for settings from the list when those chosen are %s, and ' +
        'goes nowhere',
      async (_name, settings) => {
        backend()

        const { response, $ } = await post(DEPLOY_URL, {
          release: 'v0.15.0',
          settings
        })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '#settings-error')).toBe(
          'Error: Choose settings from the list'
        )
        expect($('.govuk-error-summary a').attr('href')).toBe('#settings')
        expect(response.headers.location).toBeUndefined()
      }
    )

    test(
      'sends a release tag to the backend to be listed, and never ' +
        'anything else (D14, D15)',
      async () => {
        backend()
        fetchMock.mockClear()

        await post(DEPLOY_URL, { release: 'v0.15.0', settings: 'v9.9.9' })
        await post(DEPLOY_URL, {
          release: 'v0.15.0',
          settings: 'NOT-A-TAG/../'
        })
        await post(DEPLOY_URL, {
          release: 'v0.15.0',
          settings: 'a'.repeat(40)
        })

        expect(settingsAsked()).toEqual(['?include=v9.9.9', '', ''])
      }
    )

    test(
      'goes to the check page when only the settings change, and when ' +
        'only the release does',
      async () => {
        backend()

        const settingsOnly = await post(DEPLOY_URL, {
          release: 'v0.14.0',
          settings: NEWER_SETTINGS
        })
        const releaseOnly = await post(DEPLOY_URL, {
          release: 'v0.15.0',
          settings: CURRENT_SETTINGS
        })

        expect(settingsOnly.response.statusCode).toBe(statusCodes.seeOther)
        expect(settingsOnly.response.headers.location).toBe(CHECK_URL)
        expect(releaseOnly.response.statusCode).toBe(statusCodes.seeOther)
      }
    )

    test(
      'offers Show more settings as a second submit button of the same ' +
        'form when there are more, and no JavaScript is needed (AC12)',
      async () => {
        backend({ [`GET ${SETTINGS_API}`]: settingsRead({ hasMore: true }) })

        const { $ } = await get(DEPLOY_URL)
        const more = $('button[data-testid="show-more-settings"]')

        expect(more.text().trim()).toBe('Show more settings')
        expect(more.attr('type')).toBe('submit')
        expect(more.attr('name')).toBe('action')
        expect(more.attr('value')).toBe('more-settings')
        expect(more.attr('formaction')).toBeUndefined()
        expect(more.hasClass('govuk-button--secondary')).toBe(true)
        expect(more.closest('form').attr('action')).toBe(DEPLOY_URL)
        expect($('input[name="settingsLimit"]').attr('value')).toBe('6')
        expect($('input[name="limit"]').attr('value')).toBe('6')
      }
    )

    test('has no Show more settings when there are no more', async () => {
      backend()

      const { $ } = await get(DEPLOY_URL)

      expect($('[data-testid="show-more-settings"]').length).toBe(0)
    })

    test(
      'asks the backend for 6 more settings, keeps both answers, and ' +
        'leaves the releases as they were when Show more settings is ' +
        'pressed',
      async () => {
        backend({
          [`GET ${SETTINGS_API}?limit=12&include=${EARLIER_SETTINGS}`]:
            settingsRead({
              settings: [
                platformSettings(NEWER_SETTINGS),
                platformSettings(CURRENT_SETTINGS, { current: true }),
                platformSettings(OLDEST_SETTINGS),
                platformSettings(EARLIER_SETTINGS),
                platformSettings('v0.0.3'),
                platformSettings('v0.0.2'),
                platformSettings('v0.0.1')
              ]
            })
        })
        fetchMock.mockClear()

        const { response, $ } = await post(DEPLOY_URL, {
          release: 'v0.13.2',
          settings: EARLIER_SETTINGS,
          action: 'more-settings',
          limit: '6',
          settingsLimit: '6'
        })

        expect(response.statusCode).toBe(statusCodes.ok)
        expect($('#settings option').length).toBe(7)
        expect($('#settings option[selected]').attr('value')).toBe(
          EARLIER_SETTINGS
        )
        expect($('#release option[selected]').attr('value')).toBe('v0.13.2')
        expect($('input[name="settingsLimit"]').attr('value')).toBe('12')
        expect($('input[name="limit"]').attr('value')).toBe('6')
        expect($('[data-testid="show-more-settings"]').length).toBe(0)
        expect($('.govuk-error-summary').length).toBe(0)
        expect(response.headers.location).toBeUndefined()
        expect(settingsAsked()).toEqual([
          `?limit=12&include=${EARLIER_SETTINGS}`
        ])
      }
    )

    test(
      'keeps the settings chosen when Show more releases is pressed, ' +
        'and asks for the settings as long as they were',
      async () => {
        backend({
          [`GET ${RELEASES_API}&limit=12`]: releasesRead({ hasMore: true }),
          [`GET ${SETTINGS_API}?limit=12&include=${EARLIER_SETTINGS}`]:
            settingsRead({ hasMore: true })
        })

        const { response, $ } = await post(DEPLOY_URL, {
          release: 'v0.13.2',
          settings: EARLIER_SETTINGS,
          action: 'more',
          limit: '6',
          settingsLimit: '12'
        })

        expect(response.statusCode).toBe(statusCodes.ok)
        expect($('#settings option[selected]').attr('value')).toBe(
          EARLIER_SETTINGS
        )
        expect($('input[name="settingsLimit"]').attr('value')).toBe('12')
        expect($('input[name="limit"]').attr('value')).toBe('12')
      }
    )

    describe('at the most the backend lists (600)', () => {
      test(
        'asks for 600, not 606, when Show more settings is posted at ' +
          '600, and offers no more',
        async () => {
          backend({
            [`GET ${SETTINGS_API}?limit=600`]: settingsRead({ hasMore: true }),
            [`GET ${SETTINGS_API}?limit=606`]: refusal(400, 'invalid-request')
          })
          fetchMock.mockClear()

          const { response, $ } = await post(DEPLOY_URL, {
            release: 'v0.15.0',
            settings: '',
            action: 'more-settings',
            settingsLimit: '600'
          })

          expect(response.statusCode).toBe(statusCodes.ok)
          expect(settingsAsked()).toEqual(['?limit=600'])
          expect($('input[name="settingsLimit"]').attr('value')).toBe('600')
          expect($('[data-testid="show-more-settings"]').length).toBe(0)
        }
      )

      test('still offers Show more settings one step below it', async () => {
        backend({
          [`GET ${SETTINGS_API}?limit=594`]: settingsRead({ hasMore: true })
        })

        const { $ } = await post(DEPLOY_URL, {
          release: 'v0.15.0',
          settings: '',
          action: 'more-settings',
          settingsLimit: '588'
        })

        expect($('[data-testid="show-more-settings"]').length).toBe(1)
      })
    })

    describe(
      'a chosen settings release that newer releases push past the ' +
        'list (AC12, D14)',
      () => {
        const OLD = 'v0.0.1'

        test(
          'stays listed and chosen: it is sent as include on every read ' +
            'after the choice',
          async () => {
            backend({ [`GET ${SETTINGS_API}`]: listing([OLD]) })
            const jar = await choose('v0.14.0', { settings: OLD })
            fetchMock.mockClear()

            const check = await get(CHECK_URL, jar)
            const question = await get(DEPLOY_URL, jar)

            expect(check.response.statusCode).toBe(statusCodes.ok)
            expect(question.$('#settings option[selected]').attr('value')).toBe(
              OLD
            )
            expect(settingsAsked()).toEqual([
              `?include=${OLD}`,
              `?include=${OLD}`
            ])
          }
        )

        test('is deployed with the settings chosen', async () => {
          const { calls, route } = deployRecorder()
          backend({
            [`GET ${SETTINGS_API}`]: listing([OLD]),
            [`POST ${DEPLOY_API}`]: route
          })
          const jar = await choose('v0.14.0', { settings: OLD })

          const { response } = await confirm(CHECK_URL, {}, jar)

          expect(response.statusCode).toBe(statusCodes.seeOther)
          expect(calls[0].body).toEqual({ release: 'v0.14.0', settings: OLD })
        })

        test(
          'is cleared, with its key, only ' + 'when the list leaves it out',
          async () => {
            backend({ [`GET ${SETTINGS_API}`]: listing([OLD]) })
            const jar = await choose('v0.14.0', { settings: OLD })
            const shown = await get(CHECK_URL, jar)
            const key = shown.$('input[name="key"]').attr('value')
            backend({ [`GET ${SETTINGS_API}`]: listing([]) })

            const gone = await get(CHECK_URL, jar)
            mergeCookies(jar, gone.response)
            const question = await get(DEPLOY_URL, jar)
            const again = await choose('v0.14.0', { settings: NEWER_SETTINGS })
            const next = await get(CHECK_URL, again)

            expect(gone.response.statusCode).toBe(statusCodes.seeOther)
            expect(gone.response.headers.location).toBe(DEPLOY_URL)
            expect(question.$('#settings option[selected]').attr('value')).toBe(
              CURRENT_SETTINGS
            )
            expect(next.$('input[name="key"]').attr('value')).not.toBe(key)
          }
        )
      }
    )

    test(
      'comes back with both lists as long as they were when the choice ' +
        'is changed from the check page, the choice selected',
      async () => {
        backend({
          [`GET ${SETTINGS_API}?limit=12&include=${EARLIER_SETTINGS}`]:
            settingsRead({ hasMore: true })
        })
        const jar = await choose('v0.15.0', {
          settings: EARLIER_SETTINGS,
          settingsLimit: '12'
        })

        const { $ } = await get(DEPLOY_URL, jar)

        expect($('#settings option[selected]').attr('value')).toBe(
          EARLIER_SETTINGS
        )
        expect($('input[name="settingsLimit"]').attr('value')).toBe('12')
        expect($('input[name="limit"]').attr('value')).toBe('6')
      }
    )

    test(
      'shows the 403 page when the settings are refused to a person ' +
        'who is not a Platform Admin (AC9)',
      async () => {
        backend({ [`GET ${SETTINGS_API}`]: FORBIDDEN })

        const { response } = await get(DEPLOY_URL)

        expect(response.statusCode).toBe(statusCodes.forbidden)
      }
    )

    test(
      'says it could not load the page when the backend cannot list ' +
        'the settings',
      async () => {
        backend({ [`GET ${SETTINGS_API}`]: BAD_GATEWAY })

        const { response, $ } = await get(DEPLOY_URL)

        expect(response.statusCode).toBe(statusCodes.badGateway)
        expect(text($, 'h1')).toBe('We could not load this page')
      }
    )
  })

  describe('checking before deploying (04, 05, 12, 12b, 13)', () => {
    test('goes back to the question when nothing has been chosen', async () => {
      backend()

      const { response } = await get(CHECK_URL)

      expect(response.statusCode).toBe(statusCodes.seeOther)
      expect(response.headers.location).toBe(DEPLOY_URL)
    })

    test(
      'shows an upgrade with the environment and the release replacing ' +
        'the current one, and asks for no reason (04, AC13)',
      async () => {
        backend()
        const jar = await choose('v0.15.0')

        const { response, $ } = await get(CHECK_URL, jar)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect($('title').text()).toContain('Check before you deploy - Admin')
        expect(text($, 'h1')).toContain('Check before you deploy')
        expect(text($, '.govuk-caption-xl, .govuk-caption-l')).toBe('Infradev')
        const rows = $('.govuk-summary-list__row')
          .map((_, row) => [
            [
              text($(row), '.govuk-summary-list__key'),
              text($(row), '.govuk-summary-list__value')
            ]
          ])
          .get()

        expect(rows).toEqual([
          ['Environment', 'Infradev (Development)'],
          ['Release', 'v0.15.0, replacing v0.14.0 (current)'],
          ['Settings', 'v0.3.0 (current), not changing']
        ])
        expect($('.govuk-summary-list__actions a').attr('href')).toBe(
          DEPLOY_URL
        )
        expect(text($, '.govuk-summary-list__actions a')).toContain('Change')
        expect($('[data-testid="deploy-warning"]').length).toBe(0)
        expect($('textarea').length).toBe(0)
        expect($(`form[action="${CHECK_URL}"] button`).text().trim()).toBe(
          'Deploy to Infradev'
        )
        expect($('.govuk-back-link').attr('href')).toBe(DEPLOY_URL)
        expect(text($, '.govuk-breadcrumbs')).toContain('Platform deployments')
        expect(text($, '.govuk-breadcrumbs')).toContain('Deploy to Infradev')
      }
    )

    test(
      'says the environment’s teams are then applied again at the same ' +
        'release, in the words of the design (AC8, mock-up 04)',
      async () => {
        backend()
        const jar = await choose('v0.15.0')

        const { $ } = await get(CHECK_URL, jar)

        expect(text($, '[data-testid="deploy-note"]')).toBe(
          'This changes the release Infradev’s platform runs. Checks ' +
            'and a plan run first, and nothing changes in Infradev if ' +
            'they fail. The teams in Infradev are then applied again at ' +
            'the same release. You can leave the page while it happens.'
        )
      }
    )

    test(
      'finds a release chosen from a ' + 'longer list on the check page',
      async () => {
        backend({
          [`GET ${RELEASES_API}&limit=12`]: releasesRead({
            releases: [
              platformRelease('v0.15.0'),
              platformRelease('v0.14.0', { current: true }),
              platformRelease('v0.12.0', { order: 'rollback' })
            ]
          })
        })
        const { response } = await post(DEPLOY_URL, {
          release: 'v0.12.0',
          limit: '12'
        })
        const jar = mergeCookies(cookies, response)

        const { $ } = await get(CHECK_URL, jar)

        expect(text($, '.govuk-summary-list__value').includes('v0.12.0')).toBe(
          true
        )
        expect($('[data-testid="deploy-warning"]').length).toBe(1)
      }
    )

    test(
      'warns of a rollback and asks why in one box, with the audit ' +
        'hint (05, AC2)',
      async () => {
        backend()
        const jar = await choose('v0.13.2')

        const { $ } = await get(CHECK_URL, jar)

        expect($('[data-testid="deploy-warning"]').length).toBe(1)
        expect(text($, '[data-testid="deploy-warning"]')).toContain(
          'v0.13.2 is earlier than v0.14.0, the release Infradev runs ' +
            'now. Deploying it rolls Infradev back.'
        )
        expect($('textarea').length).toBe(1)
        expect(text($, 'label[for="reason"]')).toBe(
          'Why are you rolling Infradev back?'
        )
        expect(text($, '#reason-hint')).toBe(
          'The audit log records this with your name and the release. ' +
            'Do not include personal or secret information.'
        )
      }
    )

    test.each([
      ['has no record', null],
      ['has no release', { release: null, deployedAt: null }]
    ])(
      'does not call the pin what the environment runs now when it ' +
        '%s: it says the current release and that this is recorded as ' +
        'a rollback (P2-F9)',
      async (_label, runs) => {
        backend({
          [`GET ${RELEASES_API}`]: releasesRead({
            runs,
            pinned: { release: 'v0.14.0', schemaVersion: 1 }
          })
        })
        const jar = await choose('v0.13.2')

        const { $ } = await get(CHECK_URL, jar)

        expect(text($, '[data-testid="deploy-warning"]')).toContain(
          'v0.13.2 is earlier than v0.14.0, the current release for ' +
            'Infradev, so this deployment is recorded as a rollback.'
        )
        expect($('main').text()).not.toContain('runs now')
        expect(text($, 'label[for="reason"]')).toBe(
          'Why are you rolling Infradev back?'
        )
      }
    )

    test(
      'warns that a release the earlier environment has not run is out ' +
        'of order, naming it, and asks why in one box (13, AC3)',
      async () => {
        backend()
        const jar = await choose('v0.15.0', { url: QA_DEPLOY_URL })

        const { $ } = await get(QA_CHECK_URL, jar)

        expect($('[data-testid="deploy-warning"]').length).toBe(1)
        expect(text($, '[data-testid="deploy-warning"]')).toContain(
          'Infradev has not run v0.15.0. Releases usually reach QA ' +
            'after Infradev, so this deployment is recorded as out of ' +
            'order.'
        )
        expect($('textarea').length).toBe(1)
        expect(text($, 'label[for="reason"]')).toBe(
          'Why are you deploying a release Infradev has not run?'
        )
      }
    )

    test(
      'asks for no reason for a release the earlier environment runs ' + '(12)',
      async () => {
        backend()
        const jar = await choose('v0.14.0', { url: QA_DEPLOY_URL })

        const { $ } = await get(QA_CHECK_URL, jar)

        expect($('[data-testid="deploy-warning"]').length).toBe(0)
        expect($('textarea').length).toBe(0)
        expect(text($, '.govuk-summary-list__value').includes('v0.14.0')).toBe(
          true
        )
      }
    )

    test(
      'shows a rollback in QA, replacing the release QA runs, with the ' +
        'rollback warning and one box (12b)',
      async () => {
        backend()
        const jar = await choose('v0.13.1', { url: QA_DEPLOY_URL })

        const { $ } = await get(QA_CHECK_URL, jar)

        expect(text($, '[data-testid="deploy-warning"]')).toContain(
          'v0.13.1 is earlier than v0.13.2, the release QA runs now. ' +
            'Deploying it rolls QA back.'
        )
        expect(
          text(
            $,
            '.govuk-summary-list__row:nth-child(2) .govuk-summary-list__value'
          )
        ).toBe('v0.13.1, replacing v0.13.2 (current)')
      }
    )

    describe(
      'what the backend says of each release: order and outOfOrder ' +
        '(12, 12b, 13, D7)',
      () => {
        // QA runs v0.13.2. The backend lists v0.13.1 (earlier than QA runs) and
        // v0.15.0 (newer than Infradev runs), with `outOfOrder` as it works it
        // out.
        function qaList (releases) {
          backend({
            [`GET ${QA_RELEASES_API}`]: qaReleasesRead({
              releases: [
                platformRelease('v0.13.2', { current: true }),
                ...releases
              ]
            })
          })
        }

        async function warningsFor (release) {
          const jar = await choose(release, { url: QA_DEPLOY_URL })
          const { $ } = await get(QA_CHECK_URL, jar)

          return {
            $,
            warnings: $('[data-testid="deploy-warning"]')
              .map((_, el) => text($(el), '.govuk-warning-text__text'))
              .get()
          }
        }

        const ROLLBACK_WARNING =
          'Warning v0.13.1 is earlier than v0.13.2, the release QA ' +
          'runs now. Deploying it rolls QA back.'

        test(
          'rollback only: the rollback warning alone, one box labelled ' +
            'as the rollback',
          async () => {
            qaList([
              platformRelease('v0.13.1', {
                order: 'rollback',
                outOfOrder: false
              })
            ])

            const { $, warnings } = await warningsFor('v0.13.1')

            expect(warnings).toEqual([ROLLBACK_WARNING])
            expect($('textarea').length).toBe(1)
            expect(text($, 'label[for="reason"]')).toBe(
              'Why are you rolling QA back?'
            )
          }
        )

        test(
          'out of order only: the out of order warning alone, one box ' +
            'labelled for it',
          async () => {
            qaList([
              platformRelease('v0.15.0', {
                order: 'out-of-order',
                outOfOrder: true
              })
            ])

            const { $, warnings } = await warningsFor('v0.15.0')

            expect(warnings).toEqual([
              'Warning Infradev has not run v0.15.0. Releases usually ' +
                'reach QA after Infradev, so this deployment is recorded ' +
                'as out of order.'
            ])
            expect($('textarea').length).toBe(1)
            expect(text($, 'label[for="reason"]')).toBe(
              'Why are you deploying a release Infradev has not run?'
            )
          }
        )

        test(
          'both: both warnings above one box, labelled as the rollback ' +
            '(12b)',
          async () => {
            qaList([
              platformRelease('v0.13.1', {
                order: 'rollback',
                outOfOrder: true
              })
            ])

            const { $, warnings } = await warningsFor('v0.13.1')

            expect(warnings).toEqual([
              ROLLBACK_WARNING,
              'Warning Infradev has not run v0.13.1. Releases usually ' +
                'reach QA after Infradev.'
            ])
            expect($('textarea').length).toBe(1)
            expect(text($, 'label[for="reason"]')).toBe(
              'Why are you rolling QA back?'
            )
            const html = $('main').html()

            expect(html.lastIndexOf('deploy-warning')).toBeLessThan(
              html.indexOf('id="reason"')
            )
          }
        )

        describe(
          'the environment before it ' + 'is not known (design F Words)',
          () => {
            function qaListWithoutEarlier (releases) {
              backend({
                [`GET ${QA_RELEASES_API}`]: qaReleasesRead({
                  promotesFrom: null,
                  releases: [
                    platformRelease('v0.13.2', { current: true }),
                    ...releases
                  ]
                })
              })
            }

            test(
              'out of order: the warning starts "The environment before ' +
                'it" and the label keeps the lower case within its sentence',
              async () => {
                qaListWithoutEarlier([
                  platformRelease('v0.15.0', {
                    order: 'out-of-order',
                    outOfOrder: true
                  })
                ])

                const { $, warnings } = await warningsFor('v0.15.0')

                expect(warnings).toEqual([
                  'Warning The environment before it has not run v0.15.0. ' +
                    'Releases usually reach QA after the environment before ' +
                    'it, so this deployment is recorded as out of order.'
                ])
                expect(text($, 'label[for="reason"]')).toBe(
                  'Why are you deploying a release the environment before ' +
                    'it has not run?'
                )
              }
            )

            test(
              'both: the second warning starts "The environment before ' +
                'it"',
              async () => {
                qaListWithoutEarlier([
                  platformRelease('v0.13.1', {
                    order: 'rollback',
                    outOfOrder: true
                  })
                ])

                const { warnings } = await warningsFor('v0.13.1')

                expect(warnings).toEqual([
                  ROLLBACK_WARNING,
                  'Warning The environment before it has not run v0.13.1. ' +
                    'Releases usually reach QA after the environment before ' +
                    'it.'
                ])
              }
            )
          }
        )

        test('neither: no warning and no reason box', async () => {
          qaList([
            platformRelease('v0.14.0', { order: 'in-order', outOfOrder: false })
          ])

          const { $, warnings } = await warningsFor('v0.14.0')

          expect(warnings).toEqual([])
          expect($('textarea').length).toBe(0)
        })

        test(
          'takes outOfOrder from the release as the backend lists it, ' +
            'not from what the earlier environment runs',
          async () => {
            qaList([
              platformRelease('v0.13.1', {
                order: 'rollback',
                outOfOrder: false
              })
            ])
            fetchMock.mockClear()

            const { warnings } = await warningsFor('v0.13.1')

            expect(warnings).toEqual([ROLLBACK_WARNING])
            expect(
              fetchMock.mock.calls.filter(([url]) =>
                String(url).endsWith(PLATFORM_API)
              )
            ).toEqual([])
          }
        )
      }
    )

    test('does not use a release chosen for another environment', async () => {
      backend()
      const jar = await choose('v0.15.0')

      const { response } = await get(QA_CHECK_URL, jar)

      expect(response.statusCode).toBe(statusCodes.seeOther)
      expect(response.headers.location).toBe(QA_DEPLOY_URL)
    })

    test(
      'goes back to the question when the chosen release is no longer ' +
        'offered',
      async () => {
        backend()
        const jar = await choose('v0.15.0')
        backend({
          [`GET ${RELEASES_API}`]: releasesRead({ releases: [] })
        })

        const { response } = await get(CHECK_URL, jar)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(DEPLOY_URL)
      }
    )

    test(
      'shows the 403 page to a person ' + 'who is not a Platform Admin (AC9)',
      async () => {
        backend()
        const jar = await choose('v0.15.0')
        backend({ [`GET ${RELEASES_API}`]: FORBIDDEN })

        const { response } = await get(CHECK_URL, jar)

        expect(response.statusCode).toBe(statusCodes.forbidden)
      }
    )

    describe('a release published between the choice and the check', () => {
      // v0.13.2 is the 6th newest when it is chosen. A release published since
      // pushes it to the 7th, outside the 6 saved with the choice, though it is
      // still published; Infradev runs v0.14.0.
      const WINDOWS = [6, 12, 24, 48, 96, 192, 384, 600]
      const CHOSEN = 'v0.13.2'
      const CHOSEN_LIST = [
        'v0.18.0',
        'v0.17.0',
        'v0.16.0',
        'v0.15.0',
        'v0.14.0',
        CHOSEN,
        'v0.13.1'
      ]
      const AFTER_PUBLISHING = ['v0.19.0', ...CHOSEN_LIST]

      // The backend's answer for each window: the newest `limit` tags, and
      // whether there are more (`alwaysMore` for a backend that says so
      // whatever it lists).
      function published (tags, { alwaysMore = false } = {}) {
        return Object.fromEntries(
          WINDOWS.map((limit) => [
            `GET ${RELEASES_API}${limit === 6 ? '' : `&limit=${limit}`}`,
            releasesRead({
              releases: tags.slice(0, limit).map((tag) =>
                platformRelease(tag, {
                  current: tag === 'v0.14.0',
                  order: tag < 'v0.14.0' ? 'rollback' : 'in-order'
                })
              ),
              hasMore: alwaysMore || tags.length > limit
            })
          ])
        )
      }

      async function chosenBeforePublishing () {
        backend(published(CHOSEN_LIST))
        const jar = await choose(CHOSEN)
        const { $ } = await get(CHECK_URL, jar)

        return { jar, key: $('input[name="key"]').attr('value') }
      }

      const askedLimits = () =>
        fetchMock.mock.calls
          .map(([url]) => new URL(String(url)).searchParams.get('limit'))
          .filter(Boolean)
          .map(Number)

      test(
        'finds the choice outside the list it was made from and keeps ' +
          'its key',
        async () => {
          const { jar, key } = await chosenBeforePublishing()
          backend(published(AFTER_PUBLISHING))

          const { response, $ } = await get(CHECK_URL, jar)

          expect(response.statusCode).toBe(statusCodes.ok)
          expect(text($, '.govuk-summary-list__value')).toContain(CHOSEN)
          expect($('input[name="key"]').attr('value')).toBe(key)
        }
      )

      test('deploys it with the key it was chosen with', async () => {
        const { jar, key } = await chosenBeforePublishing()
        const { calls, route } = deployRecorder()
        backend({
          ...published(AFTER_PUBLISHING),
          [`POST ${DEPLOY_API}`]: route
        })

        const { response } = await confirm(
          CHECK_URL,
          { reason: 'Back to the last good release' },
          jar
        )

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(OPERATION_URL)
        expect(calls).toHaveLength(1)
        expect(calls[0].key).toBe(key)
        expect(calls[0].body.release).toBe(CHOSEN)
      })

      test('lists it, chosen, when the question is asked again', async () => {
        const { jar } = await chosenBeforePublishing()
        backend(published(AFTER_PUBLISHING))

        const { $ } = await get(DEPLOY_URL, jar)

        expect($('#release option[selected]').attr('value')).toBe(CHOSEN)
        expect($('input[name="limit"]').attr('value')).toBe('12')
      })

      test(
        'goes back to the question, and clears the choice, when it is ' +
          'no longer published',
        async () => {
          const { jar } = await chosenBeforePublishing()
          backend(published(AFTER_PUBLISHING.filter((tag) => tag !== CHOSEN)))

          const { response } = await get(CHECK_URL, jar)

          expect(response.statusCode).toBe(statusCodes.seeOther)
          expect(response.headers.location).toBe(DEPLOY_URL)
          expect(askedLimits()).toEqual([12])

          const { $ } = await get(DEPLOY_URL, mergeCookies(jar, response))

          expect($('input[name="limit"]').attr('value')).toBe('6')
        }
      )

      test('stops widening at the most the backend lists', async () => {
        const { jar } = await chosenBeforePublishing()
        fetchMock.mockClear()
        backend(
          published(
            AFTER_PUBLISHING.filter((tag) => tag !== CHOSEN),
            { alwaysMore: true }
          )
        )

        const { response } = await get(CHECK_URL, jar)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(askedLimits()).toEqual([12, 24, 48, 96, 192, 384, 600])
      })
    })
  })

  describe(
    'the settings on the check page (18, 21, 22, 23; AC13, AC14, Q2, ' + 'Q6)',
    () => {
      const COMPARE =
        'https://github.com/DEFRA/ai-platform-environments/compare'
      const NEWER_ROW = 'v0.4.0, replacing v0.3.0 (current)'
      const SETTINGS_NOTE =
        'This changes the settings Infradev’s platform runs with. ' +
        'Checks and a plan run first, and nothing changes in Infradev ' +
        'if they fail. The teams in Infradev are then applied again at ' +
        'the same release and settings. You can leave the page while ' +
        'it happens.'
      const BOTH_NOTE =
        'This changes the release and settings Infradev’s platform ' +
        'runs. Checks and a plan run first, and nothing changes in ' +
        'Infradev if they fail. The teams in Infradev are then applied ' +
        'again at the same release and settings. You can leave the ' +
        'page while it happens.'

      const rowsOf = ($) =>
        $('.govuk-summary-list__row')
          .map((_, row) => [
            [
              text($(row), '.govuk-summary-list__key'),
              text($(row), '.govuk-summary-list__value')
            ]
          ])
          .get()

      async function checkFor (release, settings, { url = DEPLOY_URL } = {}) {
        const jar = await choose(release, { url, settings })

        return get(url === DEPLOY_URL ? CHECK_URL : QA_CHECK_URL, jar)
      }

      test(
        'shows newer settings replacing the current ones, says deploying ' +
          'them applies the changes between them, and links to GitHub’s ' +
          'comparison from the earlier tag to the later, asking for no ' +
          'reason (18)',
        async () => {
          backend()

          const { response, $ } = await checkFor('v0.14.0', NEWER_SETTINGS)

          expect(response.statusCode).toBe(statusCodes.ok)
          expect(rowsOf($)).toEqual([
            ['Environment', 'Infradev (Development)'],
            ['Release', 'v0.14.0 (current), not changing'],
            ['Settings', NEWER_ROW]
          ])
          expect(text($, '[data-testid="settings-direction"]')).toBe(
            'v0.4.0 is newer than v0.3.0, Infradev’s current settings, ' +
              'so deploying it applies the changes between them.'
          )
          const link = $(`a[href^="${COMPARE}/"]`)

          expect(link.attr('href')).toBe(`${COMPARE}/v0.3.0...v0.4.0`)
          expect(link.attr('rel')).toBe('noreferrer noopener')
          expect(link.text()).toBe(
            'View the changes in GitHub between v0.3.0 and v0.4.0'
          )
          expect(text($, 'h2')).toContain('Now deploy the settings')
          expect(text($, '[data-testid="deploy-note"]')).toBe(SETTINGS_NOTE)
          expect($('[data-testid="deploy-warning"]').length).toBe(0)
          expect($('textarea').length).toBe(0)
        }
      )

      test(
        'says deploying earlier settings undoes the changes between ' +
          'them, links from the earlier tag to the current one, warns of a ' +
          'settings rollback and asks why in one box (21)',
        async () => {
          backend()

          const { $ } = await checkFor('v0.14.0', EARLIER_SETTINGS)

          expect(rowsOf($)[2]).toEqual([
            'Settings',
            'v0.1.0, replacing v0.3.0 (current)'
          ])
          expect(text($, '[data-testid="settings-direction"]')).toBe(
            'v0.1.0 is earlier than v0.3.0, Infradev’s current settings, ' +
              'so deploying it undoes the changes between them.'
          )
          expect($(`a[href^="${COMPARE}/"]`).attr('href')).toBe(
            `${COMPARE}/v0.1.0...v0.3.0`
          )
          expect(text($, 'h2')).toContain('Now deploy the settings')
          expect($('[data-testid="deploy-warning"]').length).toBe(1)
          expect(text($, '[data-testid="deploy-warning"]')).toContain(
            'Deploying v0.1.0 rolls Infradev’s settings back, so this ' +
              'deployment is recorded as a settings rollback.'
          )
          expect(text($, 'label[for="reason"]')).toBe(
            'Why are you rolling Infradev’s settings back?'
          )
          expect($('textarea').length).toBe(1)
        }
      )

      test('asks for no reason for newer settings (18)', async () => {
        backend()

        const { $ } = await checkFor('v0.14.0', NEWER_SETTINGS)

        expect($('textarea').length).toBe(0)
        expect($('[data-testid="deploy-warning"]').length).toBe(0)
      })

      test.each([
        [
          'a release rollback with earlier settings: both warnings ' +
            'above one box labelled as the release rollback',
          'v0.13.2',
          EARLIER_SETTINGS,
          'Why are you rolling Infradev back?',
          2
        ],
        [
          'a newer release with earlier settings: one warning, the box ' +
            'labelled for the settings',
          'v0.15.0',
          EARLIER_SETTINGS,
          'Why are you rolling Infradev’s settings back?',
          1
        ]
      ])('shows %s (22)', async (_name, release, settings, label, warnings) => {
        backend()

        const { $ } = await checkFor(release, settings)

        expect($('[data-testid="deploy-warning"]').length).toBe(warnings)
        expect(text($, 'label[for="reason"]')).toBe(label)
        expect($('textarea').length).toBe(1)
      })

      test(
        'tells newer from earlier by version, not by the place in the ' +
          'list, when the pin is v0.9.0 and the choice v0.10.0',
        async () => {
          backend({
            [`GET ${SETTINGS_API}`]: settingsRead({
              pinned: { settings: 'v0.9.0', settingsSha: 'a'.repeat(40) },
              settings: [
                platformSettings('v0.9.0', { current: true }),
                platformSettings('v0.10.0')
              ]
            })
          })

          const { $ } = await checkFor('v0.14.0', 'v0.10.0')

          expect(text($, '[data-testid="settings-direction"]')).toBe(
            'v0.10.0 is newer than v0.9.0, Infradev’s current settings, ' +
              'so deploying it applies the changes between them.'
          )
          expect($(`a[href^="${COMPARE}/"]`).attr('href')).toBe(
            `${COMPARE}/v0.9.0...v0.10.0`
          )
        }
      )

      test(
        'keeps one reason box, for the release, when an earlier release ' +
          'comes with newer settings (22)',
        async () => {
          backend()

          const { $ } = await checkFor('v0.13.2', NEWER_SETTINGS)

          expect(rowsOf($)[1]).toEqual([
            'Release',
            'v0.13.2, replacing v0.14.0 (current)'
          ])
          expect(text($, '[data-testid="deploy-warning"]')).toContain(
            'v0.13.2 is earlier than v0.14.0, the release Infradev runs ' +
              'now. Deploying it rolls Infradev back.'
          )
          expect($('textarea').length).toBe(1)
          expect(text($, 'label[for="reason"]')).toBe(
            'Why are you rolling Infradev back?'
          )
          expect(text($, 'h2')).toContain('Now deploy the release and settings')
          expect(text($, '[data-testid="deploy-note"]')).toBe(BOTH_NOTE)
          expect(text($, '[data-testid="settings-direction"]')).toContain(
            'so deploying it applies the changes between them.'
          )
        }
      )

      test(
        'says nothing of changes, and links to none, when the settings ' +
          'are the current ones',
        async () => {
          backend()

          const { $ } = await checkFor('v0.15.0', CURRENT_SETTINGS)

          expect(rowsOf($)[2]).toEqual([
            'Settings',
            'v0.3.0 (current), not changing'
          ])
          expect($('[data-testid="settings-direction"]').length).toBe(0)
          expect($(`a[href^="${COMPARE}/"]`).length).toBe(0)
          expect(text($, 'h2')).toContain('Now deploy the release')
          expect(text($, 'h2')).not.toContain('settings')
        }
      )

      test(
        'names the settings without a comparison when the pin names none ' +
          'yet (25b)',
        async () => {
          backend()

          const { $ } = await checkFor('v0.14.0', NEWER_SETTINGS, {
            url: QA_DEPLOY_URL
          })

          expect(rowsOf($)[2]).toEqual(['Settings', 'v0.4.0'])
          expect($('[data-testid="settings-direction"]').length).toBe(0)
          expect($(`a[href^="${COMPARE}/"]`).length).toBe(0)
          expect(text($, 'h2')).toContain('Now deploy the release and settings')
        }
      )

      test(
        'never asks for a reason for settings, even when the backend ' +
          'marks the unchanged release out of order',
        async () => {
          backend({
            [`GET ${QA_RELEASES_API}`]: qaReleasesRead({
              releases: [
                platformRelease('v0.13.2', {
                  current: true,
                  order: 'out-of-order',
                  outOfOrder: true
                })
              ]
            })
          })

          const { $ } = await checkFor('v0.13.2', NEWER_SETTINGS, {
            url: QA_DEPLOY_URL
          })

          expect($('[data-testid="deploy-warning"]').length).toBe(0)
          expect($('textarea').length).toBe(0)
          expect(rowsOf($)[1]).toEqual([
            'Release',
            'v0.13.2 (current), not changing'
          ])
        }
      )

      test(
        'has a Change link on each of the release and the settings, back ' +
          'to the question, each saying what it changes',
        async () => {
          backend()

          const { $ } = await checkFor('v0.15.0', NEWER_SETTINGS)
          const changes = $('.govuk-summary-list__actions a')
            .map((_, a) => [[$(a).attr('href'), $(a).text().trim()]])
            .get()

          expect(changes).toEqual([
            [DEPLOY_URL, 'Change the release'],
            [DEPLOY_URL, 'Change the settings']
          ])
        }
      )

      describe(
        'when the settings change between the check page and Deploy (23, ' +
          'R1-3, Q6)',
        () => {
          const MERGED = 'v0.5.0'

          // A settings release pinned v0.5.0 after the check page was shown.
          const afterMerge = settingsRead({
            pinned: { settings: MERGED, settingsSha: 'b'.repeat(40) },
            runs: { settings: MERGED, settingsSha: 'b'.repeat(40) },
            settings: [
              platformSettings(MERGED, {
                publishedAt: '2026-12-03T09:00:00.000Z',
                current: true,
                runs: true
              }),
              platformSettings(NEWER_SETTINGS, { order: 'rollback' }),
              platformSettings(CURRENT_SETTINGS, { order: 'rollback' })
            ]
          })

          async function mergedBetweenShownAndConfirmed (after = afterMerge) {
            let current = settingsRead()
            const { calls, route } = deployRecorder()
            backend({
              [`POST ${DEPLOY_API}`]: route,
              [`GET ${SETTINGS_API}`]: () => current
            })
            const jar = await choose('v0.14.0', { settings: NEWER_SETTINGS })
            const shown = await get(CHECK_URL, jar)

            current = after

            return {
              calls,
              jar,
              shown,
              sent: await post(
                CHECK_URL,
                {
                  key: shown.$('input[name="key"]').attr('value'),
                  shown: shown.$('input[name="shown"]').attr('value')
                },
                jar
              )
            }
          }

          test(
            'shows the check page again, with the words that now apply, ' +
              'one sentence for every change, and deploys nothing',
            async () => {
              const { calls, sent } = await mergedBetweenShownAndConfirmed()

              expect(sent.response.statusCode).toBe(statusCodes.conflict)
              expect(text(sent.$, '.govuk-error-summary')).toContain(
                'The deployment details changed since you checked. Check ' +
                  'the answers shown now, then deploy.'
              )
              expect(text(sent.$, '[data-testid="settings-direction"]')).toBe(
                'v0.4.0 is earlier than v0.5.0, Infradev’s current ' +
                  'settings, so deploying it undoes the changes between them.'
              )
              expect(text(sent.$, '.govuk-summary-list')).toContain(
                'replacing v0.5.0 (current)'
              )
              expect(calls).toHaveLength(0)
            }
          )

          test(
            'deploys on the next confirmation of what is shown now, with ' +
              'the same key and the settings chosen',
            async () => {
              const { calls, jar, sent } =
                await mergedBetweenShownAndConfirmed()
              mergeCookies(jar, sent.response)

              const confirmed = await post(
                CHECK_URL,
                {
                  key: sent.$('input[name="key"]').attr('value'),
                  shown: sent.$('input[name="shown"]').attr('value'),
                  reason: 'The merged settings are not wanted.'
                },
                jar
              )

              expect(confirmed.response.statusCode).toBe(statusCodes.seeOther)
              expect(calls).toHaveLength(1)
              expect(calls[0].body).toEqual({
                release: 'v0.14.0',
                settings: NEWER_SETTINGS,
                reason: 'The merged settings are not wanted.'
              })
            }
          )

          test(
            'shows it again when the pin’s settings moved to others that ' +
              'the choice is still newer than',
            async () => {
              const { calls, sent } = await mergedBetweenShownAndConfirmed(
                settingsRead({
                  pinned: { settings: 'v0.2.5', settingsSha: 'c'.repeat(40) },
                  settings: [
                    platformSettings(NEWER_SETTINGS),
                    platformSettings(CURRENT_SETTINGS),
                    platformSettings('v0.2.5', { current: true })
                  ]
                })
              )

              expect(sent.response.statusCode).toBe(statusCodes.conflict)
              expect(calls).toHaveLength(0)
            }
          )

          test(
            'does not show it again when ' + 'nothing it showed has changed',
            async () => {
              const { calls, sent } =
                await mergedBetweenShownAndConfirmed(settingsRead())

              expect(sent.response.statusCode).toBe(statusCodes.seeOther)
              expect(calls).toHaveLength(1)
            }
          )
        }
      )
    }
  )

  describe('deploying (AC1, AC2, AC10)', () => {
    test(
      'asks the backend for the upgrade with a UUID key, no reason, ' +
        'and follows the operation (AC1)',
      async () => {
        const { calls, route } = deployRecorder()
        backend({ [`POST ${DEPLOY_API}`]: route })
        const jar = await choose('v0.15.0')

        const { response } = await confirm(CHECK_URL, {}, jar)

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(OPERATION_URL)
        expect(calls).toHaveLength(1)
        expect(calls[0].key).toMatch(UUID)
        expect(calls[0].body).toEqual({
          release: 'v0.15.0',
          settings: CURRENT_SETTINGS
        })
      }
    )

    test('sends the key the check page showed', async () => {
      const { calls, route } = deployRecorder()
      backend({ [`POST ${DEPLOY_API}`]: route })
      const jar = await choose('v0.15.0')
      const { $ } = await get(CHECK_URL, jar)

      await post(
        CHECK_URL,
        {
          key: $('input[name="key"]').attr('value'),
          shown: $('input[name="shown"]').attr('value')
        },
        jar
      )

      expect(calls[0].key).toBe($('input[name="key"]').attr('value'))
    })

    describe(
      'when what the check page showed has changed by the time it is ' +
        'confirmed (PRRT_kwDOUdSeX86-NTbZ)',
      () => {
        // Another deployment moved the pin after the check page was shown.
        function pinMovedTo (release, releases) {
          return releasesRead({
            runs: { release, deployedAt: '2026-11-20T10:00:00.000Z' },
            pinned: { release, schemaVersion: 1 },
            releases
          })
        }

        // v0.15.0 now replaces v0.14.5, and is still an upgrade.
        const movedToV0145 = pinMovedTo('v0.14.5', [
          platformRelease('v0.15.0'),
          platformRelease('v0.14.5', { current: true }),
          platformRelease('v0.14.0', { order: 'rollback' })
        ])

        // v0.15.0 is now earlier than the release that is current.
        const movedToV0160 = pinMovedTo('v0.16.0', [
          platformRelease('v0.16.0', { current: true }),
          platformRelease('v0.15.0', { order: 'rollback' }),
          platformRelease('v0.14.0', { order: 'rollback' })
        ])

        async function movedBetweenShownAndConfirmed (after) {
          let current = releasesRead()
          const { calls, route } = deployRecorder()
          backend({
            [`POST ${DEPLOY_API}`]: route,
            [`GET ${RELEASES_API}`]: () => current
          })
          const jar = await choose('v0.15.0')
          const shown = await get(CHECK_URL, jar)

          current = after

          return {
            calls,
            jar,
            shown,
            sent: await post(
              CHECK_URL,
              {
                key: shown.$('input[name="key"]').attr('value'),
                shown: shown.$('input[name="shown"]').attr('value')
              },
              jar
            )
          }
        }

        test(
          'shows the check page again with the release it now replaces, ' +
            'and deploys nothing, when the pin moved',
          async () => {
            const { calls, sent } =
              await movedBetweenShownAndConfirmed(movedToV0145)

            expect(sent.response.statusCode).toBe(statusCodes.conflict)
            expect(text(sent.$, '.govuk-error-summary')).toContain(
              'The deployment details changed since you checked. Check ' +
                'the answers shown now, then deploy.'
            )
            expect(text(sent.$, '.govuk-error-summary')).not.toContain(
              'release details'
            )
            expect(text(sent.$, '.govuk-summary-list')).toContain(
              'v0.15.0, replacing v0.14.5 (current)'
            )
            expect(calls).toHaveLength(0)
          }
        )

        test(
          'asks for the reason, and deploys nothing, when the pin moved ' +
            'so that the release is now a rollback',
          async () => {
            const { calls, sent } =
              await movedBetweenShownAndConfirmed(movedToV0160)

            expect(sent.response.statusCode).toBe(statusCodes.conflict)
            expect(text(sent.$, '[data-testid="deploy-warning"]')).toContain(
              'v0.15.0 is earlier than v0.16.0'
            )
            expect(sent.$('textarea')).toHaveLength(1)
            expect(calls).toHaveLength(0)
          }
        )

        test(
          'deploys on the next confirmation of what is shown now, with ' +
            'the same key',
          async () => {
            const { calls, jar, sent } =
              await movedBetweenShownAndConfirmed(movedToV0145)
            mergeCookies(jar, sent.response)

            const confirmed = await post(
              CHECK_URL,
              {
                key: sent.$('input[name="key"]').attr('value'),
                shown: sent.$('input[name="shown"]').attr('value')
              },
              jar
            )

            expect(confirmed.response.statusCode).toBe(statusCodes.seeOther)
            expect(calls).toHaveLength(1)
            expect(calls[0].body).toEqual({
              release: 'v0.15.0',
              settings: CURRENT_SETTINGS
            })
          }
        )

        test(
          'refuses a confirmation that carries nothing of what was ' +
            'shown, with no backend call',
          async () => {
            const { calls, route } = deployRecorder()
            backend({ [`POST ${DEPLOY_API}`]: route })
            const jar = await choose('v0.15.0')
            const { $ } = await get(CHECK_URL, jar)

            const { response } = await post(
              CHECK_URL,
              { key: $('input[name="key"]').attr('value') },
              jar
            )

            expect(response.statusCode).toBe(statusCodes.conflict)
            expect(calls).toHaveLength(0)
          }
        )
      }
    )

    test(
      'sends the reason, trimmed, for a rollback, and follows the ' +
        'operation (AC2)',
      async () => {
        const { calls, route } = deployRecorder()
        backend({ [`POST ${DEPLOY_API}`]: route })
        const jar = await choose('v0.13.2')

        const { response } = await confirm(
          CHECK_URL,
          { reason: '  Teams saw errors after the upgrade.  ' },
          jar
        )

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(calls[0].body).toEqual({
          release: 'v0.13.2',
          settings: CURRENT_SETTINGS,
          reason: 'Teams saw errors after the upgrade.'
        })
      }
    )

    test(
      'sends the reason, trimmed, for earlier settings alone, and ' +
        'follows the operation (AC3)',
      async () => {
        const { calls, route } = deployRecorder()
        backend({ [`POST ${DEPLOY_API}`]: route })
        const jar = await choose('v0.14.0', { settings: EARLIER_SETTINGS })

        const { response } = await confirm(
          CHECK_URL,
          { reason: '  The quota change broke the gateway.  ' },
          jar
        )

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(calls[0].body).toEqual({
          release: 'v0.14.0',
          settings: EARLIER_SETTINGS,
          reason: 'The quota change broke the gateway.'
        })
      }
    )

    test(
      'asks for the reason, in the summary and on the field, with no ' +
        'backend call, for earlier settings (AC2)',
      async () => {
        const { calls, route } = deployRecorder()
        backend({ [`POST ${DEPLOY_API}`]: route })
        const jar = await choose('v0.14.0', { settings: EARLIER_SETTINGS })
        const message = 'Enter why you are rolling Infradev’s settings back'

        const { response, $ } = await confirm(CHECK_URL, { reason: '   ' }, jar)

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '.govuk-error-summary')).toContain(message)
        expect($('.govuk-error-summary a').attr('href')).toBe('#reason')
        expect(text($, '#reason-error')).toBe(`Error: ${message}`)
        expect(calls).toHaveLength(0)
      }
    )

    test(
      'sends no reason for newer settings ' + 'even when one is posted (AC4)',
      async () => {
        const { calls, route } = deployRecorder()
        backend({ [`POST ${DEPLOY_API}`]: route })
        const jar = await choose('v0.14.0', { settings: NEWER_SETTINGS })

        await confirm(CHECK_URL, { reason: 'unasked' }, jar)

        expect(calls[0].body).toEqual({
          release: 'v0.14.0',
          settings: NEWER_SETTINGS
        })
      }
    )

    test('deploys to QA by its own route', async () => {
      const { calls, route } = deployRecorder()
      backend({ [`POST ${QA_DEPLOY_API}`]: route })
      const jar = await choose('v0.15.0', { url: QA_DEPLOY_URL })

      const { response } = await confirm(
        QA_CHECK_URL,
        { reason: 'Needed for testing this week.' },
        jar
      )

      expect(response.statusCode).toBe(statusCodes.seeOther)
      expect(calls[0].body.release).toBe('v0.15.0')
    })

    test.each([
      ['rollback', 'v0.13.2', 'Enter why you are rolling Infradev back'],
      [
        'out of order',
        'v0.15.0',
        'Enter why you are deploying a release Infradev has not run'
      ]
    ])(
      'asks for the reason, in the summary and on the field, with no ' +
        'backend call, for a %s (05b, 13b, AC2)',
      async (_name, release, message) => {
        const { calls, route } = deployRecorder()
        const environment = release === 'v0.13.2' ? 'infradev' : 'qa'
        backend({
          [`POST ${DEPLOY_API}`]: route,
          [`POST ${QA_DEPLOY_API}`]: route
        })
        const urls =
          environment === 'infradev'
            ? [DEPLOY_URL, CHECK_URL]
            : [QA_DEPLOY_URL, QA_CHECK_URL]
        const jar = await choose(release, { url: urls[0] })

        const { response, $ } = await confirm(urls[1], { reason: '   ' }, jar)

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect($('title').text()).toContain('Error: Check before you deploy')
        expect(text($, '.govuk-error-summary')).toContain(message)
        expect($('.govuk-error-summary a').attr('href')).toBe('#reason')
        expect(text($, '#reason-error')).toBe(`Error: ${message}`)
        expect(calls).toHaveLength(0)
      }
    )

    test(
      'keeps what was typed when the reason is too long, and refuses ' +
        '501 characters but takes 500',
      async () => {
        const { calls, route } = deployRecorder()
        backend({ [`POST ${DEPLOY_API}`]: route })
        const jar = await choose('v0.13.2')

        const tooLong = await confirm(
          CHECK_URL,
          { reason: 'a'.repeat(MAX_REASON + 1) },
          jar
        )

        expect(tooLong.response.statusCode).toBe(statusCodes.badRequest)
        expect(text(tooLong.$, '#reason-error')).toBe(
          'Error: Reason must be 500 characters or fewer'
        )
        expect(tooLong.$('textarea').text()).toBe('a'.repeat(MAX_REASON + 1))
        expect(calls).toHaveLength(0)

        const fits = await confirm(
          CHECK_URL,
          { reason: 'a'.repeat(MAX_REASON) },
          jar
        )

        expect(fits.response.statusCode).toBe(statusCodes.seeOther)
        expect(calls).toHaveLength(1)
      }
    )

    test(
      'does not send a reason for an ' + 'upgrade even when one is posted',
      async () => {
        const { calls, route } = deployRecorder()
        backend({ [`POST ${DEPLOY_API}`]: route })
        const jar = await choose('v0.15.0')

        await confirm(CHECK_URL, { reason: 'unasked' }, jar)

        expect(calls[0].body).toEqual({
          release: 'v0.15.0',
          settings: CURRENT_SETTINGS
        })
      }
    )

    test(
      'uses the same key when the check is sent again after a failure, ' +
        'and when the same release is chosen again',
      async () => {
        const { calls, route } = deployRecorder(BAD_GATEWAY)
        backend({ [`POST ${DEPLOY_API}`]: route })
        let jar = await choose('v0.15.0')

        await confirm(CHECK_URL, {}, jar)
        jar = await choose('v0.15.0')
        await confirm(CHECK_URL, {}, jar)

        expect(calls).toHaveLength(2)
        expect(calls[1].key).toBe(calls[0].key)
      }
    )

    test('uses a new key for a different release', async () => {
      const { calls, route } = deployRecorder(BAD_GATEWAY)
      backend({ [`POST ${DEPLOY_API}`]: route })
      let jar = await choose('v0.15.0')

      await confirm(CHECK_URL, {}, jar)
      jar = await choose('v0.13.2')
      await confirm(CHECK_URL, { reason: 'Rolling back.' }, jar)

      expect(calls[1].key).not.toBe(calls[0].key)
    })

    test(
      'uses a new key for the same release with different settings ' + '(R1-4)',
      async () => {
        const { calls, route } = deployRecorder(BAD_GATEWAY)
        backend({ [`POST ${DEPLOY_API}`]: route })
        let jar = await choose('v0.15.0')

        await confirm(CHECK_URL, {}, jar)
        jar = await choose('v0.15.0', { settings: NEWER_SETTINGS })
        await confirm(CHECK_URL, {}, jar)

        expect(calls[1].key).not.toBe(calls[0].key)
      }
    )

    test(
      'sends the settings chosen, and no reason, for settings alone, ' +
        'with the release the pin names (AC15)',
      async () => {
        const { calls, route } = deployRecorder()
        backend({ [`POST ${DEPLOY_API}`]: route })
        const jar = await choose('v0.14.0', { settings: NEWER_SETTINGS })

        const { response } = await confirm(
          CHECK_URL,
          { reason: 'unasked' },
          jar
        )

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(OPERATION_URL)
        expect(calls[0].body).toEqual({
          release: 'v0.14.0',
          settings: NEWER_SETTINGS
        })
      }
    )

    test(
      'sends the reason with both, for an earlier release with newer ' +
        'settings',
      async () => {
        const { calls, route } = deployRecorder()
        backend({ [`POST ${DEPLOY_API}`]: route })
        const jar = await choose('v0.13.2', { settings: NEWER_SETTINGS })

        await confirm(
          CHECK_URL,
          { reason: 'Rolling back, with the quota.' },
          jar
        )

        expect(calls[0].body).toEqual({
          release: 'v0.13.2',
          settings: NEWER_SETTINGS,
          reason: 'Rolling back, with the quota.'
        })
      }
    )

    test(
      'goes back to the question when the choice has gone from the ' +
        'session',
      async () => {
        const { calls, route } = deployRecorder()
        backend({ [`POST ${DEPLOY_API}`]: route })

        const { response } = await post(CHECK_URL, { key: 'any' })

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(DEPLOY_URL)
        expect(calls).toHaveLength(0)
      }
    )

    test(
      'does not deploy twice: once it ' + 'has gone, the choice is cleared',
      async () => {
        const { calls, route } = deployRecorder()
        backend({ [`POST ${DEPLOY_API}`]: route })
        const jar = await choose('v0.15.0')
        const first = await confirm(CHECK_URL, {}, jar)
        mergeCookies(jar, first.response)

        const second = await post(CHECK_URL, { key: 'any' }, jar)

        expect(second.response.headers.location).toBe(DEPLOY_URL)
        expect(calls).toHaveLength(1)
      }
    )

    test(
      'refuses a key that is not the one the check page showed, with ' +
        'no backend call',
      async () => {
        const { calls, route } = deployRecorder()
        backend({ [`POST ${DEPLOY_API}`]: route })
        const jar = await choose('v0.15.0')

        const { response, $ } = await post(CHECK_URL, { key: 'other' }, jar)

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text($, '.govuk-error-summary')).toContain(
          'Your answers changed in another window.'
        )
        expect(calls).toHaveLength(0)
      }
    )

    test(
      'shows the check page again, not a blank one, when the answers ' +
        'are not text',
      async () => {
        backend()
        const jar = await choose('v0.15.0')

        const { response, $ } = await post(CHECK_URL, { key: ['a', 'b'] }, jar)

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '.govuk-error-summary')).toContain(
          'We could not read your answers.'
        )
      }
    )

    test('refuses a post without the CSRF token', async () => {
      backend()
      const jar = await choose('v0.15.0')

      const response = await server.inject({
        method: 'POST',
        url: CHECK_URL,
        headers: { cookie: cookieHeader(jar) },
        payload: { key: 'any' }
      })

      expect(response.statusCode).toBe(statusCodes.forbidden)
    })
  })

  describe('what the backend refuses', () => {
    async function refused (
      answer,
      { release = 'v0.15.0', settings = CURRENT_SETTINGS, reason } = {}
    ) {
      const { route } = deployRecorder(answer)
      backend({ [`POST ${DEPLOY_API}`]: route })
      const jar = await choose(release, { settings })

      return confirm(CHECK_URL, reason ? { reason } : {}, jar)
    }

    test(
      'goes to the Platform tab with a message when a deployment is ' +
        'already open (AC5)',
      async () => {
        const { response, jar } = await refused(
          refusal(409, 'platform-deploy-in-progress')
        )

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(PLATFORM_URL)

        mergeCookies(jar, response)
        backend()
        const { $ } = await get(PLATFORM_URL, jar)

        expect(text($, '[data-testid="team-notification"]')).toContain(
          'A deployment to Infradev is already in progress. You can ' +
            'deploy again when it finishes.'
        )
      }
    )

    test(
      'asks for a different release or different settings when nothing ' +
        'would change (pin-unchanged), on the release, clearing the ' +
        'choice',
      async () => {
        const { response, $, jar } = await refused(
          refusal(409, 'pin-unchanged')
        )

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text($, '#release-error')).toBe(
          'Error: Choose a different release or different settings'
        )
        expect($('.govuk-error-summary a').attr('href')).toBe('#release')
        expect(text($, '#settings-error')).toBe(
          'Error: Choose a different release or different settings'
        )
        expect($('#release').length).toBe(1)

        mergeCookies(jar, response)
        const next = await get(CHECK_URL, jar)

        expect(next.response.headers.location).toBe(DEPLOY_URL)
      }
    )

    test(
      'asks for settings from the list when the backend finds they are ' +
        'not a published settings release (settings-not-found), on the ' +
        'settings, clearing the choice',
      async () => {
        const { response, $, jar } = await refused(
          refusal(404, 'settings-not-found'),
          { settings: NEWER_SETTINGS }
        )

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '.govuk-error-summary')).toContain(
          'v0.4.0 is not a published settings release. Choose settings ' +
            'from the list'
        )
        expect($('.govuk-error-summary a').attr('href')).toBe('#settings')
        expect(text($, '#settings-error')).toBe(
          'Error: v0.4.0 is not a published settings release. Choose ' +
            'settings from the list'
        )

        mergeCookies(jar, response)
        const next = await get(CHECK_URL, jar)

        expect(next.response.headers.location).toBe(DEPLOY_URL)
      }
    )

    test(
      'does not know release-already-pinned any more: pin-unchanged ' +
        'replaced it',
      async () => {
        const { response } = await refused(
          refusal(409, 'release-already-pinned')
        )

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )

    test(
      'says a release before the settings pin cannot be deployed, and ' +
        'asks for a newer one, clearing the choice (D14, AC17)',
      async () => {
        const { response, $, jar } = await refused(
          refusal(409, 'release-before-settings-pin'),
          { release: 'v0.13.1', reason: 'Back to the old one.' }
        )

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text($, '.govuk-error-summary')).toContain(
          'v0.13.1 is too old to deploy to Infradev: it does not ' +
            'support the settings Infradev now uses. Choose a newer ' +
            'release'
        )
        expect($('.govuk-error-summary a').attr('href')).toBe('#release')
        expect(text($, '#release-error')).toContain('Choose a newer release')

        mergeCookies(jar, response)
        const next = await get(CHECK_URL, jar)

        expect(next.response.headers.location).toBe(DEPLOY_URL)
      }
    )

    test(
      'asks for a release from the list ' + 'when the backend has none such',
      async () => {
        const { response, $ } = await refused(refusal(404, 'release-not-found'))

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '#release-error')).toBe(
          'Error: v0.15.0 is not a published release. Choose a release ' +
            'from the list'
        )
      }
    )

    test('says there is no such environment', async () => {
      const { response, $ } = await refused(
        refusal(404, 'environment-not-found')
      )

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect(text($, 'h1')).toBe('Environment not found')
    })

    test(
      'asks for the check to be done again when the key was used for ' +
        'something else',
      async () => {
        const { response, $ } = await refused(
          refusal(409, 'idempotency-key-reused')
        )

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text($, 'h1')).toBe('Check your answers again')
        expect($('a[href$="/deploy"]').length).toBeGreaterThan(0)
      }
    )

    test.each(['reason-required', 'reason-too-long'])(
      'shows the reason problem on the check page when the backend ' +
        'refuses with %s',
      async (code) => {
        const { response, $ } = await refused(refusal(400, code), {
          release: 'v0.13.2',
          reason: 'Because'
        })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '#reason-error')).toContain('Error:')
        expect($('textarea').text()).toBe('Because')
      }
    )

    test(
      'says it is the settings a reason is for when the backend ' +
        'refuses earlier settings without one',
      async () => {
        const { response, $ } = await refused(refusal(400, 'reason-required'), {
          release: 'v0.14.0',
          settings: EARLIER_SETTINGS,
          reason: 'Because'
        })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(text($, '#reason-error')).toBe(
          'Error: Enter why you are rolling Infradev’s settings back'
        )
      }
    )

    test(
      'says it is not known whether the deployment started, and to ' +
        'check Platform deployments before trying again, when the ' +
        'backend cannot be reached (PRRT_kwDOUdSeX86-NTaV)',
      async () => {
        const { response, $ } = await refused(BAD_GATEWAY)

        expect(response.statusCode).toBe(statusCodes.badGateway)
        expect(text($, '.govuk-error-summary')).toContain(
          'We could not tell whether the deployment started. Check ' +
            'Platform deployments before you try again.'
        )
        expect(text($, '.govuk-error-summary')).not.toContain(
          'Nothing was changed'
        )
        expect($('input[name="key"]').attr('value')).toMatch(UUID)
      }
    )

    test(
      'keeps the key when the backend accepted the deployment but the ' +
        'answer was lost, so trying again is the same request and does ' +
        'not deploy twice (PRRT_kwDOUdSeX86-NTaV)',
      async () => {
        const keys = []
        backend({
          [`POST ${DEPLOY_API}`]: async (request) => {
            keys.push(request.headers.get('idempotency-key'))

            // The first request is accepted and its answer lost; the repeat of
            // the same key is answered with the same operation.
            return keys.length === 1 ? BAD_GATEWAY : reply(202, ACCEPTED)
          }
        })
        const jar = await choose('v0.15.0')

        const lost = await confirm(CHECK_URL, {}, jar)
        mergeCookies(jar, lost.response)
        const again = await confirm(CHECK_URL, {}, jar)

        expect(lost.response.statusCode).toBe(statusCodes.badGateway)
        expect(lost.$('input[name="key"]').attr('value')).toBe(keys[0])
        expect(again.response.statusCode).toBe(statusCodes.seeOther)
        expect(again.response.headers.location).toBe(OPERATION_URL)
        expect(keys).toHaveLength(2)
        expect(keys[1]).toBe(keys[0])
      }
    )

    describe(
      'after an answer is lost, the same body is asked again under the ' +
        'key (PRRT_kwDOUdSeX86-mQ3P)',
      () => {
        // A backend that accepted the first request and lost its answer: it
        // answers the same key and body with the operation, and the same key
        // with another body as reused.
        function acceptsFirstAndLosesAnswer () {
          const seen = []
          const route = async (request) => {
            const call = {
              key: request.headers.get('idempotency-key'),
              body: await request.json()
            }
            seen.push(call)

            if (seen.length === 1) {
              return BAD_GATEWAY
            }

            return call.key === seen[0].key &&
              JSON.stringify(call.body) === JSON.stringify(seen[0].body)
              ? reply(202, ACCEPTED)
              : refusal(409, 'idempotency-key-reused')
          }

          return { seen, route }
        }

        test('sends the first reason again, not an edited one', async () => {
          const { seen, route } = acceptsFirstAndLosesAnswer()
          backend({ [`POST ${DEPLOY_API}`]: route })
          const jar = await choose('v0.13.2')

          const lost = await confirm(CHECK_URL, { reason: 'First words.' }, jar)
          mergeCookies(jar, lost.response)
          const again = await confirm(
            CHECK_URL,
            { reason: 'Edited words.' },
            jar
          )

          expect(lost.response.statusCode).toBe(statusCodes.badGateway)
          expect(again.response.statusCode).toBe(statusCodes.seeOther)
          expect(again.response.headers.location).toBe(OPERATION_URL)
          expect(seen).toHaveLength(2)
          expect(seen[1]).toEqual(seen[0])
          expect(seen[1].body.reason).toBe('First words.')
        })

        test(
          'sends the first settings again when the same release and ' +
            'settings are chosen again, under the same key',
          async () => {
            const { seen, route } = acceptsFirstAndLosesAnswer()
            backend({ [`POST ${DEPLOY_API}`]: route })
            let jar = await choose('v0.15.0', { settings: NEWER_SETTINGS })
            mergeCookies(jar, (await confirm(CHECK_URL, {}, jar)).response)
            jar = await choose('v0.15.0', { settings: NEWER_SETTINGS })

            const again = await confirm(CHECK_URL, {}, jar)

            expect(again.response.statusCode).toBe(statusCodes.seeOther)
            expect(seen).toHaveLength(2)
            expect(seen[1]).toEqual(seen[0])
            expect(seen[1].body.settings).toBe(NEWER_SETTINGS)
          }
        )

        test(
          'does not send the old settings under an old key when the same ' +
            'release is chosen again with other settings (R1-4)',
          async () => {
            const seen = []
            const route = async (request) => {
              seen.push({
                key: request.headers.get('idempotency-key'),
                body: await request.json()
              })

              // The first request's answer is lost; any other is accepted.
              return seen.length === 1 ? BAD_GATEWAY : reply(202, ACCEPTED)
            }
            backend({ [`POST ${DEPLOY_API}`]: route })
            let jar = await choose('v0.15.0', { settings: NEWER_SETTINGS })
            mergeCookies(jar, (await confirm(CHECK_URL, {}, jar)).response)
            jar = await choose('v0.15.0', { settings: EARLIER_SETTINGS })

            const again = await confirm(
              CHECK_URL,
              { reason: 'The newer settings broke the gateway.' },
              jar
            )

            expect(again.response.statusCode).toBe(statusCodes.seeOther)
            expect(seen).toHaveLength(2)
            expect(seen[1].key).not.toBe(seen[0].key)
            expect(seen[1].body).toEqual({
              release: 'v0.15.0',
              settings: EARLIER_SETTINGS,
              reason: 'The newer settings broke the gateway.'
            })
          }
        )

        test(
          'sends the first body again when the release has become a ' +
            'rollback since, with no reason asked for',
          async () => {
            const { seen, route } = acceptsFirstAndLosesAnswer()
            backend({ [`POST ${DEPLOY_API}`]: route })
            const jar = await choose('v0.15.0')
            const lost = await confirm(CHECK_URL, {}, jar)
            mergeCookies(jar, lost.response)
            backend({
              [`POST ${DEPLOY_API}`]: route,
              [`GET ${RELEASES_API}`]: releasesRead({
                releases: [
                  platformRelease('v0.15.0', { order: 'rollback' }),
                  platformRelease('v0.14.0', { current: true })
                ]
              })
            })

            const again = await confirm(CHECK_URL, {}, jar)

            expect(again.response.statusCode).toBe(statusCodes.seeOther)
            expect(again.response.headers.location).toBe(OPERATION_URL)
            expect(seen[1]).toEqual(seen[0])
            expect(seen[1].body).toEqual({
              release: 'v0.15.0',
              settings: CURRENT_SETTINGS
            })
          }
        )

        test(
          'asks for the reason, and sends it, when the backend never had ' +
            'the first request and now needs one',
          async () => {
            const calls = []
            const refuseThenAccept = async (request) => {
              calls.push(await request.json())

              if (calls.length === 1) {
                return BAD_GATEWAY
              }

              return calls.length === 2
                ? refusal(400, 'reason-required')
                : reply(202, ACCEPTED)
            }
            backend({ [`POST ${DEPLOY_API}`]: refuseThenAccept })
            const jar = await choose('v0.15.0')
            mergeCookies(jar, (await confirm(CHECK_URL, {}, jar)).response)
            backend({
              [`POST ${DEPLOY_API}`]: refuseThenAccept,
              [`GET ${RELEASES_API}`]: releasesRead({
                releases: [
                  platformRelease('v0.15.0', { order: 'rollback' }),
                  platformRelease('v0.14.0', { current: true })
                ]
              })
            })

            const asked = await confirm(CHECK_URL, {}, jar)
            mergeCookies(jar, asked.response)
            const given = await confirm(CHECK_URL, { reason: 'Needed.' }, jar)

            expect(asked.response.statusCode).toBe(statusCodes.badRequest)
            expect(given.response.statusCode).toBe(statusCodes.seeOther)
            expect(calls[2]).toEqual({
              release: 'v0.15.0',
              settings: CURRENT_SETTINGS,
              reason: 'Needed.'
            })
          }
        )
      }
    )

    test(
      'shows the 403 page to a person ' + 'who is not a Platform Admin',
      async () => {
        const { response, $ } = await refused(FORBIDDEN)

        expect(response.statusCode).toBe(statusCodes.forbidden)
        expect(text($, 'h1')).toBe('Only a Platform Admin can use this page')
      }
    )

    test(
      'throws a refusal with a code it does not know, rather than ' +
        'showing a wrong page',
      async () => {
        const { response } = await refused(refusal(400, 'invalid-request'))

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )

    test(
      'is a fault, not a refusal, when the backend accepts it with an ' +
        'answer it cannot follow',
      async () => {
        const { response } = await refused(reply(202, {}))

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )
  })
})
