import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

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
  CURRENT_SETTINGS,
  NEWER_SETTINGS,
  OPERATION_API,
  OPERATION_ID,
  OPERATION_URL,
  PLATFORM_API,
  deployedOperation,
  failedPlatformOperation,
  platformEnvironment,
  platformOperation,
  platformRead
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

const RETRY_API = `${OPERATION_API}/retry`
const RETRY_URL = `${OPERATION_URL}/retry`
const FRAGMENT_URL = `${OPERATION_URL}?fragment=status`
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
const NOT_FOUND = reply(404, {
  statusCode: 404,
  code: 'operation-not-found',
  message: 'Not Found'
})
const ACCEPTED = { operation: { id: OPERATION_ID, state: 'requested' } }

const OUT_OF_ORDER = {
  release: 'v0.15.0',
  previousRelease: 'v0.13.2',
  order: 'out-of-order',
  reason: 'A fix is needed for QA testing this week.'
}

// `root` is the page's `$`, or a selection to look inside.
function text (root, selector) {
  const found =
    typeof root === 'function' ? root(selector) : root.find(selector)

  return found.text().replace(/\s+/g, ' ').trim()
}

function stepLabels ($) {
  return $('[data-testid="step-list-item"] .app-step-list__label')
    .map((_, el) => text($, el))
    .get()
}

describe('the admin Platform deployment page', () => {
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
    cookies = await signInViaOidc(server, fetchMock, { isPlatformAdmin: true })
  })

  function backend (operation = platformOperation(), routes = {}) {
    mockApi(fetchMock, {
      [`GET ${OPERATION_API}`]: operation,
      [`GET ${PLATFORM_API}`]: platformRead(),
      ...routes
    })
  }

  async function get (url = OPERATION_URL, jar = cookies) {
    const response = await server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(jar) }
    })

    return { response, $: load(response.result ?? '') }
  }

  async function post (url = RETRY_URL, payload = {}, jar = cookies) {
    const response = await server.inject({
      method: 'POST',
      url,
      headers: { cookie: cookieHeader(jar) },
      payload: { crumb: jar.crumb, ...payload }
    })

    return { response, $: load(response.result ?? '') }
  }

  function backendCalls () {
    return fetchMock.mock.calls
      .map(([url, init]) => `${init?.method ?? 'GET'} ${new URL(url).pathname}`)
      .filter((call) => call.includes('/v1/admin'))
  }

  describe('while it is deploying (06, 14, 14b)', () => {
    test(
      'says Deploying {release} to {environment}, the steps with Ready ' +
        'to use last, who asked and where it is (AC1, Q1 A)',
      async () => {
        backend()

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.ok)
        expect($('title').text()).toContain(
          'Deploying v0.15.0 to Infradev - Admin'
        )
        expect(text($, 'h1')).toBe('Deploying v0.15.0 to Infradev')
        expect(text($, '.govuk-caption-xl, .govuk-caption-l')).toBe('Infradev')
        expect(stepLabels($)).toEqual([
          'Done: Request received',
          'Done: Checks passed',
          'In progress: Deploying',
          'Not started: Deployed',
          'Not started: Ready to use'
        ])
        expect(text($, '[data-testid="deploy-asked-by"]')).toBe(
          'Asked for by Jo Bloggs at 11:24'
        )
        expect(text($, '[data-testid="deploy-step"]')).toBe('Step 3 of 5.')
        expect(text($, '[data-testid="deploy-lead"]')).toContain(
          'You can leave this page and come back.'
        )
      }
    )

    test(
      'keeps the steps in a polite live region the script refreshes, ' +
        'with a Check progress link for browsers without script (AC12)',
      async () => {
        backend()

        const { $ } = await get()
        const region = $('[aria-live="polite"][data-progress-refresh]')

        expect(region.attr('data-progress-refresh')).toBe(FRAGMENT_URL)
        expect(region.find('[data-in-progress]').attr('data-in-progress')).toBe(
          'true'
        )
        expect(region.find('[data-testid="step-list"]')).toHaveLength(1)
        expect(region.find('[data-testid="check-progress"]').attr('href')).toBe(
          OPERATION_URL
        )
        expect(text(region, '[data-testid="check-progress"]')).toBe(
          'Check progress'
        )
      }
    )

    test('links to the run', async () => {
      backend()

      const { $ } = await get()
      const link = $('[data-testid="view-run"]')

      expect(link.attr('href')).toBe(
        'https://github.com/DEFRA/ai-platform-deployments/actions/runs/7'
      )
      expect(text($, '[data-testid="view-run"]')).toBe(
        'View the run that is deploying v0.15.0'
      )
    })

    test(
      'has Home, Admin, Platform deployments and the page as its ' +
        'breadcrumbs, and no Try again or Choose another release',
      async () => {
        backend()

        const { $ } = await get()

        expect(
          $('.govuk-breadcrumbs__list-item')
            .map((_, el) => $(el).text().trim())
            .get()
        ).toEqual([
          'Home',
          'Admin',
          'Platform deployments',
          'Deploying v0.15.0 to Infradev'
        ])
        expect($('[data-testid="try-again"]')).toHaveLength(0)
        expect($('[data-testid="choose-another-release"]')).toHaveLength(0)
        expect(text($, '[data-testid="back-to-platform"]')).toBe(
          'Back to Platform deployments'
        )
      }
    )

    test('has no order tag for a release in order', async () => {
      backend()

      const { $ } = await get()

      expect($('[data-testid="order-tag"]')).toHaveLength(0)
    })

    test(
      'shows a blue settings rollback tag outside the refreshed live ' +
        'region',
      async () => {
        backend(
          platformOperation({
            platform: {
              release: 'v0.14.0',
              previousRelease: 'v0.14.0',
              settings: 'v0.1.0',
              previousSettings: CURRENT_SETTINGS,
              order: 'in-order',
              settingsOrder: 'rollback',
              reason: 'The quota change broke the gateway.'
            }
          })
        )

        const { response, $ } = await get()
        const tag = $('[data-testid="settings-order-tag"]')
        const region = $('[aria-live="polite"][data-progress-refresh]')

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text(tag, '.govuk-tag')).toBe('Settings rollback')
        expect(tag.find('.govuk-tag').hasClass('govuk-tag--blue')).toBe(true)
        expect(text($, '[data-testid="settings-order-tag"]')).toBe(
          'Settings rollback Earlier than Infradev’s settings when ' +
            'this deployment was asked for.'
        )
        expect(region).toHaveLength(1)
        expect(region.find('[data-testid="settings-order-tag"]')).toHaveLength(
          0
        )
        expect(tag.next()[0]).toBe(region[0])
      }
    )

    test(
      'shows no settings order tag for in-order settings while ' + 'deploying',
      async () => {
        backend(
          platformOperation({
            platform: {
              release: 'v0.15.0',
              previousRelease: 'v0.14.0',
              settings: NEWER_SETTINGS,
              previousSettings: CURRENT_SETTINGS,
              order: 'in-order',
              settingsOrder: 'in-order',
              reason: null
            }
          })
        )

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.ok)
        expect($('[aria-live="polite"][data-progress-refresh]')).toHaveLength(1)
        expect($('[data-testid="settings-order-tag"]')).toHaveLength(0)
      }
    )

    test(
      'tags an out of order deployment orange and names the ' +
        'environment that has not run the release (AC3)',
      async () => {
        backend(
          platformOperation({ environment: 'qa', platform: OUT_OF_ORDER }),
          {
            [`GET ${PLATFORM_API}`]: platformRead({
              environments: [
                platformEnvironment(),
                platformEnvironment({ name: 'qa', promotesFrom: 'infradev' })
              ]
            })
          }
        )

        const { $ } = await get()

        expect(text($, '[data-testid="order-tag"] .govuk-tag')).toBe(
          'Out of order'
        )
        expect(
          $('[data-testid="order-tag"] .govuk-tag').hasClass(
            'govuk-tag--orange'
          )
        ).toBe(true)
        expect(text($, '[data-testid="order-tag"]')).toBe(
          'Out of order Infradev has not run v0.15.0.'
        )
      }
    )

    test(
      'still shows the page when what the environment before runs ' +
        'cannot be read, with the words that do not name it',
      async () => {
        backend(
          platformOperation({ environment: 'qa', platform: OUT_OF_ORDER }),
          {
            [`GET ${PLATFORM_API}`]: BAD_GATEWAY
          }
        )

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, '[data-testid="order-tag"]')).toBe(
          'Out of order The environment before it has not run v0.15.0.'
        )
      }
    )

    test(
      'does not read the platform ' + 'for a release in order (speed)',
      async () => {
        backend()
        fetchMock.mockClear()

        await get()

        expect(backendCalls()).toEqual([`GET ${OPERATION_API}`])
      }
    )

    test('tags a rollback', async () => {
      backend(
        platformOperation({
          platform: {
            release: 'v0.13.2',
            previousRelease: 'v0.14.0',
            order: 'rollback',
            reason: 'v0.14.0 broke the queue.'
          }
        })
      )

      const { $ } = await get()

      expect(text($, '[data-testid="order-tag"]')).toBe(
        'Rollback Earlier than Infradev’s release when this ' +
          'deployment was asked for.'
      )
    })

    test(
      'explains a rollback against no release, with pin and runs ' +
        'apart, and reads no platform (P2-F9)',
      async () => {
        backend(
          platformOperation({
            platform: {
              release: 'v0.13.5',
              previousRelease: 'v0.13.0',
              order: 'rollback',
              reason: 'Needed.'
            }
          })
        )
        fetchMock.mockClear()

        const { $ } = await get()

        expect(text($, '[data-testid="order-tag"]')).not.toMatch(/v0\.13\.0/)
        expect(backendCalls()).toEqual([`GET ${OPERATION_API}`])
      }
    )
  })

  describe('when it is deployed (07, 15, 15b)', () => {
    test(
      'shows a Deployed panel and what was done: release, previous ' +
        'release, who asked, when it finished and the run (AC1)',
      async () => {
        backend(deployedOperation())

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.ok)
        expect($('title').text()).toContain(
          'v0.15.0 deployed to Infradev - Admin'
        )
        expect(text($, '[data-testid="deployed-panel"]')).toBe(
          'v0.15.0 deployed to Infradev'
        )
        expect(
          $('.govuk-summary-list__row')
            .map((_, el) => text($, el))
            .get()
        ).toEqual([
          'Release v0.15.0',
          'Previous release v0.14.0',
          'Asked for By Jo Bloggs at 11:24',
          expect.stringMatching(/^Finished (Today at 11:58|26 November)$/),
          'Run report View the run that deployed v0.15.0'
        ])
        expect(
          $('.govuk-summary-list a[href^="https://github.com/"]').attr('href')
        ).toBe(
          'https://github.com/DEFRA/ai-platform-deployments/actions/runs/7'
        )
      }
    )

    test(
      'has a link to deploy again and one back to the tab, and no ' +
        'advice to deploy the release it replaced to roll back ' +
        '(PRRT_kwDOUdSeX86-NTcy)',
      async () => {
        backend(deployedOperation())

        const { $ } = await get()

        expect($('[data-testid="roll-back"]')).toHaveLength(0)
        expect(text($, 'main')).not.toContain('roll it back')
        expect(text($, 'main')).not.toContain('If something is wrong')
        expect($('[data-testid="deploy-again"]').attr('href')).toBe(
          '/admin/platform/infradev/deploy'
        )
        expect(text($, '[data-testid="deploy-again"]')).toBe(
          'Deploy to Infradev'
        )
        expect($('[data-testid="back-to-platform"]').attr('href')).toBe(
          '/admin/platform'
        )
        expect($('[data-progress-refresh]')).toHaveLength(0)
      }
    )

    test(
      'does not name the failed release as the one to roll back to, ' +
        'after a failed upgrade and a recovery to the release that was ' +
        'running',
      async () => {
        backend(
          deployedOperation({
            platform: {
              release: 'v0.14.0',
              previousRelease: 'v0.15.0',
              order: 'in-order',
              reason: null
            }
          })
        )

        const { $ } = await get()

        expect(text($, 'main')).not.toContain('Deploy v0.15.0')
        expect($('[data-testid="roll-back"]')).toHaveLength(0)
      }
    )

    test(
      'shows the orange Out of order ' + 'tag, and the reason (AC3)',
      async () => {
        backend(
          deployedOperation({ environment: 'qa', platform: OUT_OF_ORDER }),
          {
            [`GET ${PLATFORM_API}`]: platformRead({
              environments: [
                platformEnvironment({ name: 'qa', promotesFrom: 'infradev' })
              ]
            })
          }
        )

        const { $ } = await get()
        const rows = $('.govuk-summary-list__row')
          .map((_, el) => text($, el))
          .get()

        expect(rows).toContain(
          'Order Out of order Infradev has not run v0.15.0.'
        )
        expect(rows).toContain(
          'Reason A fix is needed for QA testing this week.'
        )
        expect($('.govuk-summary-list .govuk-tag--orange')).toHaveLength(1)
      }
    )

    test('shows the order Rollback and the reason (AC2)', async () => {
      backend(
        deployedOperation({
          platform: {
            release: 'v0.13.2',
            previousRelease: 'v0.14.0',
            order: 'rollback',
            reason: 'v0.14.0 broke the queue.'
          }
        })
      )

      fetchMock.mockClear()

      const { $ } = await get()
      const rows = $('.govuk-summary-list__row')
        .map((_, el) => text($, el))
        .get()

      expect(rows).toContain(
        'Order Rollback Earlier than Infradev’s release when this ' +
          'deployment was asked for.'
      )
      expect(backendCalls()).toEqual([`GET ${OPERATION_API}`])
      expect(rows).toContain('Reason v0.14.0 broke the queue.')
    })

    test(
      'shows a Settings order Rollback row and the reason for earlier ' +
        'settings',
      async () => {
        backend(
          deployedOperation({
            platform: {
              release: 'v0.14.0',
              previousRelease: 'v0.14.0',
              settings: 'v0.1.0',
              previousSettings: 'v0.3.0',
              order: 'in-order',
              settingsOrder: 'rollback',
              reason: 'The quota change broke the gateway.'
            }
          })
        )

        const { $ } = await get()
        const rows = $('.govuk-summary-list__row')
          .map((_, el) => text($, el))
          .get()

        expect(rows).toContain(
          'Settings order Rollback Earlier than Infradev’s settings ' +
            'when this deployment was asked for.'
        )
        expect(rows).toContain('Reason The quota change broke the gateway.')
      }
    )
  })

  describe(
    'when it is deployed but a later pin was applied instead, or which ' +
      'was applied cannot be read (Replaced before it is applied, AC18)',
    () => {
      const PLATFORM = {
        release: 'v0.15.0',
        previousRelease: 'v0.14.0',
        order: 'in-order',
        reason: null
      }
      const replacedOperation = () =>
        deployedOperation({
          platform: {
            ...PLATFORM,
            applied: {
              release: 'v0.16.0',
              settings: 'v0.3.0',
              settingsSha: 'a'.repeat(40)
            },
            replaced: true
          }
        })
      const uncheckedOperation = () =>
        deployedOperation({
          platform: { ...PLATFORM, applied: null, replaced: false }
        })
      const rowsOf = ($) =>
        $('.govuk-summary-list__row')
          .map((_, el) => text($, el))
          .get()

      test(
        'says the deployment was replaced and what runs now, with no ' +
          'panel and no success words',
        async () => {
          backend(replacedOperation())

          const { response, $ } = await get()

          expect(response.statusCode).toBe(statusCodes.ok)
          expect($('title').text()).toContain(
            'v0.15.0 was replaced before it was deployed - Admin'
          )
          expect(text($, 'h1')).toBe(
            'v0.15.0 was replaced before it was deployed'
          )
          expect(text($, '[data-testid="deploy-lead"]')).toBe(
            'A later change to Infradev’s pin was applied instead, so ' +
              'Infradev runs v0.16.0 now. Choose a release to deploy ' +
              'v0.15.0 again.'
          )
          expect($('[data-testid="deployed-panel"]')).toHaveLength(0)
          expect($('.govuk-panel')).toHaveLength(0)
          expect($('.govuk-notification-banner')).toHaveLength(0)
          expect(text($, 'main')).not.toMatch(/deployed to Infradev/)
        }
      )

      test(
        'keeps the summary list of a deployed page, and offers Choose a ' +
          'release and the way back',
        async () => {
          backend(replacedOperation())

          const { $ } = await get()

          expect(rowsOf($)).toEqual([
            'Release v0.15.0',
            'Previous release v0.14.0',
            'Asked for By Jo Bloggs at 11:24',
            expect.stringMatching(/^Finished (Today at 11:58|26 November)$/),
            'Run report View the run that applied a later pin ' +
              'instead of v0.15.0'
          ])
          expect(text($, '[data-testid="choose-a-release"]')).toBe(
            'Choose a release'
          )
          expect($('[data-testid="choose-a-release"]').attr('href')).toBe(
            '/admin/platform/infradev/deploy'
          )
          expect($('[data-testid="back-to-platform"]').attr('href')).toBe(
            '/admin/platform'
          )
          expect($('[data-testid="deploy-again"]')).toHaveLength(0)
        }
      )

      test(
        'is read from the operation alone, so it asks the backend for ' +
          'nothing else',
        async () => {
          backend(replacedOperation())
          fetchMock.mockClear()

          await get()

          expect(backendCalls()).toEqual([`GET ${OPERATION_API}`])
        }
      )

      test(
        'claims neither when it could not be checked: the summary list, ' +
          'no panel, and where to see what runs',
        async () => {
          backend(uncheckedOperation())

          const { response, $ } = await get()

          expect(response.statusCode).toBe(statusCodes.ok)
          expect(text($, 'h1')).toBe('Deployment of v0.15.0 to Infradev')
          expect(text($, '[data-testid="deploy-lead"]')).toBe(
            'We could not check which release Infradev applied. Its card ' +
              'on the Platform deployments tab shows the release it runs.'
          )
          expect($('.govuk-panel')).toHaveLength(0)
          expect($('.govuk-notification-banner')).toHaveLength(0)
          expect(rowsOf($)).toContain('Release v0.15.0')
          expect($('[data-testid="back-to-platform"]').attr('href')).toBe(
            '/admin/platform'
          )
        }
      )

      test(
        'names the run link for what it is when nothing could be ' +
          'checked, never as the run that deployed the release ' +
          '(PRRT_kwDOUdSeX86_vEz_)',
        async () => {
          backend(uncheckedOperation())

          const { $ } = await get()

          expect(rowsOf($)).toContain('Run report View the run in GitHub')
          expect(text($, '.govuk-summary-list')).not.toContain('that deployed')
        }
      )

      test(
        'is still the Deployed panel when the pin at the applied commit ' +
          'is what was asked for',
        async () => {
          backend(
            deployedOperation({
              platform: {
                ...PLATFORM,
                applied: {
                  release: 'v0.15.0',
                  settings: 'v0.3.0',
                  settingsSha: 'a'.repeat(40)
                },
                replaced: false
              }
            })
          )

          const { $ } = await get()

          expect(text($, '[data-testid="deployed-panel"]')).toBe(
            'v0.15.0 deployed to Infradev'
          )
          expect($('[data-testid="choose-a-release"]')).toHaveLength(0)
        }
      )

      test(
        'shows the release the backend ' + 'names as text, never as markup',
        async () => {
          backend(
            deployedOperation({
              platform: {
                ...PLATFORM,
                applied: { release: '<b>v9</b>', settings: null },
                replaced: true
              }
            })
          )

          const { $ } = await get()

          expect($('[data-testid="deploy-lead"] b')).toHaveLength(0)
          expect(text($, '[data-testid="deploy-lead"]')).toContain('<b>v9</b>')
        }
      )

      describe('the status on its own', () => {
        test(
          'shows no Deployed banner for a replaced deployment, and links ' +
            'to the result, so the script stops',
          async () => {
            backend(replacedOperation())

            const { response, $ } = await get(FRAGMENT_URL)

            expect(response.statusCode).toBe(statusCodes.ok)
            expect($('[data-testid="deployed-banner"]')).toHaveLength(0)
            expect($('.govuk-notification-banner')).toHaveLength(0)
            expect($('[data-in-progress]').attr('data-in-progress')).toBe(
              'false'
            )
            expect(text($, '[data-testid="check-progress"]')).toBe(
              'See the result'
            )
            expect($('[data-testid="check-progress"]').attr('href')).toBe(
              OPERATION_URL
            )
            expect($('a')).toHaveLength(1)
          }
        )

        test(
          'shows no Deployed banner when which pin was applied could not ' +
            'be read, and links to the result',
          async () => {
            backend(uncheckedOperation())

            const { $ } = await get(FRAGMENT_URL)

            expect($('.govuk-notification-banner')).toHaveLength(0)
            expect(text($, '[data-testid="check-progress"]')).toBe(
              'See the result'
            )
            expect($('a')).toHaveLength(1)
          }
        )

        test(
          'still shows the Deployed banner when the pin applied is the ' +
            'one asked for',
          async () => {
            backend(
              deployedOperation({
                platform: {
                  ...PLATFORM,
                  applied: {
                    release: 'v0.15.0',
                    settings: 'v0.3.0',
                    settingsSha: 'a'.repeat(40)
                  },
                  replaced: false
                }
              })
            )

            const { $ } = await get(FRAGMENT_URL)

            expect(
              text(
                $,
                '[data-testid="deployed-banner"] ' +
                  '.govuk-notification-banner__heading'
              )
            ).toBe('v0.15.0 deployed to Infradev')
          }
        )
      })
    }
  )

  describe(
    'when the settings change (06, 07, ' + '14, 15, 24 from P7b; AC16, AC18)',
    () => {
      const SETTINGS_ONLY = {
        release: 'v0.14.0',
        previousRelease: 'v0.14.0',
        order: 'in-order',
        reason: null,
        settings: NEWER_SETTINGS,
        settingsSha: 'b'.repeat(40),
        previousSettings: CURRENT_SETTINGS
      }
      const rowsOf = ($) =>
        $('.govuk-summary-list__row')
          .map((_, el) => text($, el))
          .get()

      test(
        'shows the Deployed panel for the settings, with Settings and ' +
          'Previous settings, and no advice to deploy the previous ' +
          'settings (20)',
        async () => {
          backend(deployedOperation({ platform: SETTINGS_ONLY }))

          const { $ } = await get()

          expect(text($, '[data-testid="deployed-panel"]')).toBe(
            'Settings v0.4.0 deployed to Infradev'
          )
          expect(rowsOf($)).toEqual([
            'Release v0.14.0',
            'Previous release v0.14.0',
            'Settings v0.4.0',
            'Previous settings v0.3.0',
            'Asked for By Jo Bloggs at 11:24',
            expect.stringMatching(/^Finished (Today at 11:58|26 November)$/),
            'Run report View the run that deployed settings v0.4.0'
          ])
          expect(text($, 'main')).not.toMatch(
            /roll it back|deploy (the )?previous|put (it|them) back/i
          )
          expect(text($, 'main')).not.toContain('b'.repeat(40))
          expect($('[data-testid="deploy-again"]').attr('href')).toBe(
            '/admin/platform/infradev/deploy'
          )
        }
      )

      test(
        'says settings were replaced, naming what runs now, and offers ' +
          'Choose a release and settings (24)',
        async () => {
          backend(
            deployedOperation({
              platform: {
                ...SETTINGS_ONLY,
                applied: {
                  release: 'v0.14.0',
                  settings: 'v0.5.0',
                  settingsSha: 'c'.repeat(40)
                },
                replaced: true
              }
            })
          )

          const { $ } = await get()

          expect(text($, 'h1')).toBe(
            'Settings v0.4.0 was replaced before it was deployed'
          )
          expect(text($, '[data-testid="deploy-lead"]')).toBe(
            'A later change to Infradev’s pin was applied instead, so ' +
              'Infradev runs v0.14.0 with settings v0.5.0 now. Choose a ' +
              'release and settings to deploy settings v0.4.0 again.'
          )
          expect(text($, '[data-testid="choose-a-release"]')).toBe(
            'Choose a release and settings'
          )
          expect($('.govuk-panel')).toHaveLength(0)
        }
      )

      test(
        'shows the status heading and the success banner in the words of ' +
          'the settings (19)',
        async () => {
          backend(deployedOperation({ platform: SETTINGS_ONLY }))

          const { $ } = await get(FRAGMENT_URL)

          expect(
            text(
              $,
              '[data-testid="deployed-banner"] ' +
                '.govuk-notification-banner__heading'
            )
          ).toBe('Settings v0.4.0 deployed to Infradev')
        }
      )

      test('says what is deploying while it deploys (19)', async () => {
        backend(platformOperation({ platform: SETTINGS_ONLY }))

        const { $ } = await get()

        expect(text($, 'h1')).toBe('Deploying settings v0.4.0 to Infradev')
        expect(text($, '[data-testid="view-run"]')).toBe(
          'View the run that is deploying settings v0.4.0'
        )
      })
    }
  )

  describe('when it fails', () => {
    test(
      'a refused check says nothing changed, shows why and offers ' +
        'Choose another release, with no Try again (08, AC7a)',
      async () => {
        backend(failedPlatformOperation('checks-failed'))

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, 'h1')).toBe('v0.15.0 was not deployed to Infradev')
        expect(text($, '[data-testid="deploy-lead"]')).toBe(
          'Nothing changed in Infradev. It still runs v0.14.0.'
        )
        expect(text($, '[data-testid="failure"]')).toContain(
          'The plan would remove resources this release may not remove.'
        )
        expect(text($, '[data-testid="failure"]')).toContain(
          'Quote AIP-9C2D1 to the AI Platform team.'
        )
        expect($('[data-testid="failure"] a').attr('href')).toBe(
          'https://github.com/DEFRA/ai-platform-deployments/actions/runs/8'
        )
        expect(stepLabels($)).toEqual([
          'Done: Request received',
          'Failed: Checks passed',
          'Not started: Deploying',
          'Not started: Deployed',
          'Not started: Ready to use'
        ])
        expect($('[data-testid="try-again"]')).toHaveLength(0)
        expect($('form[action$="/retry"]')).toHaveLength(0)
        expect($('[data-testid="choose-another-release"]').attr('href')).toBe(
          '/admin/platform/infradev/deploy'
        )
        expect(text($, '[data-testid="choose-another-release"]')).toBe(
          'Choose another release'
        )
        expect($('[data-in-progress]').attr('data-in-progress')).toBe('false')
      }
    )

    test(
      'a pin that moved says so, in the words of the review, offers ' +
        'Choose another release and no Try again (AC6)',
      async () => {
        const stale = failedPlatformOperation('stale-revision')

        stale.operation.state = 'checks-failed'
        backend(stale)

        const { $ } = await get()

        expect(text($, '[data-testid="deploy-lead"]')).toBe(
          'Infradev’s release changed after you chose v0.15.0, so this ' +
            'deployment was not made. Nothing changed in Infradev.'
        )
        expect($('[data-testid="try-again"]')).toHaveLength(0)
        expect($('[data-testid="choose-another-release"]')).toHaveLength(1)
      }
    )

    test(
      'says a release or settings moved, and offers Choose a release ' +
        'and settings, for a deployment that changes settings (BR3-F2-2)',
      async () => {
        const stale = failedPlatformOperation('stale-revision', {
          platform: {
            release: 'v0.14.0',
            previousRelease: 'v0.14.0',
            order: 'in-order',
            reason: null,
            settings: 'v0.4.0',
            settingsSha: 'b'.repeat(40),
            previousSettings: 'v0.3.0'
          }
        })

        stale.operation.state = 'checks-failed'
        backend(stale)

        const { $ } = await get()

        expect(text($, '[data-testid="deploy-lead"]')).toBe(
          'Infradev’s release or settings changed after you chose ' +
            'settings v0.4.0, so this deployment was not made. Nothing ' +
            'changed in Infradev.'
        )
        expect(text($, '[data-testid="choose-another-release"]')).toBe(
          'Choose a release and settings'
        )
        expect($('[data-testid="try-again"]')).toHaveLength(0)
      }
    )

    test(
      'keeps the link beside Try again in the same words for a ' +
        'settings deployment that can be tried again',
      async () => {
        backend(
          failedPlatformOperation('deploy-failed', {
            platform: {
              release: 'v0.15.0',
              previousRelease: 'v0.14.0',
              order: 'in-order',
              reason: null,
              settings: 'v0.4.0',
              settingsSha: 'b'.repeat(40),
              previousSettings: 'v0.3.0'
            }
          })
        )

        const { $ } = await get()

        expect($('[data-testid="try-again"]')).toHaveLength(1)
        expect(text($, '[data-testid="choose-another-release"]')).toBe(
          'Choose a release and settings'
        )
      }
    )

    // What the environment runs is `runs` of `GET /v1/admin/platform`, never
    // the pin's release the operation carries as `previousRelease`: after a
    // failed apply the pin names the failed release while the environment
    // still runs the one before it (P2-F1, design F Releases offered, AC7).
    describe(
      'what the environment runs now, which is not always the pin it ' +
        'replaced (P2-F1)',
      () => {
        // The pin names v0.15.0, whose apply failed; Infradev still runs
        // v0.14.0; v0.16.0 was then asked for.
        const AFTER_FAILED_APPLY = {
          release: 'v0.16.0',
          previousRelease: 'v0.15.0',
          order: 'in-order',
          reason: null
        }
        const pinnedAheadOfRuns = platformRead({
          environments: [
            platformEnvironment({
              runs: {
                release: 'v0.14.0',
                deployedAt: '2026-11-19T10:00:00.000Z'
              },
              pinned: { release: 'v0.15.0' }
            })
          ]
        })

        function failed (code, overrides = {}) {
          return failedPlatformOperation(code, {
            platform: AFTER_FAILED_APPLY,
            ...overrides
          })
        }

        test(
          'a refused check says the environment still runs what it runs, ' +
            'not the pin',
          async () => {
            backend(failed('checks-failed'), {
              [`GET ${PLATFORM_API}`]: pinnedAheadOfRuns
            })

            const { $ } = await get()

            expect(text($, '[data-testid="deploy-lead"]')).toBe(
              'Nothing changed in Infradev. It still runs v0.14.0.'
            )
          }
        )

        test(
          'a failed apply offers the release the environment runs to put ' +
            'it back, not the failed pin',
          async () => {
            backend(failed('deploy-failed'), {
              [`GET ${PLATFORM_API}`]: pinnedAheadOfRuns
            })

            const { $ } = await get()

            expect(text($, '[data-testid="deploy-action"]')).toBe(
              'Try again, or choose another release, such as v0.14.0, to ' +
                'put it back.'
            )
          }
        )

        test(
          'a failed apply that cannot be tried again offers the same ' +
            'release to put it back',
          async () => {
            backend(failed('deploy-failed', { retryable: false }), {
              [`GET ${PLATFORM_API}`]: pinnedAheadOfRuns
            })

            const { $ } = await get()

            expect(text($, '[data-testid="deploy-action"]')).toBe(
              'Choose another release, such as v0.14.0, to put it back.'
            )
          }
        )

        test(
          'takes it from the environment the operation is for, not ' +
            'another',
          async () => {
            backend(failed('checks-failed', { environment: 'qa' }), {
              [`GET ${PLATFORM_API}`]: platformRead({
                environments: [
                  platformEnvironment(),
                  platformEnvironment({
                    name: 'qa',
                    runs: { release: 'v0.13.2', deployedAt: null }
                  })
                ]
              })
            })

            const { $ } = await get()

            expect(text($, '[data-testid="deploy-lead"]')).toBe(
              'Nothing changed in QA. It still runs v0.13.2.'
            )
          }
        )

        test.each([
          ['cannot be read', BAD_GATEWAY],
          [
            'does not know what the environment runs',
            platformRead({
              environments: [platformEnvironment({ runs: null })]
            })
          ],
          ['does not list the environment', platformRead({ environments: [] })]
        ])(
          'leaves out what it still runs, and the release to put it ' +
            'back, when the platform %s',
          async (_name, platform) => {
            backend(failed('checks-failed'), {
              [`GET ${PLATFORM_API}`]: platform
            })

            const checks = await get()

            expect(checks.response.statusCode).toBe(statusCodes.ok)
            expect(text(checks.$, '[data-testid="deploy-lead"]')).toBe(
              'Nothing changed in Infradev.'
            )

            backend(failed('deploy-failed'), {
              [`GET ${PLATFORM_API}`]: platform
            })

            const apply = await get()

            expect(apply.response.statusCode).toBe(statusCodes.ok)
            expect(text(apply.$, '[data-testid="deploy-action"]')).toBe(
              'Try again, or choose another release.'
            )
          }
        )

        test.each([
          ['stale-revision', 'checks-failed'],
          ['timed-out', 'timed-out']
        ])(
          'does not read the platform for a %s, which names no release it runs',
          async (code, state) => {
            const operation = failed(code)

            operation.operation.state = state
            backend(operation)
            fetchMock.mockClear()

            await get()

            expect(backendCalls()).toEqual([`GET ${OPERATION_API}`])
          }
        )

        test(
          'reads the platform once for the page, for a refused check and ' +
            'for a failed apply',
          async () => {
            backend(failed('checks-failed'), {
              [`GET ${PLATFORM_API}`]: pinnedAheadOfRuns
            })
            fetchMock.mockClear()

            await get()

            expect(backendCalls()).toEqual([
              `GET ${OPERATION_API}`,
              `GET ${PLATFORM_API}`
            ])
          }
        )
      }
    )

    test(
      'a failed apply promises nothing, in the words the user chose, ' +
        'and offers Try again and Choose another release, such as the ' +
        'release it ran (08b, AC7b, Q3 A)',
      async () => {
        backend(failedPlatformOperation('deploy-failed'))

        const { $ } = await get()

        expect(text($, 'h1')).toBe('v0.15.0 was not deployed to Infradev')
        expect(text($, '[data-testid="deploy-lead"]')).toBe(
          'Infradev may now be partly on v0.15.0. The apply may have ' +
            'changed some resources before it stopped. View the run to ' +
            'see what changed.'
        )
        expect(text($, '[data-testid="deploy-action"]')).toBe(
          'Try again, or choose another release, such as v0.14.0, to ' +
            'put it back.'
        )
        expect(text($, '[data-testid="failure"]')).toContain('View the run')
        expect(text($, '[data-testid="failure"]')).toContain('AIP-9C2D1')
        expect($('[data-testid="choose-another-release"]').attr('href')).toBe(
          '/admin/platform/infradev/deploy'
        )
      }
    )

    test(
      'Try again posts to the retry address, with the CSRF token, as a ' +
        'secondary button',
      async () => {
        backend(failedPlatformOperation('deploy-failed'))

        const { $ } = await get()
        const form = $(`form[action="${RETRY_URL}"]`)

        expect(form.attr('method')).toBe('post')
        expect(form.find('input[name="crumb"]').attr('value')).toBeTruthy()
        expect(form.find('button').text().trim()).toBe('Try again')
        expect(form.find('button').hasClass('govuk-button--secondary')).toBe(
          true
        )
      }
    )

    test(
      'a timed-out deployment shows its reference and offers Try again ' +
        'to resume it (AC7c)',
      async () => {
        backend(failedPlatformOperation('timed-out'))

        const { $ } = await get()

        expect(text($, 'h1')).toBe(
          'v0.15.0 did not finish deploying to Infradev'
        )
        expect(text($, '[data-testid="deploy-lead"]')).toBe(
          'We stopped waiting for this deployment to finish, so we ' +
            'cannot say whether Infradev is on v0.15.0. View the run to ' +
            'see what changed.'
        )
        expect(text($, '[data-testid="failure"]')).toContain(
          'Quote AIP-9C2D1 to the AI Platform team.'
        )
        expect($(`form[action="${RETRY_URL}"] button`).text().trim()).toBe(
          'Try again'
        )
        expect($('[data-testid="choose-another-release"]')).toHaveLength(1)
      }
    )

    test(
      'offers no Try again where the backend says the deployment ' +
        'cannot be retried',
      async () => {
        backend(failedPlatformOperation('deploy-failed', { retryable: false }))

        const { $ } = await get()

        expect($('form[action$="/retry"]')).toHaveLength(0)
        expect(text($, '[data-testid="deploy-action"]')).toBe(
          'Choose another release, such as v0.14.0, to put it back.'
        )
      }
    )

    test('shows a notification left by the retry, once', async () => {
      backend(failedPlatformOperation('deploy-failed'), {
        [`POST ${RETRY_API}`]: reply(202, ACCEPTED)
      })

      const retried = await server.inject({
        method: 'POST',
        url: RETRY_URL,
        headers: { cookie: cookieHeader(cookies) },
        payload: { crumb: cookies.crumb }
      })
      const jar = mergeCookies(cookies, retried)
      const first = await get(OPERATION_URL, jar)
      const second = await get(OPERATION_URL, mergeCookies(jar, first.response))

      expect(text(first.$, '[data-testid="team-notification"]')).toContain(
        'Try again requested. The steps show where it is.'
      )
      expect(second.$('[data-testid="team-notification"]')).toHaveLength(0)
    })
  })

  describe('what the backend refuses or cannot do', () => {
    test(
      'says the deployment does not exist, with a way back, for an ' +
        'unknown id',
      async () => {
        backend(NOT_FOUND)

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(text($, 'h1')).toBe('Deployment not found')
        expect($('a[href="/admin/platform"]').text()).toContain(
          'Back to the platform'
        )
      }
    )

    test(
      'says the same for an operation that is not a platform ' +
        'deployment, so a team’s change is not shown here',
      async () => {
        const team = platformOperation({ type: 'team.write', platform: null })

        backend(team)

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(text($, 'h1')).toBe('Deployment not found')
      }
    )

    test(
      'shows the 403 page to a person ' + 'who is not a Platform Admin (AC9)',
      async () => {
        backend(FORBIDDEN)

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.forbidden)
        expect(text($, 'h1')).toBe('Only a Platform Admin can use this page')
      }
    )

    test(
      'is a fault, not a page, when the backend answers with something ' +
        'it cannot read',
      async () => {
        backend({})

        const { response } = await get()

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )

    test(
      'is a fault, not a page without the environment before it, when ' +
        'the platform answers with something it cannot read',
      async () => {
        backend(
          platformOperation({ environment: 'qa', platform: OUT_OF_ORDER }),
          {
            [`GET ${PLATFORM_API}`]: {}
          }
        )

        const { response } = await get()

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )

    test(
      'says it could not load the page, with a way to try again, when ' +
        'the backend is down',
      async () => {
        backend(BAD_GATEWAY)

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.badGateway)
        expect(text($, 'h1')).toBe('We could not load this page')
        expect($(`a[href="${OPERATION_URL}"]`).text()).toContain('Try again')
      }
    )

    test(
      'throws a 404 with a code it does not know, rather than showing ' +
        'the wrong page',
      async () => {
        backend(reply(404, { statusCode: 404, code: 'something-else' }))

        const { response } = await get()

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )
  })

  describe('the status on its own', () => {
    test(
      'is the status at ?fragment=status, never cached, with an ETag ' +
        'and no heading',
      async () => {
        backend()

        const { response, $ } = await get(FRAGMENT_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(response.headers['cache-control']).toBe('no-store')
        expect(response.headers.etag).toBeDefined()
        expect($('[data-in-progress]').attr('data-in-progress')).toBe('true')
        expect(stepLabels($)).toHaveLength(5)
        expect($('h1')).toHaveLength(0)
      }
    )

    // The status is asked for every 5 seconds while it deploys, so it asks the
    // backend for the operation and nothing else (P2-I2).
    test.each([
      [
        'out of order',
        platformOperation({ environment: 'qa', platform: OUT_OF_ORDER })
      ],
      ['a refused check', failedPlatformOperation('checks-failed')],
      ['a failed apply', failedPlatformOperation('deploy-failed')],
      ['in order', platformOperation()]
    ])(
      'reads only the operation, not the platform, for a deployment that is %s',
      async (_name, operation) => {
        backend(operation)
        fetchMock.mockClear()

        const { response } = await get(FRAGMENT_URL)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(backendCalls()).toEqual([`GET ${OPERATION_API}`])
      }
    )

    test(
      'does not carry who asked or the order, which do not change ' +
        'while it deploys: the page shows them above the region',
      async () => {
        backend(
          platformOperation({ environment: 'qa', platform: OUT_OF_ORDER }),
          {
            [`GET ${PLATFORM_API}`]: platformRead({
              environments: [
                platformEnvironment(),
                platformEnvironment({ name: 'qa', promotesFrom: 'infradev' })
              ]
            })
          }
        )

        const status = await get(FRAGMENT_URL)
        const page = await get()

        expect(status.$('[data-testid="order-tag"]')).toHaveLength(0)
        expect(status.$('[data-testid="deploy-asked-by"]')).toHaveLength(0)
        expect(
          page.$('[aria-live] [data-testid="order-tag"]').length +
            page.$('[aria-live] [data-testid="deploy-asked-by"]').length
        ).toBe(0)
        expect(text(page.$, '[data-testid="order-tag"]')).toBe(
          'Out of order Infradev has not run v0.15.0.'
        )
        expect(text(page.$, '[data-testid="deploy-asked-by"]')).toBe(
          'Asked for by Jo Bloggs at 11:24'
        )
      }
    )

    test(
      'says nothing is in progress once it has finished, with a link ' +
        'to the result, so the script stops',
      async () => {
        backend(deployedOperation())

        const { $ } = await get(FRAGMENT_URL)

        expect($('[data-in-progress]').attr('data-in-progress')).toBe('false')
        expect(text($, '[data-testid="check-progress"]')).toBe('See the result')
        expect($('[data-testid="check-progress"]').attr('href')).toBe(
          OPERATION_URL
        )
      }
    )

    describe('the Deployed banner (3a)', () => {
      const banner = ($) => $('[data-testid="deployed-banner"]')

      test(
        'is a success notification banner saying "{release} deployed ' +
          'to {Environment}", with "See the result", once it has finished',
        async () => {
          backend(deployedOperation())

          const { $ } = await get(FRAGMENT_URL)
          const found = banner($)

          expect(found).toHaveLength(1)
          expect(found.hasClass('govuk-notification-banner--success')).toBe(
            true
          )
          expect(text(found, '.govuk-notification-banner__title')).toBe(
            'Success'
          )
          expect(text(found, '.govuk-notification-banner__heading')).toBe(
            'v0.15.0 deployed to Infradev'
          )
          expect(found.find('a')).toHaveLength(1)
          expect(found.find('a').attr('href')).toBe(OPERATION_URL)
          expect(text(found, 'a')).toBe('See the result')
        }
      )

      test(
        'is the only link to the result, so the status does not offer ' +
          'it twice',
        async () => {
          backend(deployedOperation())

          const { $ } = await get(FRAGMENT_URL)

          expect($('[data-testid="check-progress"]')).toHaveLength(1)
          expect(banner($).find('[data-testid="check-progress"]')).toHaveLength(
            1
          )
          expect($('[data-in-progress]').attr('data-in-progress')).toBe('false')
        }
      )

      test(
        'is announced by the region the script swaps it into, not by a ' +
          'second alert, and takes no focus',
        async () => {
          backend(deployedOperation())

          const { $ } = await get(FRAGMENT_URL)
          const found = banner($)

          expect(found.attr('role')).toBe('region')
          expect(found.attr('data-disable-auto-focus')).toBe('true')
          expect(found.attr('aria-labelledby')).toBe(
            found.find('.govuk-notification-banner__title').attr('id')
          )
          expect(
            found.find('.govuk-notification-banner__title').attr('id')
          ).not.toBe('govuk-notification-banner-title')
        }
      )

      test('uses the environment’s name, as the page does', async () => {
        backend(
          deployedOperation({
            environment: 'qa',
            platform: { ...OUT_OF_ORDER, order: 'in-order', reason: null }
          })
        )

        const { $ } = await get(FRAGMENT_URL)

        expect(text(banner($), '.govuk-notification-banner__heading')).toBe(
          'v0.15.0 deployed to QA'
        )
      })

      test('is not shown while it is deploying', async () => {
        backend()

        const { $ } = await get(FRAGMENT_URL)

        expect(banner($)).toHaveLength(0)
        expect($('.govuk-notification-banner')).toHaveLength(0)
        expect(text($, '[data-testid="check-progress"]')).toBe('Check progress')
      })

      test.each([
        ['a refused check', failedPlatformOperation('checks-failed')],
        ['a stale pin', failedPlatformOperation('stale-revision')],
        ['a failed apply', failedPlatformOperation('deploy-failed')],
        ['a timeout', failedPlatformOperation('timed-out')]
      ])('is never shown for %s', async (_name, operation) => {
        backend(operation)

        const { $ } = await get(FRAGMENT_URL)

        expect(banner($)).toHaveLength(0)
        expect($('.govuk-notification-banner')).toHaveLength(0)
        expect(text($, '[data-testid="check-progress"]')).toBe('See the result')
      })

      test(
        'is never shown when the last ' + 'step is done but a step failed',
        async () => {
          backend(
            deployedOperation({
              steps: failedPlatformOperation('deploy-failed').operation.steps
            })
          )

          const { $ } = await get(FRAGMENT_URL)

          expect(banner($)).toHaveLength(0)
        }
      )

      test(
        'is not on the page itself, which is the result and has the ' +
          'Deployed panel',
        async () => {
          backend(deployedOperation())

          const { $ } = await get()

          expect(banner($)).toHaveLength(0)
          expect($('[data-testid="deployed-panel"]')).toHaveLength(1)
          expect($('[data-testid="check-progress"]')).toHaveLength(0)
        }
      )

      test(
        'never navigates by itself (WCAG 3.2.5): the answer is 200 ' +
          'with no redirect, refresh or script, and the only way on is ' +
          'the link',
        async () => {
          backend(deployedOperation())

          const { response, $ } = await get(FRAGMENT_URL)

          expect(response.statusCode).toBe(statusCodes.ok)
          expect(response.headers.location).toBeUndefined()
          expect(response.headers.refresh).toBeUndefined()
          expect($('meta[http-equiv]')).toHaveLength(0)
          expect($('script')).toHaveLength(0)
          expect($('[onload], [onclick]')).toHaveLength(0)
          expect($('a')).toHaveLength(1)
        }
      )
    })

    test(
      'shows why it failed, with a link to the result, where Try again ' + 'is',
      async () => {
        backend(failedPlatformOperation('deploy-failed'))

        const { $ } = await get(FRAGMENT_URL)

        expect($('[data-in-progress]').attr('data-in-progress')).toBe('false')
        expect(text($, '[data-testid="failure"]')).toContain('AIP-9C2D1')
        expect(text($, '[data-testid="check-progress"]')).toBe('See the result')
      }
    )

    test('answers 404 for an unknown id, so the script stops', async () => {
      backend(NOT_FOUND)

      const { response } = await get(FRAGMENT_URL)

      expect(response.statusCode).toBe(statusCodes.notFound)
    })

    test(
      'answers 503 when the backend fails, so the page keeps what it ' + 'has',
      async () => {
        backend(BAD_GATEWAY)

        const { response } = await get(FRAGMENT_URL)

        expect(response.statusCode).toBe(statusCodes.serviceUnavailable)
      }
    )

    test(
      'answers 404 for an operation that is not a platform deployment, ' +
        'so the script stops',
      async () => {
        backend(platformOperation({ type: 'team.write', platform: null }))

        const { response } = await get(FRAGMENT_URL)

        expect(response.statusCode).toBe(statusCodes.notFound)
      }
    )

    test(
      'is a fault, not a status, when the backend answers with ' +
        'something it cannot read',
      async () => {
        backend({})

        const { response } = await get(FRAGMENT_URL)

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )

    test('answers 403 to a person who is not a Platform Admin', async () => {
      backend(FORBIDDEN)

      const { response } = await get(FRAGMENT_URL)

      expect(response.statusCode).toBe(statusCodes.forbidden)
    })
  })

  describe('Try again', () => {
    test(
      'asks the backend to retry that operation and goes back to the ' +
        'page, which shows where it is (AC7b)',
      async () => {
        backend(failedPlatformOperation('deploy-failed'), {
          [`POST ${RETRY_API}`]: reply(202, ACCEPTED)
        })
        fetchMock.mockClear()

        const { response } = await post()

        expect(response.statusCode).toBe(statusCodes.seeOther)
        expect(response.headers.location).toBe(OPERATION_URL)
        expect(backendCalls()).toEqual([
          `GET ${OPERATION_API}`,
          `POST ${RETRY_API}`
        ])
      }
    )

    test(
      'does not retry a team operation: it is not a platform ' +
        'deployment, so it says the deployment does not exist and sends ' +
        'no retry (PRRT_kwDOUdSeX86-NTcC)',
      async () => {
        backend(
          platformOperation({
            type: 'team.write',
            platform: null,
            state: 'deploy-failed',
            retryable: true
          }),
          { [`POST ${RETRY_API}`]: reply(202, ACCEPTED) }
        )
        fetchMock.mockClear()

        const { response, $ } = await post()

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(text($, 'h1')).toBe('Deployment not found')
        expect(backendCalls()).toEqual([`GET ${OPERATION_API}`])
      }
    )

    test(
      'says a deployment that cannot be tried again in its state ' +
        'cannot, with the error summary, and shows the page as it is now ' +
        '(AC7a)',
      async () => {
        backend(failedPlatformOperation('checks-failed'), {
          [`POST ${RETRY_API}`]: reply(409, {
            statusCode: 409,
            code: 'operation-not-retryable',
            message: 'Conflict'
          })
        })

        const { response, $ } = await post()

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect($('title').text()).toContain('Error: ')
        expect(text($, '.govuk-error-summary')).toContain(
          'This deployment cannot be tried again in its current state'
        )
        expect(text($, 'h1')).toBe('v0.15.0 was not deployed to Infradev')
      }
    )

    test(
      'refreshes the steps from the deployment’s own status address, ' +
        'not the retry address, when a refused retry finds it already ' +
        'going (PRRT_kwDOUdSeX86-mQ4L)',
      async () => {
        backend(platformOperation(), {
          [`POST ${RETRY_API}`]: reply(409, {
            statusCode: 409,
            code: 'operation-not-retryable',
            message: 'Conflict'
          })
        })

        const { response, $ } = await post()

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect($('[data-progress-refresh]').attr('data-progress-refresh')).toBe(
          FRAGMENT_URL
        )
      }
    )

    test(
      'says another deployment holds ' + 'the environment when one does',
      async () => {
        backend(failedPlatformOperation('deploy-failed'), {
          [`POST ${RETRY_API}`]: reply(409, {
            statusCode: 409,
            code: 'platform-deploy-in-progress',
            message: 'Conflict'
          })
        })

        const { response, $ } = await post()

        expect(response.statusCode).toBe(statusCodes.conflict)
        expect(text($, '.govuk-error-summary')).toContain(
          'Another deployment to Infradev is in progress. Try again ' +
            'when it finishes.'
        )
        expect($('.govuk-error-summary a').attr('href')).toBe('#try-again')
        expect($('#try-again')).toHaveLength(1)
      }
    )

    test(
      'says it could not ask, and changed nothing it knows of, when ' +
        'the backend fails',
      async () => {
        backend(failedPlatformOperation('deploy-failed'), {
          [`POST ${RETRY_API}`]: BAD_GATEWAY
        })

        const { response, $ } = await post()

        expect(response.statusCode).toBe(statusCodes.badGateway)
        expect(text($, '.govuk-error-summary')).toContain(
          'We could not ask for another try just now. Check where the ' +
            'deployment is now, then try again.'
        )
        expect($(`form[action="${RETRY_URL}"]`)).toHaveLength(1)
      }
    )

    test(
      'says the deployment does not ' + 'exist when the backend has none',
      async () => {
        backend(NOT_FOUND, { [`POST ${RETRY_API}`]: NOT_FOUND })

        const { response, $ } = await post()

        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(text($, 'h1')).toBe('Deployment not found')
      }
    )

    test(
      'says the deployment cannot be read, not that it failed to ' +
        'retry, when the backend is down before the retry is asked for',
      async () => {
        backend(BAD_GATEWAY, { [`POST ${RETRY_API}`]: reply(202, ACCEPTED) })
        fetchMock.mockClear()

        const { response, $ } = await post()

        expect(response.statusCode).toBe(statusCodes.badGateway)
        expect(text($, 'h1')).not.toBe('')
        expect(backendCalls()).not.toContain(`POST ${RETRY_API}`)
      }
    )

    test(
      'shows what the backend then refuses, not the page as it was, ' +
        'when it refuses the page after a refused retry',
      async () => {
        let reads = 0
        backend(
          () => {
            reads += 1

            return reads === 1
              ? failedPlatformOperation('deploy-failed')
              : FORBIDDEN
          },
          {
            [`POST ${RETRY_API}`]: reply(409, {
              statusCode: 409,
              code: 'operation-not-retryable',
              message: 'Conflict'
            })
          }
        )

        const { response, $ } = await post()

        expect(response.statusCode).toBe(statusCodes.forbidden)
        expect(text($, 'h1')).toBe('Only a Platform Admin can use this page')
      }
    )

    test(
      'is a fault, not a page, when asking to try again is answered ' +
        'with something it cannot read as a refusal',
      async () => {
        backend(failedPlatformOperation('deploy-failed'), {
          [`POST ${RETRY_API}`]: reply(404, { statusCode: 404, code: 'other' })
        })

        const { response } = await post()

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )

    test(
      'shows the 403 page to a person ' + 'who is not a Platform Admin (AC9)',
      async () => {
        backend(FORBIDDEN, { [`POST ${RETRY_API}`]: FORBIDDEN })

        const { response, $ } = await post()

        expect(response.statusCode).toBe(statusCodes.forbidden)
        expect(text($, 'h1')).toBe('Only a Platform Admin can use this page')
      }
    )

    test('refuses a post with no CSRF token', async () => {
      backend(failedPlatformOperation('deploy-failed'))
      fetchMock.mockClear()

      const response = await server.inject({
        method: 'POST',
        url: RETRY_URL,
        headers: { cookie: cookieHeader(cookies) },
        payload: {}
      })

      expect(response.statusCode).toBe(statusCodes.forbidden)
      expect(backendCalls()).toEqual([])
    })

    test('takes only a POST', async () => {
      backend()

      const { response } = await get(RETRY_URL)

      expect(response.statusCode).toBe(statusCodes.notFound)
    })
  })
})
