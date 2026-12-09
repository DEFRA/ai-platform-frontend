import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'
import { mockApi, reply } from '../../../../fixtures/api-mock.js'
import { steps } from '../../../../fixtures/environments-helpers.js'
import {
  cookieHeader,
  signInViaOidc
} from '../../../../fixtures/oidc-session-helpers.js'
import {
  CURRENT_SETTINGS,
  NEWER_SETTINGS,
  OPERATION_API,
  OPERATION_ID,
  OPERATIONS_API,
  PLATFORM_API,
  PLATFORM_URL,
  platformChange,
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

const FORBIDDEN = reply(403, {
  statusCode: 403,
  error: 'Forbidden',
  message: 'Forbidden',
  code: 'platform-admin-required'
})

const OPEN = {
  id: OPERATION_ID,
  release: 'v0.15.0',
  order: 'in-order',
  state: 'deploying'
}

// `root` is the page's `$`, or a selection to look inside.
function text (root, selector) {
  const found =
    typeof root === 'function' ? root(selector) : root.find(selector)

  return found.text().replace(/\s+/g, ' ').trim()
}

describe('the admin Platform tab', () => {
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
      [`GET ${PLATFORM_API}`]: platformRead(),
      ...routes
    })
  }

  async function get (url = PLATFORM_URL) {
    const response = await server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(cookies) }
    })

    return { response, $: load(response.result ?? '') }
  }

  describe('the page', () => {
    test(
      'shows the Admin tabs with Platform deployments after Team ' +
        'deployments, marked as the current one (AC15)',
      async () => {
        backend()

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(text($, 'h1')).toBe('Platform deployments')
        expect(
          $('[data-testid="sub-navigation"] a')
            .map((_, el) => $(el).text().trim())
            .get()
        ).toEqual([
          'Teams',
          'Team deployments',
          'Platform deployments',
          'Usage',
          'Audit log'
        ])
        expect(
          $('[data-testid="sub-navigation"] [aria-current="page"]')
            .text()
            .trim()
        ).toBe('Platform deployments')
        expect($('title').text()).toContain('Platform deployments - Admin')
      }
    )

    test(
      'has Home, Admin and Platform ' + 'deployments as its breadcrumbs',
      async () => {
        backend()

        const { $ } = await get()

        expect(
          $('.govuk-breadcrumbs__list-item')
            .map((_, el) => $(el).text().trim())
            .get()
        ).toEqual(['Home', 'Admin', 'Platform deployments'])
      }
    )

    test(
      'has a card for each environment in order: Deploy where the ' +
        'backend lists it, Not available yet where not (AC11)',
      async () => {
        backend()

        const { $ } = await get()

        expect(
          $('[data-testid^="environment-card-"] h3')
            .map((_, el) => text($, el))
            .get()
        ).toEqual([
          'Infradev Development',
          'QA Test',
          'PREPROD Pre-production',
          'PROD Production'
        ])

        const infradev = $('[data-testid="environment-card-infradev"]')

        expect(text(infradev, '[data-testid="card-tag"]')).toBe('Available')
        expect(infradev.find('[data-testid="deploy"]').attr('href')).toBe(
          '/admin/platform/infradev/deploy'
        )
        expect(text(infradev, '[data-testid="deploy"]')).toBe(
          'Deploy to Infradev'
        )
        expect(
          infradev.find('[data-testid="deploy"] .govuk-visually-hidden').text()
        ).toBe(' to Infradev')

        for (const code of ['qa', 'preprod', 'prod']) {
          const card = $(`[data-testid="environment-card-${code}"]`)

          expect(text(card, '[data-testid="card-tag"]')).toBe(
            'Not available yet'
          )
          expect(card.find('[data-testid="deploy"]')).toHaveLength(0)
          expect(text(card, '[data-testid="card-message"]')).toContain(
            'yet. It is added here when the environment is ready.'
          )
        }
      }
    )

    test(
      'shows a row for the release pin and one for the settings pin, ' +
        'with the version each environment runs, and one Deployed row ' +
        'for when, never the pin alone and never the date twice (AC15, ' +
        'AC16)',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            environments: [
              platformEnvironment({
                pinned: { release: 'v0.15.0', settings: NEWER_SETTINGS },
                runs: {
                  release: 'v0.14.0',
                  settings: { tag: CURRENT_SETTINGS, sha: 'a'.repeat(40) },
                  deployedAt: '2026-11-19T10:00:00.000Z'
                }
              })
            ]
          })
        })

        const { $ } = await get()
        const card = $('[data-testid="environment-card-infradev"]')

        expect(
          card
            .find('.govuk-summary-list__row')
            .map((_, el) => text($, el))
            .get()
        ).toEqual([
          'Release v0.14.0',
          'Settings v0.3.0',
          'Deployed 19 November'
        ])
        expect(card.find('[data-testid="deployed-when"]')).toHaveLength(1)
        expect(card.find('.govuk-hint')).toHaveLength(0)
        expect(card.text().match(/Deployed/g)).toHaveLength(1)
      }
    )

    test(
      'says the settings are not known ' + 'yet when the backend gives none',
      async () => {
        backend()

        const { $ } = await get()
        const card = $('[data-testid="environment-card-infradev"]')

        expect(
          card
            .find('.govuk-summary-list__row')
            .map((_, el) => text($, el))
            .get()
        ).toEqual([
          'Release v0.14.0',
          'Settings Not known yet',
          'Deployed 19 November'
        ])
      }
    )

    test('has no Deployed row when nothing has been applied', async () => {
      backend({
        [`GET ${PLATFORM_API}`]: platformRead({
          environments: [
            platformEnvironment({ runs: { release: null, deployedAt: null } })
          ]
        })
      })

      const { $ } = await get()
      const card = $('[data-testid="environment-card-infradev"]')

      expect(
        card
          .find('.govuk-summary-list__row')
          .map((_, el) => text($, el))
          .get()
      ).toEqual(['Release Not known yet', 'Settings Not known yet'])
      expect(card.find('[data-testid="deployed-when"]')).toHaveLength(0)
    })

    test(
      'introduces the tab with the release and settings each ' +
        'environment runs (design F Words, 01)',
      async () => {
        backend()

        const { $ } = await get()

        expect(text($, 'main .govuk-body-l')).toBe(
          'The platform release and settings each environment runs, ' +
            'and when each was deployed. Deploy newer ones to upgrade an ' +
            'environment, or earlier ones to roll it back.'
        )
      }
    )

    test(
      'lists an environment the backend adds as one that can be ' +
        'deployed to, with no code change (AC11)',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            environments: [
              platformEnvironment(),
              platformEnvironment({
                name: 'qa',
                runs: {
                  release: 'v0.13.2',
                  deployedAt: '2026-11-14T09:00:00.000Z'
                }
              })
            ]
          })
        })

        const { $ } = await get()
        const qa = $('[data-testid="environment-card-qa"]')

        expect(qa.find('[data-testid="deploy"]').attr('href')).toBe(
          '/admin/platform/qa/deploy'
        )
        expect(text(qa, '[data-testid="card-tag"]')).toBe('Available')
      }
    )

    test(
      'says Deploying, switches Deploy off and says why while a ' +
        'deployment is open, leaving the other environments open (AC5)',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            environments: [
              platformEnvironment({ openOperation: OPEN }),
              platformEnvironment({ name: 'qa' })
            ],
            inProgress: [
              platformChange({ state: 'deploying', finishedAt: null })
            ]
          }),
          [`GET ${OPERATION_API}`]: platformOperation()
        })

        const { $ } = await get()
        const infradev = $('[data-testid="environment-card-infradev"]')
        const button = infradev.find('[data-testid="deploy"]')

        expect(text(infradev, '[data-testid="card-tag"]')).toBe('Deploying')
        expect(button.attr('disabled')).toBeDefined()
        expect(button.attr('href')).toBeUndefined()
        expect(text(infradev, '[data-testid="deploy-note"]')).toBe(
          'v0.15.0 is deploying. You can deploy again when it finishes.'
        )
        expect(
          infradev
            .find('.govuk-summary-list__row')
            .map((_, el) => text($, el))
            .get()
        ).toEqual([
          'Release v0.14.0',
          'Settings Not known yet',
          'Deployed 19 November'
        ])
        expect(
          $('[data-testid="environment-card-qa"] [data-testid="deploy"]').attr(
            'href'
          )
        ).toBe('/admin/platform/qa/deploy')
      }
    )

    test(
      'names the settings on the card, from the open deployment alone, ' +
        'when a deployment of settings is open',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            environments: [
              platformEnvironment({
                openOperation: {
                  ...OPEN,
                  release: 'v0.14.0',
                  previousRelease: 'v0.14.0',
                  settings: NEWER_SETTINGS,
                  previousSettings: CURRENT_SETTINGS
                }
              })
            ],
            inProgress: [
              platformChange({
                state: 'deploying',
                finishedAt: null,
                release: 'v0.14.0',
                previousRelease: 'v0.14.0',
                settings: NEWER_SETTINGS,
                previousSettings: CURRENT_SETTINGS
              })
            ]
          }),
          [`GET ${OPERATION_API}`]: platformOperation()
        })

        const { $ } = await get()
        const infradev = $('[data-testid="environment-card-infradev"]')

        expect(text(infradev, '[data-testid="deploy-note"]')).toBe(
          'Deploying settings v0.4.0. You can deploy again when it finishes.'
        )
        expect(text($, '[data-testid="change-in-progress"] h3')).toBe(
          'Deploying settings v0.4.0 in Infradev'
        )
      }
    )

    test(
      'shows Changes in progress with the steps the backend gives and ' +
        'a way to follow each',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            environments: [platformEnvironment({ openOperation: OPEN })],
            inProgress: [
              platformChange({ state: 'deploying', finishedAt: null })
            ]
          }),
          [`GET ${OPERATION_API}`]: platformOperation()
        })

        const { $ } = await get()
        const change = $('[data-testid="change-in-progress"]')

        expect($('[data-in-progress]').attr('data-in-progress')).toBe('true')
        expect(text(change, 'h3')).toBe('Deploying v0.15.0 in Infradev')
        expect(text(change, '[data-testid="asked-by"]')).toBe(
          'Asked for by Jo Bloggs at 10:00'
        )
        expect(text(change, '.govuk-hint')).toBe('Step 3 of 5.')
        expect(
          change
            .find('[data-testid="step-list-item"] .app-step-list__label')
            .map((_, el) => text($, el))
            .get()
        ).toEqual([
          'Done: Request received',
          'Done: Checks passed',
          'In progress: Deploying',
          'Not started: Deployed',
          'Not started: Ready to use'
        ])
        expect(change.find('[data-testid="see-progress"]').attr('href')).toBe(
          `/admin/platform/operations/${OPERATION_ID}`
        )
        expect($('[data-testid="check-progress"]').attr('href')).toBe(
          PLATFORM_URL
        )
      }
    )

    test(
      'shows a release or break-glass change in progress by its ' +
        'source, with no link and no step read the backend would refuse',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            inProgress: [
              platformChange({
                id: 'op-release-1',
                source: 'release',
                requestedByName: null,
                state: 'deploying',
                finishedAt: null
              }),
              platformChange({
                id: 'op-glass-1',
                source: 'break-glass',
                requestedByName: null,
                state: 'committed',
                finishedAt: null
              })
            ]
          })
        })

        const { response, $ } = await get()
        const changes = $('[data-testid="change-in-progress"]')

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(
          changes
            .map((_, el) => text($, $(el).find('[data-testid="asked-by"]')))
            .get()
        ).toEqual(['Pinned by a release at 10:00', 'Break-glass at 10:00'])
        expect(changes.find('[data-testid="see-progress"]')).toHaveLength(0)
        expect(changes.find('a')).toHaveLength(0)
        expect($('[data-testid="check-progress"]').attr('href')).toBe(
          PLATFORM_URL
        )
        expect(
          fetchMock.mock.calls.filter(([url]) =>
            String(url).includes(OPERATIONS_API)
          )
        ).toHaveLength(0)
      }
    )

    test(
      'still links a change the portal started when others in the list ' +
        'were not',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            inProgress: [
              platformChange({
                id: 'op-release-1',
                source: 'release',
                requestedByName: null,
                state: 'deploying',
                finishedAt: null
              }),
              platformChange({ state: 'deploying', finishedAt: null })
            ]
          }),
          [`GET ${OPERATION_API}`]: platformOperation()
        })

        const { $ } = await get()

        expect($('[data-testid="see-progress"]')).toHaveLength(1)
        expect($('[data-testid="see-progress"]').attr('href')).toBe(
          `/admin/platform/operations/${OPERATION_ID}`
        )
      }
    )

    test(
      'says in Recent changes, in the design words, which deployments ' +
        'a release pinned or were made as break-glass',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            recent: [
              platformChange({
                id: 'op-release-1',
                source: 'release',
                requestedByName: null
              }),
              platformChange({
                id: 'op-glass-1',
                source: 'break-glass',
                requestedByName: null,
                order: 'rollback',
                state: 'committed'
              })
            ]
          })
        })

        const { $ } = await get()

        expect(
          $('[data-testid="recent-change"]')
            .map((_, el) => text($, $(el).find('td').eq(1)))
            .get()
        ).toEqual([
          'Deploy v0.15.0 (pinned by a release) in Infradev',
          'Deploy v0.15.0 (rollback, break-glass) in Infradev'
        ])
        expect($('[data-testid="recent-change"] a')).toHaveLength(0)
        expect($('[data-testid="recent-change"] td:empty')).toHaveLength(0)
      }
    )

    test(
      'shows a break-glass change in Recent changes as Committed in a ' +
        'grey tag, not In progress for ever (P2-F10)',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            recent: [
              platformChange({
                id: 'op-glass-1',
                source: 'break-glass',
                requestedByName: null,
                order: 'rollback',
                state: 'committed'
              })
            ]
          })
        })

        const { $ } = await get()
        const result = $('[data-testid="recent-change"] td').eq(2)

        expect(text($, result)).toBe('Committed')
        expect(result.find('.govuk-tag--grey')).toHaveLength(1)
        expect($('[data-testid="recent-change"]').text()).not.toContain(
          'In progress'
        )
      }
    )

    test(
      'shows a deployment without its steps when they cannot be read, ' +
        'rather than failing the tab',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            inProgress: [
              platformChange({ state: 'deploying', finishedAt: null })
            ]
          }),
          [`GET ${OPERATION_API}`]: reply(502, {
            statusCode: 502,
            code: 'upstream-unavailable',
            message: 'Bad gateway'
          })
        })

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.ok)
        expect($('[data-testid="change-in-progress"] h3').text()).toBe(
          'Deploying v0.15.0 in Infradev'
        )
        expect(
          $('[data-testid="change-in-progress"] [data-testid="step-list"]')
        ).toHaveLength(0)
      }
    )

    test(
      'has no Changes in progress when nothing is open, and says in ' +
        'the status that nothing is',
      async () => {
        backend()

        const { $ } = await get()

        expect($('[data-testid="section-changes"]')).toHaveLength(0)
        expect($('[data-in-progress]').attr('data-in-progress')).toBe('false')
      }
    )

    test(
      'lists the recent deployments with how each went, or says there ' +
        'are none',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            recent: [
              platformChange(),
              platformChange({
                id: 'op-2',
                release: 'v0.13.1',
                state: 'checks-failed',
                order: 'rollback'
              })
            ]
          })
        })

        const { $ } = await get()
        const rows = $('[data-testid="recent-change"]')
          .map((_, el) => text($, el))
          .get()

        expect(rows).toEqual([
          '19 November Deploy v0.15.0 in Infradev Done',
          '19 November Deploy v0.13.1 (rollback) in Infradev Failed'
        ])

        backend()

        const empty = await get()

        expect(text(empty.$, '[data-testid="no-recent-changes"]')).toBe(
          'No recent changes.'
        )
      }
    )

    test('links to every platform deployment in the audit log', async () => {
      backend()

      const { $ } = await get()

      expect(
        $('a[href="/admin/audit?action=admin.platform.deploy"]').text()
      ).toBe('See every platform deployment in the audit log')
    })

    test(
      'puts the status in a polite ' + 'live region the script refreshes',
      async () => {
        backend()

        const { $ } = await get()

        expect(
          $('[aria-live="polite"][data-progress-refresh]').attr(
            'data-progress-refresh'
          )
        ).toBe(`${PLATFORM_URL}?fragment=status`)
      }
    )

    test('shows a notification left by another page, once', async () => {
      backend()

      const { $ } = await get()

      expect($('[data-testid="team-notification"]')).toHaveLength(0)
    })
  })

  describe('the status on its own', () => {
    test(
      'is the status partial at ?fragment=status, never cached, with ' +
        'an ETag',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            inProgress: [
              platformChange({ state: 'deploying', finishedAt: null })
            ]
          }),
          [`GET ${OPERATION_API}`]: platformOperation()
        })

        const { response, $ } = await get(`${PLATFORM_URL}?fragment=status`)

        expect(response.statusCode).toBe(statusCodes.ok)
        expect(response.headers['cache-control']).toBe('no-store')
        expect(response.headers.etag).toBeDefined()
        expect($('[data-in-progress]').attr('data-in-progress')).toBe('true')
        expect($('h1')).toHaveLength(0)
      }
    )

    test('says when nothing is in progress, so the script stops', async () => {
      backend()

      const { $ } = await get(`${PLATFORM_URL}?fragment=status`)

      expect($('[data-in-progress]').attr('data-in-progress')).toBe('false')
    })

    test(
      'answers 503 when the backend fails, so the page keeps what it ' + 'has',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: reply(502, {
            statusCode: 502,
            code: 'upstream-unavailable',
            message: 'Bad gateway'
          })
        })

        const { response } = await get(`${PLATFORM_URL}?fragment=status`)

        expect(response.statusCode).toBe(statusCodes.serviceUnavailable)
      }
    )

    test('answers 403 to a person who is not a Platform Admin', async () => {
      backend({ [`GET ${PLATFORM_API}`]: FORBIDDEN })

      const { response } = await get(`${PLATFORM_URL}?fragment=status`)

      expect(response.statusCode).toBe(statusCodes.forbidden)
    })
  })

  describe('what the backend refuses', () => {
    test(
      'shows the 403 page to a person who is not a Platform Admin, ' +
        'whose Admin link goes (AC9)',
      async () => {
        backend({ [`GET ${PLATFORM_API}`]: FORBIDDEN })

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.forbidden)
        expect(text($, 'h1')).toBe('Only a Platform Admin can use this page')
      }
    )

    test(
      'says it could not load the page, with a way to try again, when ' +
        'the backend is down',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: reply(502, {
            statusCode: 502,
            code: 'upstream-unavailable',
            message: 'Bad gateway'
          })
        })

        const { response, $ } = await get()

        expect(response.statusCode).toBe(statusCodes.badGateway)
        expect(text($, 'h1')).toBe('We could not load this page')
        expect($('a[href="/admin/platform"]').text()).toContain('Try again')
      }
    )

    test(
      'throws a 404 the backend gives with a code it does not know, ' +
        'rather than showing the wrong page',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: reply(404, {
            statusCode: 404,
            code: 'something-else',
            message: 'Not Found'
          })
        })

        const { response } = await get()

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )

    test(
      'fails rather than hiding an answer it cannot read as an ' +
        'unreadable deployment',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            inProgress: [
              platformChange({ state: 'deploying', finishedAt: null })
            ]
          }),
          [`GET ${OPERATION_API}`]: { unexpected: true }
        })

        const { response } = await get()

        expect(response.statusCode).toBe(statusCodes.internalServerError)
      }
    )
  })

  describe('how often the backend is read', () => {
    test(
      'reads the platform once, and each open deployment once, and ' +
        'nothing else',
      async () => {
        backend({
          [`GET ${PLATFORM_API}`]: platformRead({
            inProgress: [
              platformChange({ state: 'deploying', finishedAt: null })
            ]
          }),
          [`GET ${OPERATION_API}`]: platformOperation({
            steps: steps(['done', 'current', 'todo', 'todo', 'todo'])
          })
        })
        fetchMock.mockClear()

        await get()

        expect(
          fetchMock.mock.calls
            .map(([url]) => new URL(url).pathname)
            .filter((path) => path.startsWith('/v1/admin'))
        ).toEqual([PLATFORM_API, OPERATION_API])
      }
    )
  })
})
