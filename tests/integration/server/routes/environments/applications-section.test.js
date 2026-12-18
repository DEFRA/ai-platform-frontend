import { load } from 'cheerio'
import createFetchMock from 'vitest-fetch-mock'

import { createServer } from '../../../../../src/server/server.js'
import { mockApi } from '../../../../fixtures/api-mock.js'
import {
  INFRADEV_JOURNEY_URL,
  INFRADEV_URL,
  TEAM_PATH,
  applicationsOf,
  connectionDetails,
  detail,
  environmentsRead,
  federatedApplication,
  operationsAnswer
} from '../../../../fixtures/environments-helpers.js'
import {
  signInViaOidc,
  cookieHeader
} from '../../../../fixtures/oidc-session-helpers.js'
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

const ENVIRONMENT_PATH = `${TEAM_PATH}/environments/infradev`

function text ($, selector) {
  return $(selector).text().replace(/\s+/g, ' ').trim()
}

describe('an environment’s applications and connection details', () => {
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
    cookies = await signInViaOidc(server, fetchMock)
  })

  function backend ({ role = 'admin', environment = {}, ...routes } = {}) {
    mockApi(fetchMock, {
      'GET /v1/teams': { items: [sampleTeam] },
      'GET /v1/models': { items: [sampleModel] },
      'GET /v1/credentials': { items: [] },
      [`GET ${TEAM_PATH}`]: teamWithMembers(role),
      [`GET ${TEAM_PATH}/environments`]: environmentsRead(),
      [`GET ${ENVIRONMENT_PATH}`]: detail(environment),
      [`GET ${TEAM_PATH}/operations`]: operationsAnswer(),
      ...routes
    })
  }

  async function page (url = INFRADEV_URL) {
    const response = await server.inject({
      method: 'GET',
      url,
      headers: { cookie: cookieHeader(cookies) }
    })

    return { statusCode: response.statusCode, $: load(response.result) }
  }

  describe('Applications (F9)', () => {
    test(
      'says what they are for and links to Connect an application while ' +
        'there is room (AC17)',
      async () => {
        backend({
          environment: {
            applications: applicationsOf([federatedApplication()], 3)
          }
        })

        const { $ } = await page()

        expect(text($, '#applications h2')).toBe('Connected applications')
        expect(text($, '[data-testid="applications-count"]')).toBe(
          'For services on CDP or Azure. There is no secret to store.'
        )
        expect($('a[data-testid="federate-an-application"]').attr('href')).toBe(
          `${INFRADEV_URL}/connect`
        )
        expect($('[data-testid="applications-full"]')).toHaveLength(0)
      }
    )

    test(
      'puts Applications in a section, not a card, with Connect an ' +
        'application as a grey button under its table',
      async () => {
        backend({
          environment: {
            applications: applicationsOf([federatedApplication()], 3)
          }
        })

        const { $ } = await page()
        const section = $('#applications')
        const button = section.find(
          'a.govuk-button[data-testid="federate-an-application"]'
        )

        expect(section.hasClass('govuk-summary-card')).toBe(false)
        expect(button).toHaveLength(1)
        expect(button.hasClass('govuk-button--secondary')).toBe(true)
        expect(button.text().replace(/\s+/g, ' ').trim()).toBe(
          'Connect an application in Development'
        )
        expect(section.find('[data-testid="application-row"]')).toHaveLength(1)
        expect(section.children().last().attr('data-testid')).toBe(
          'federate-an-application'
        )
        expect($('.govuk-heading-l')).toHaveLength(0)
        expect($('body').text()).not.toContain('Federate an application')
      }
    )

    test(
      'says why a full registration offers no Connect an application ' +
        'link (AC17)',
      async () => {
        backend({
          environment: {
            applications: applicationsOf([federatedApplication()], 20)
          }
        })

        const { $ } = await page()

        expect($('a[data-testid="federate-an-application"]')).toHaveLength(0)
        expect(text($, '[data-testid="applications-full"]')).toBe(
          'Development holds 20 applications, the most one environment ' +
            'can. Remove one to create another connected application ' +
            'here.'
        )
      }
    )

    test(
      'lists each application with where it runs, and says in plain ' +
        'words when it is not ready (AC13)',
      async () => {
        backend({
          environment: {
            applications: applicationsOf([
              federatedApplication(),
              federatedApplication({
                id: 'app-2',
                name: 'flood-worker',
                status: 'setting-up'
              }),
              federatedApplication({
                id: 'app-3',
                name: 'flood-reports',
                host: 'azure',
                service: undefined,
                status: 'removing'
              })
            ])
          }
        })

        const { $ } = await page()
        const rows = $('[data-testid="application-row"]')

        expect(rows).toHaveLength(3)
        expect(rows.eq(0).find('th').text()).toBe('flood-api')
        expect(text($, rows.eq(0).find('td').first())).toBe('CDP service')
        expect(text($, rows.eq(1).find('td').first())).toBe(
          'CDP service , setting up'
        )
        expect(text($, rows.eq(2).find('td').first())).toBe(
          'Azure service , removing'
        )
        expect(rows.find('.govuk-tag')).toHaveLength(0)
      }
    )

    test(
      'shows an admin Change and Remove for a ready application, with ' +
        'the application and environment named (AC18, AC19)',
      async () => {
        backend({
          environment: {
            applications: applicationsOf([federatedApplication()])
          }
        })

        const { $ } = await page()
        const change = $('a[data-testid="application-change"]')
        const remove = $('a[data-testid="application-remove"]')

        expect(change.attr('href')).toBe(
          `${INFRADEV_URL}/applications/app-1/change`
        )
        expect(change.text().replace(/\s+/g, ' ').trim()).toBe(
          'Change flood-api in Development'
        )
        expect(remove.attr('href')).toBe(
          `${INFRADEV_JOURNEY_URL}/applications/app-1/remove`
        )
        expect(remove.text().replace(/\s+/g, ' ').trim()).toBe(
          'Remove flood-api from Development'
        )
      }
    )

    test(
      'shows a Member the applications ' + 'but no Change or Remove (AC18)',
      async () => {
        backend({
          role: 'user',
          environment: {
            applications: applicationsOf([federatedApplication()])
          }
        })

        const { $ } = await page()

        expect($('[data-testid="application-row"]')).toHaveLength(1)
        expect($('a[data-testid="application-change"]')).toHaveLength(0)
        expect($('a[data-testid="application-remove"]')).toHaveLength(0)
        expect($('a[data-testid="federate-an-application"]')).toHaveLength(1)
      }
    )

    test(
      'shows why an application failed ' + 'and lets an admin remove it',
      async () => {
        backend({
          environment: {
            applications: applicationsOf([
              federatedApplication({
                status: 'failed',
                failureReason: 'The platform checks refused the change.'
              })
            ])
          }
        })

        const { $ } = await page()

        expect(text($, '[data-testid="application-reason"]')).toBe(
          'The platform checks refused the change.'
        )
        expect($('a[data-testid="application-change"]')).toHaveLength(0)
        expect($('a[data-testid="application-remove"]')).toHaveLength(1)
      }
    )

    test('says there are none yet', async () => {
      backend({ environment: { applications: applicationsOf([]) } })

      const { $ } = await page()

      expect(text($, '[data-testid="no-applications"]')).toBe('None yet.')
    })

    test(
      'says None yet in the Applications section of an environment that is ' +
        'not set up',
      async () => {
        backend({
          environment: {
            setUp: false,
            limits: null,
            limitBounds: null,
            models: [],
            applications: applicationsOf([])
          }
        })

        const { $ } = await page()

        expect($('#applications')).toHaveLength(1)
        expect(text($, '[data-testid="no-applications"]')).toBe('None yet.')
        expect($('[data-testid="federate-an-application"]')).toHaveLength(0)
      }
    )
  })

  describe('Connection details (F11)', () => {
    test(
      'shows the gateway address and the client ID as text in a monospace ' +
        'font, each with a Copy button that stays hidden until script ' +
        'reveals it (AC25)',
      async () => {
        backend({ environment: { connection: connectionDetails } })

        const { $ } = await page()
        const rows = $(
          '[data-testid="connection-details"] [data-testid="connection-row"]'
        )

        expect(text($, '#connection-details h2')).toBe('Connection details')
        expect($('#connection-details').hasClass('govuk-summary-card')).toBe(
          false
        )
        expect(rows).toHaveLength(2)
        expect(
          rows.map((_, row) => $(row).find('dt').text().trim()).get()
        ).toEqual(['Gateway address', 'Client ID'])
        expect(text($, '#connection-client-id')).toBe(
          connectionDetails.clientId
        )
        expect(text($, '#connection-gateway')).toBe(
          connectionDetails.gatewayUrl
        )
        expect(
          $('#connection-gateway').hasClass('app-copy-value__text--monospace')
        ).toBe(true)
        expect(rows.find('button[hidden]')).toHaveLength(2)
        expect(
          $('#connection-client-id')
            .closest('dd')
            .find('button')
            .attr('data-copy-target')
        ).toBe('connection-client-id')
        expect(
          $('#connection-client-id').closest('dd').find('button').text().trim()
        ).toBe('Copy client ID')
      }
    )

    test(
      'has the other values and the first call under "See all connection ' +
        'details", each with Copy, on the page without script',
      async () => {
        backend({ environment: { connection: connectionDetails } })

        const { $ } = await page()
        const all = $('details#all-connection-details')

        expect(all.find('summary').text().trim()).toBe(
          'See all connection details'
        )
        expect(all.attr('open')).toBeUndefined()
        expect(
          all
            .find('[data-testid="connection-row"] dt')
            .map((_, key) => $(key).text().replace(/\s+/g, ' ').trim())
            .get()
        ).toEqual([
          'Token endpoint',
          'Tenant ID',
          'Scope',
          'Audience For a CDP token',
          'First test call'
        ])
        expect(all.find('#connection-whoami').text()).toBe(
          'GET https://gateway.example/flood-risk-team/whoami'
        )
        expect(all.find('button[hidden]')).toHaveLength(5)
        const whoami = all.find('#connection-whoami').closest('dd')

        expect(whoami.find('button').text().trim()).toBe(
          'Copy first test call'
        )
      }
    )

    test(
      'lets each value run to the right of its row so Copy sits at the ' +
        'row’s right edge',
      async () => {
        backend({ environment: { connection: connectionDetails } })

        const { $ } = await page()

        // GOV.UK's --no-actions modifier reserves an empty actions column.
        expect(
          $(
            '[data-testid="connection-row"].govuk-summary-list__row--no-actions'
          )
        ).toHaveLength(0)
      }
    )

    test(
      'says the values are examples while the backend flags them a ' +
        'placeholder (AC22, AC25)',
      async () => {
        backend({ environment: { connection: connectionDetails } })

        const { $ } = await page()

        expect(text($, '[data-testid="connection-placeholder-notice"]')).toBe(
          'These are example values. They work once the platform’s ' +
            'Entra set-up is finished.'
        )
      }
    )

    test('has no notice once the values are real', async () => {
      backend({
        environment: {
          connection: { ...connectionDetails, placeholder: false }
        }
      })

      const { $ } = await page()

      expect($('[data-testid="connection-placeholder-notice"]')).toHaveLength(0)
      expect($('#connection-details')).toHaveLength(1)
    })

    test('shows a Member the same details', async () => {
      backend({
        role: 'user',
        environment: { connection: connectionDetails }
      })

      const { $ } = await page()

      expect($('[data-testid="connection-row"]')).toHaveLength(7)
    })

    test(
      'explains how to use the connected application: get a token, ' +
        'the first call and the model call, with the values filled in ' +
        '(AC25, D8)',
      async () => {
        backend({ environment: { connection: connectionDetails } })

        const { $ } = await page()
        const help = $('details#how-to-get-a-token')

        expect(help.find('summary').text().trim()).toBe(
          'Using a connected application'
        )
        expect(help.find('#connection-token-request').text()).toContain(
          `client_id=${connectionDetails.clientId}`
        )
        expect(help.find('#connection-token-whoami').text()).toContain(
          'GET https://gateway.example/flood-risk-team/whoami'
        )
        expect(help.find('#connection-token-model').text()).toContain(
          'POST https://gateway.example/flood-risk-team/openai/v1/chat/completions'
        )
        expect(help.find('#connection-token-model').text()).toContain('gpt-4o')
        expect(help.find('button[hidden]')).toHaveLength(3)
      }
    )

    describe('using a client secret', () => {
      test(
        'explains how to get a token with the secret and call the ' +
          'gateway with it, for local development only, where client ' +
          'secrets are allowed',
        async () => {
          backend({ environment: { connection: connectionDetails } })

          const { $ } = await page()
          const help = $('details#client-secret-token')

          expect(help.find('summary').text().trim()).toBe(
            'Using a client secret'
          )
          expect(help.text()).toContain('on your own machine')
          expect(help.text()).toContain('connected application')
          expect(help.find('#connection-secret-token-request').text()).toBe(
            [
              `POST ${connectionDetails.tokenEndpoint}`,
              'Content-Type: application/x-www-form-urlencoded',
              '',
              'grant_type=client_credentials',
              `&client_id=${connectionDetails.clientId}`,
              `&scope=${connectionDetails.scope}`,
              '&client_secret=<client secret>'
            ].join('\n')
          )
          expect(help.find('#connection-secret-token-whoami').text()).toContain(
            'GET https://gateway.example/flood-risk-team/whoami'
          )
          expect(help.find('#connection-secret-token-model').text()).toContain(
            'POST https://gateway.example/flood-risk-team/openai/v1/chat/completions'
          )
          expect(help.find('button[hidden]')).toHaveLength(3)
        }
      )

      test(
        'is not shown where client secrets are not allowed, and the ' +
          'federated guidance stays',
        async () => {
          backend({
            environment: {
              connection: connectionDetails,
              clientSecrets: { allowed: false, used: 0, limit: 3, items: [] }
            }
          })

          const { $ } = await page()

          expect($('details#client-secret-token')).toHaveLength(0)
          expect($('details#how-to-get-a-token')).toHaveLength(1)
        }
      )

      test(
        'is shown to a Member too, who ' + 'can see the connection details',
        async () => {
          backend({
            role: 'user',
            environment: { connection: connectionDetails }
          })

          const { $ } = await page()

          expect($('details#client-secret-token')).toHaveLength(1)
        }
      )
    })

    test(
      'says None yet in Connection details ' + 'when the backend gives none',
      async () => {
        backend({ environment: { connection: null } })

        const { $ } = await page()

        expect($('#connection-details')).toHaveLength(1)
        expect(text($, '[data-testid="no-connection-details"]')).toBe(
          'None yet.'
        )
        expect($('details#how-to-get-a-token')).toHaveLength(0)
      }
    )
  })
})
