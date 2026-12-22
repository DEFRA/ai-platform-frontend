import { config } from '../../../../../src/config/config.js'
import {
  buildEnvironmentPage,
  formatWhen
} from '../../../../../src/server/routes/environments/environment-view.js'
import {
  clientSecretItem,
  clientSecretsOf
} from '../../../../fixtures/environments-helpers.js'

const NOW = new Date('2026-11-12T12:00:00.000Z')
const modelNames = { 'gpt-4o': 'GPT-4o', 'gpt-4-1-mini': 'GPT-4.1 mini' }
const team = { _id: 'team-1', slug: 'flood-risk-team', name: 'Flood Risk Team' }
const NOT_LOCKED = { teamDisabled: false, disabledEnvironments: [] }
const LIMIT_BOUNDS = {
  tokensPerMinute: { min: 1, max: 5000 },
  requestsPerMinute: { min: 1, max: 300 }
}

function summary (overrides = {}) {
  return {
    environment: 'infradev',
    setUp: true,
    paused: false,
    models: {
      count: 3,
      items: [{ id: 'd1', modelSlug: 'gpt-4o', status: 'active' }]
    },
    limits: { tokensPerMinute: 1000, requestsPerMinute: 60 },
    applications: { used: 0, limit: 20 },
    latestOperation: null,
    inProgress: false,
    ...overrides
  }
}

function operation (overrides = {}) {
  return {
    id: 'op-1',
    environment: 'infradev',
    kind: 'model',
    changes: [{ kind: 'model', change: 'add', modelSlug: 'gpt-4o' }],
    state: 'active',
    open: false,
    steps: ['a', 'b', 'c', 'd', 'e'].map((key) => ({
      key,
      label: key,
      status: 'done',
      at: '2026-11-12T10:20:00.000Z'
    })),
    requestedBy: { name: 'Jo Bloggs' },
    createdAt: '2026-11-12T10:20:00.000Z',
    failureReason: null,
    runUrl: null,
    supportReference: null,
    ...overrides
  }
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

function readyApplication (overrides = {}) {
  return {
    id: 'app-1',
    name: 'flood-api',
    host: 'cdp',
    service: 'flood-api',
    status: 'ready',
    ...overrides
  }
}

// An environment read with everything an admin can act on.
function fullDetail (overrides = {}) {
  return {
    ...summary(),
    applications: { used: 1, limit: 20, items: [readyApplication()] },
    clientSecrets: clientSecretsOf([clientSecretItem()]),
    models: [deployment()],
    limitBounds: LIMIT_BOUNDS,
    pendingLimits: null,
    ...overrides
  }
}

function page ({ lock = NOT_LOCKED, isAdmin = true, ...overrides } = {}) {
  return buildEnvironmentPage({
    team,
    isAdmin,
    environment: { environment: 'infradev', name: 'Development' },
    detail: fullDetail(),
    operations: { open: [] },
    modelNames,
    lock,
    ...overrides
  })
}

describe('environment-view', () => {
  const configured = config.get('teamEnvironments')

  afterEach(() => {
    config.set('teamEnvironments', configured)
  })

  describe('when a change is shown', () => {
    test(
      'says "Today at" a time for today and the date for another day',
      () => {
        expect(
          formatWhen('2026-11-12T10:20:00.000Z', NOW)
        ).toBe('Today at 10:20')
        expect(formatWhen('2026-11-10T10:20:00.000Z', NOW)).toBe('10 November')
      }
    )

    test('is empty when there is no time', () => {
      expect(formatWhen(null, NOW)).toBe('')
    })
  })

  describe('the environment page', () => {
    test('names the environment and where to add a model', () => {
      const view = page()

      expect(view.heading).toBe('Development')
      expect(view).not.toHaveProperty('caption')
      expect(view).not.toHaveProperty('strip')
      expect(view.deployUrl).toBe(
        '/teams/flood-risk-team/environments/development/add-model'
      )
    })

    describe('the models', () => {
      const detail = fullDetail({
        models: [
          deployment(),
          deployment({
            _id: 'deployment-2',
            modelSlug: 'gpt-4-1-mini',
            status: 'deploying'
          }),
          deployment({
            _id: 'deployment-3',
            modelSlug: 'gpt-5',
            status: 'deploy-failed'
          })
        ]
      })

      test(
        'says Ready or Setting up in plain words, and a failure as one to ' +
          'tag',
        () => {
          const { models } = page({ detail })

          expect(
            models.map(({ name, statusText, failed }) => [
              name,
              statusText,
              failed
            ])
          ).toEqual([
            ['GPT-4o', 'Ready', false],
            ['GPT-4.1 mini', 'Setting up', false],
            ['gpt-5', 'Could not be set up', true]
          ])
        }
      )

      test('links a failed model to what happened, and no other', () => {
        const { models } = page({ detail })

        expect(models.map(({ whatHappenedUrl }) => whatHappenedUrl)).toEqual([
          null,
          null,
          '/teams/flood-risk-team/environments/development/' +
            'add-model/progress/deployment-3'
        ])
      })

      test(
        'offers its own "See progress" link for a model still being set ' +
          'up (queued or deploying) when the banner above has no matching ' +
          'open operation, but not for a ready or a failed model',
        () => {
          const { models } = page({ detail })

          expect(models.map(({ progressUrl }) => progressUrl)).toEqual([
            null,
            '/teams/flood-risk-team/environments/development/' +
              'add-model/progress/deployment-2',
            null
          ])
        }
      )

      test('lets only an admin remove a ready model', () => {
        const admin = page({ detail }).models
        const member = page({ detail, isAdmin: false }).models

        expect(admin[0].removeUrl).toBe(
          '/teams/flood-risk-team/environments/development/models/' +
            'deployment-1/remove'
        )
        expect(admin[1].removeUrl).toBeNull()
        expect(admin[2].removeUrl).toBeNull()
        expect(member.every(({ removeUrl }) => removeUrl === null)).toBe(true)
      })

      test('shows why a removal that failed left the model ready', () => {
        const { models } = page({
          detail: fullDetail({
            models: [deployment({ failureReason: 'The removal failed.' })]
          })
        })

        expect(models[0].statusText).toBe('Ready')
        expect(models[0].reason).toBe('The removal failed.')
      })

      test('has no models for a team with none', () => {
        expect(page({ detail: fullDetail({ models: [] }) }).models).toEqual([])
      })
    })

    describe('the limits', () => {
      test('says them as one line, and offers Change to an admin only', () => {
        expect(page().limits).toEqual({
          eachMinute: '60 requests and 1,000 tokens',
          pending: null,
          changeUrl:
            '/teams/flood-risk-team/environments/development/limits',
          changeLocked: false
        })
        expect(page({ isAdmin: false }).limits.changeUrl).toBeNull()
      })

      test('shows what a change in progress will set', () => {
        const { limits } = page({
          detail: fullDetail({
            pendingLimits: { tokensPerMinute: 2000, requestsPerMinute: 120 }
          })
        })

        expect(limits.pending).toBe(
          'Changing to 2,000 tokens and 120 requests a minute'
        )
      })

      test(
        'has none to show or change when the environment is not set up',
        () => {
          const view = page({
            detail: fullDetail({ setUp: false, limits: null, models: [] })
          })

          expect(view.setUp).toBe(false)
          expect(view.limits).toBeNull()
        }
      )

      test(
        'says each limit the team file holds, and names the one it does ' +
          'not, rather than treating the pair as unset',
        () => {
          const onlyRequests = page({
            detail: fullDetail({
              limits: { tokensPerMinute: null, requestsPerMinute: 60 }
            })
          })
          const onlyTokens = page({
            detail: fullDetail({
              limits: { tokensPerMinute: 1000, requestsPerMinute: null }
            })
          })
          const neither = page({
            detail: fullDetail({
              limits: { tokensPerMinute: null, requestsPerMinute: null }
            })
          })

          expect(onlyRequests.limits.eachMinute).toBe(
            '60 requests; token limit not set'
          )
          expect(onlyTokens.limits.eachMinute).toBe(
            '1,000 tokens; request limit not set'
          )
          expect(neither.limits.eachMinute).toBe('Not set')
        }
      )
    })

    describe('a change in progress', () => {
      test('is named, with where it has got to', () => {
        const view = page({
          operations: {
            open: [
              operation({
                id: 'op-2',
                open: true,
                steps: [
                  { key: 'a', label: 'a', status: 'done', at: null },
                  { key: 'b', label: 'b', status: 'current', at: null },
                  { key: 'c', label: 'c', status: 'todo', at: null }
                ]
              })
            ]
          }
        })

        expect(view.progress).toEqual([
          {
            id: 'op-2',
            heading: 'Deploying GPT-4o in Development',
            stepText: 'Step 2 of 3',
            href: null
          }
        ])
      })

      test('links to the page that follows a model being added', () => {
        const view = page({
          detail: fullDetail({
            models: [
              deployment({
                _id: 'deployment-2',
                status: 'deploying',
                operationId: 'op-2'
              })
            ]
          }),
          operations: { open: [operation({ id: 'op-2', open: true })] }
        })

        expect(view.progress[0].href).toBe(
          '/teams/flood-risk-team/environments/development/' +
            'add-model/progress/deployment-2'
        )
      })

      test(
        'does not repeat a model’s progress link on its row when the ' +
          'banner above already links to the same request',
        () => {
          const view = page({
            detail: fullDetail({
              models: [
                deployment({
                  _id: 'deployment-2',
                  status: 'deploying',
                  operationId: 'op-2'
                })
              ]
            }),
            operations: { open: [operation({ id: 'op-2', open: true })] }
          })

          expect(view.models[0].progressUrl).toBeNull()
        }
      )

      test('has none when no change is open', () => {
        expect(page().progress).toEqual([])
      })
    })

    describe('the client secrets', () => {
      test(
        'are built from the environment read, and have no single secret ' +
          'row',
        () => {
          const view = page()

          expect(view.clientSecrets).toMatchObject({
            state: 'allowed',
            intro:
              'For code on your own computer. Each lasts up to 3 months. ' +
              '1 of 3 in use.'
          })
          expect(view).not.toHaveProperty('secret')
          expect(
            page({
              detail: { ...summary(), clientSecrets: undefined, models: [] }
            }).clientSecrets
          ).toBeNull()
        }
      )
    })

    describe('what is tagged', () => {
      test('has no tag for an environment that is not disabled', () => {
        expect(page().tag).toBeNull()
        expect(
          page({ detail: fullDetail({ paused: true }) }).tag
        ).toBeNull()
      })

      test('says a pause in plain words, not a tag', () => {
        expect(page({ detail: fullDetail({ paused: true }) }).pausedNote).toBe(
          'Changes wait here until the platform team resumes Development.'
        )
        expect(page().pausedNote).toBeNull()
      })
    })

    test(
      'offers to set up an environment that is not set up, unless it is ' +
        'the first',
      () => {
        config.set('teamEnvironments', ['infradev', 'qa'])

        const notSetUp = (environment) =>
          buildEnvironmentPage({
            team,
            isAdmin: true,
            environment: { environment, name: environment },
            detail: {
              ...summary({ environment, setUp: false, limits: null }),
              models: [],
              limitBounds: null,
              pendingLimits: null
            },
            operations: { open: [] },
            modelNames
          })

        expect(notSetUp('qa').setUpUrl).toBe(
          '/teams/flood-risk-team/environments/test/set-up'
        )
        expect(notSetUp('infradev').setUpUrl).toBeNull()
      }
    )
  })

  describe('with credentials disabled', () => {
    const disabledCredentials = (overrides = {}, lock = NOT_LOCKED) =>
      page({
        lock,
        detail: fullDetail({ credentialsDisabled: true, ...overrides })
      })

    test(
      'says credentials are disabled, tags nothing and never says why',
      () => {
        const view = disabledCredentials()

        expect(view.credentialsBanner).toEqual({
          heading: 'Credentials are disabled',
          message: expect.stringContaining('remove an application')
        })
        expect(view.tag).toBeNull()
        expect(view.lockBanner).toBeNull()
        expect(JSON.stringify(view.credentialsBanner)).not.toMatch(
          /reason|because/i
        )
      }
    )

    test(
      'does not offer removing an application when the environment is ' +
        'disabled too',
      () => {
        const view = disabledCredentials(
          {},
          { teamDisabled: true, disabledEnvironments: ['infradev'] }
        )

        expect(
          view.credentialsBanner.message
        ).toContain('revoke a client secret')
        expect(view.credentialsBanner.message).not.toContain(
          'remove an application'
        )
        expect(view.applications.items[0].removeUrl).toBeNull()
      }
    )

    test(
      'greys add, view, rotate, connect and Change, and keeps Revoke and ' +
        'Remove',
      () => {
        const view = disabledCredentials()

        expect(
          view.clientSecrets
        ).toMatchObject({ addUrl: null, addLocked: true })
        expect(view.clientSecrets.items[0].actions).toEqual([
          { text: 'View', href: null },
          { text: 'Rotate', href: null },
          {
            text: 'Revoke',
            href:
              '/teams/flood-risk-team/environments/development/' +
              'client-secrets/cred-1/revoke'
          }
        ])
        expect(view.applications).toMatchObject({
          connectUrl: null,
          connectLocked: true
        })
        expect(view.applications.items[0]).toMatchObject({
          changeUrl: null,
          removeUrl: expect.stringContaining('/applications/app-1/remove'),
          lockedActions: ['Change']
        })
      }
    )

    test('leaves models, limits and Add a model open', () => {
      const view = disabledCredentials()

      expect(view.deployLocked).toBe(false)
      expect(view.limits.changeUrl).toEqual(expect.any(String))
      expect(view.models[0].removeLocked).toBe(false)
    })

    test('shows nothing of it while credentials are enabled', () => {
      const view = page({ detail: fullDetail({ credentialsDisabled: false }) })

      expect(view.credentialsBanner).toBeNull()
      expect(view.clientSecrets.addLocked).toBe(false)
      expect(view.applications.connectLocked).toBe(false)
      expect(view.applications.items[0].lockedActions).toEqual([])
    })

    test('keeps a disabled environment greyed whole when both apply', () => {
      const view = disabledCredentials(
        {},
        { teamDisabled: false, disabledEnvironments: ['infradev'] }
      )

      expect(view.applications.items[0]).toMatchObject({
        removeUrl: null,
        lockedActions: ['Change', 'Remove']
      })
    })
  })

  describe('with the team disabled', () => {
    const disabledTeam = { teamDisabled: true, disabledEnvironments: [] }
    const infradevLocked = {
      teamDisabled: true,
      disabledEnvironments: ['infradev']
    }

    test('tags a disabled environment Disabled, ahead of anything else', () => {
      expect(page({ lock: infradevLocked }).tag).toEqual({
        text: 'Disabled',
        tagClass: 'govuk-tag--grey'
      })
      expect(
        page({
          lock: infradevLocked,
          detail: fullDetail({ paused: true, models: [], limitBounds: null })
        }).tag.text
      ).toBe('Disabled')
    })

    test(
      'believes the environment read when it says the environment is ' +
        'disabled, though the team lists none',
      () => {
        const view = page({
          lock: disabledTeam,
          detail: fullDetail({ disabled: true })
        })

        expect(view.tag.text).toBe('Disabled')
        expect(view.models[0].removeLocked).toBe(true)
        expect(view.lockBanner).toEqual({
          heading: 'This environment is disabled',
          message: 'You can view it but you cannot change it.'
        })
      }
    )

    test(
      'greys every environment action of a disabled environment, and keeps ' +
        'Revoke',
      () => {
        const view = page({ lock: infradevLocked })

        expect(view.models[0]).toMatchObject({
          removeUrl: null,
          removeLocked: true
        })
        expect(
          view.clientSecrets
        ).toMatchObject({ addUrl: null, addLocked: true })
        expect(view.clientSecrets.items[0].actions).toEqual([
          { text: 'View', href: null },
          { text: 'Rotate', href: null },
          {
            text: 'Revoke',
            href:
              '/teams/flood-risk-team/environments/development/' +
              'client-secrets/cred-1/revoke'
          }
        ])
        expect(
          view.limits
        ).toMatchObject({ changeUrl: null, changeLocked: true })
        expect(view.applications).toMatchObject({
          connectUrl: null,
          connectLocked: true
        })
        expect(view.applications.items[0]).toMatchObject({
          changeUrl: null,
          removeUrl: null,
          lockedActions: ['Change', 'Remove']
        })
        expect(view.deployLocked).toBe(true)
      }
    )

    test(
      'leaves an environment that is not disabled fully usable for a ' +
        'disabled team, with no banner of the team on its page',
      () => {
        const view = page({ lock: disabledTeam })

        expect(view.tag).toBeNull()
        expect(view.models[0].removeUrl).toBe(
          '/teams/flood-risk-team/environments/development/models/' +
            'deployment-1/remove'
        )
        expect(view.models[0].removeLocked).toBe(false)
        expect(view.clientSecrets.addLocked).toBe(false)
        expect(
          view.clientSecrets.items[0].actions.every(({ href }) => href)
        ).toBe(
          true
        )
        expect(view.limits.changeUrl).toBe(
          '/teams/flood-risk-team/environments/development/limits'
        )
        expect(view.applications.items[0].changeUrl).toContain('/change')
        expect(view.deployLocked).toBe(false)
        expect(view.teamLocked).toBe(true)
        expect(view.lockBanner).toBeNull()
      }
    )

    test(
      'says on the page of a disabled environment of an active team that ' +
        'the environment is disabled',
      () => {
        const view = page({
          lock: { teamDisabled: false, disabledEnvironments: ['infradev'] }
        })

        expect(view.lockBanner.heading).toBe('This environment is disabled')
        expect(view.teamLocked).toBe(false)
      }
    )

    test(
      'has no banner and nothing greyed for a team that is not disabled',
      () => {
        const view = page()

        expect(view.lockBanner).toBeNull()
        expect(view.deployLocked).toBe(false)
        expect(view.models[0].removeLocked).toBe(false)
      }
    )

    test('shows no greyed action to a member, who has none', () => {
      const view = page({ lock: infradevLocked, isAdmin: false })

      expect(view.models[0].removeLocked).toBe(false)
      expect(view.limits.changeLocked).toBe(false)
      expect(view.applications.items[0].lockedActions).toEqual([])
    })

    test(
      'lets a disabled team set up an environment and add a model in it',
      () => {
        config.set('teamEnvironments', ['infradev', 'qa'])

        const view = buildEnvironmentPage({
          team,
          isAdmin: true,
          environment: { environment: 'qa', name: 'Test' },
          detail: {
            ...summary({ environment: 'qa', setUp: false }),
            models: []
          },
          operations: { open: [] },
          modelNames,
          lock: disabledTeam
        })

        expect(view.deployLocked).toBe(false)
        expect(view.setUpUrl).toBe(
          '/teams/flood-risk-team/environments/test/set-up'
        )
        expect(view).not.toHaveProperty('setUpLocked')
      }
    )
  })
})
