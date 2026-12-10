import {
  buildOperationPage,
  needsEnvironment
} from '../../../../../src/server/routes/admin/platform-operation-view.js'
import { steps } from '../../../../fixtures/environments-helpers.js'
import {
  CURRENT_SETTINGS,
  deployedOperation,
  failedPlatformOperation,
  NEWER_SETTINGS,
  platformOperation
} from '../../../../fixtures/platform-helpers.js'

const NOW = new Date('2026-11-26T12:00:00.000Z')

function build (response, context = {}) {
  return buildOperationPage(response.operation, { now: NOW, ...context })
}

function failed (code, overrides = {}) {
  const response = failedPlatformOperation(code, overrides)

  // A stale pin ends as a refused check: its state is `checks-failed`.
  if (code === 'stale-revision') {
    response.operation.state = 'checks-failed'
  }

  return response
}

describe('buildOperationPage: in progress (06, 14, 14b)', () => {
  test(
    'is headed Deploying {release} to {environment} and says where it ' +
      'is, with the steps and who asked',
    () => {
      const page = build(platformOperation())

      expect(page).toMatchObject({
        phase: 'progress',
        inProgress: true,
        heading: 'Deploying v0.15.0 to Infradev',
        pageTitle: 'Deploying v0.15.0 to Infradev - Admin',
        stepText: 'Step 3 of 5',
        askedBy: 'Asked for by Jo Bloggs at 11:24',
        failure: null,
        retry: null,
        lead:
          'You can leave this page and come back. Progress also shows on ' +
          'the Platform deployments tab.'
      })
      expect(page.env).toEqual({ code: 'infradev', name: 'Infradev' })
      expect(page.steps.map(({ text, state }) => [text, state])).toEqual([
        ['Request received', 'done'],
        ['Checks passed', 'done'],
        ['Deploying', 'current'],
        ['Deployed', 'waiting'],
        ['Ready to use', 'waiting']
      ])
    }
  )

  test('links to the run only when it is an https address', () => {
    expect(build(platformOperation()).runUrl).toBe(
      'https://github.com/DEFRA/ai-platform-deployments/actions/runs/7'
    )
    expect(
      build(platformOperation({ runUrl: 'javascript:alert(1)' })).runUrl
    ).toBeNull()
    expect(build(platformOperation({ runUrl: null })).runUrl).toBeNull()
  })

  test(
    'still reads as in progress between Deployed and Ready to use, ' +
      'when the last step is not yet done',
    () => {
      const page = build(
        platformOperation({
          state: 'deployed',
          steps: steps(['done', 'done', 'done', 'current', 'todo'])
        })
      )

      expect(page.phase).toBe('progress')
      expect(page.stepText).toBe('Step 4 of 5')
    }
  )

  test('has no order tag for a release in order', () => {
    expect(build(platformOperation()).order).toBeNull()
  })

  test(
    'tags an out of order deployment orange and says which environment ' +
      'has not run the release',
    () => {
      const page = build(
        platformOperation({
          environment: 'qa',
          platform: {
            release: 'v0.15.0',
            previousRelease: 'v0.13.2',
            order: 'out-of-order',
            reason: 'Needed for QA testing this week.'
          }
        }),
        { promotesFrom: 'infradev' }
      )

      expect(page.order).toEqual({
        tag: { text: 'Out of order', tagClass: 'govuk-tag--orange' },
        text: 'Infradev has not run v0.15.0.'
      })
    }
  )

  test(
    'says "The environment before it" when the environment before is ' +
      'not known',
    () => {
      const page = build(
        platformOperation({
          environment: 'qa',
          platform: {
            release: 'v0.15.0',
            previousRelease: 'v0.13.2',
            order: 'out-of-order',
            reason: 'Needed.'
          }
        })
      )

      expect(page.order.text).toBe(
        'The environment before it has not run v0.15.0.'
      )
    }
  )

  test(
    'tags a rollback and explains it against the release when it was ' +
      'asked for, naming no release (P2-F9)',
    () => {
      const page = build(
        platformOperation({
          platform: {
            release: 'v0.13.2',
            previousRelease: 'v0.14.0',
            order: 'rollback',
            reason: 'v0.14.0 broke the queue.'
          }
        })
      )

      expect(page.order).toEqual({
        tag: { text: 'Rollback', tagClass: 'govuk-tag--blue' },
        text:
          'Earlier than Infradev’s release when this deployment was ' +
          'asked for.'
      })
      expect(page.order.text).not.toContain('v0.14.0')
    }
  )

  test(
    'says the same of a rollback when no previous release is recorded ' +
      '(P2-F9)',
    () => {
      const page = build(
        platformOperation({
          platform: {
            release: 'v0.13.2',
            previousRelease: null,
            order: 'rollback',
            reason: 'Needed.'
          }
        })
      )

      expect(page.order.text).toBe(
        'Earlier than Infradev’s release when this deployment was asked for.'
      )
    }
  )
})

describe('buildOperationPage: deployed (07, 15, 15b)', () => {
  test(
    'is a Deployed panel with release, previous release, who asked, ' +
      'when it finished and the run (AC1)',
    () => {
      const page = build(deployedOperation())

      expect(page).toMatchObject({
        phase: 'done',
        result: 'deployed',
        inProgress: false,
        heading: 'v0.15.0 deployed to Infradev',
        pageTitle: 'v0.15.0 deployed to Infradev - Admin',
        panelTitle: 'v0.15.0 deployed',
        panelText: 'to Infradev'
      })
      expect(page).not.toHaveProperty('rollbackText')
      expect(page.rows).toEqual([
        { key: 'Release', value: 'v0.15.0' },
        { key: 'Previous release', value: 'v0.14.0' },
        { key: 'Asked for', value: 'By Jo Bloggs at 11:24' },
        { key: 'Finished', value: 'Today at 11:58' },
        {
          key: 'Run report',
          runUrl:
            'https://github.com/DEFRA/ai-platform-deployments/actions/runs/7',
          runContext: ' that deployed v0.15.0'
        }
      ])
    }
  )

  test('leaves out the previous release and the run when there is none', () => {
    const page = build(
      deployedOperation({
        runUrl: null,
        platform: {
          release: 'v0.15.0',
          previousRelease: null,
          order: 'in-order',
          reason: null
        }
      })
    )

    expect(page.rows.map(({ key }) => key)).toEqual([
      'Release',
      'Asked for',
      'Finished'
    ])
  })

  test(
    'shows the Order tag and the reason of an out of order deployment ' +
      '(15)',
    () => {
      const page = build(
        deployedOperation({
          environment: 'qa',
          platform: {
            release: 'v0.15.0',
            previousRelease: 'v0.13.2',
            order: 'out-of-order',
            reason: 'A fix is needed for QA testing this week.'
          }
        }),
        { promotesFrom: 'infradev' }
      )
      const order = page.rows.find(({ key }) => key === 'Order')
      const reason = page.rows.find(({ key }) => key === 'Reason')

      expect(order.tag.text).toBe('Out of order')
      expect(order.text).toBe('Infradev has not run v0.15.0.')
      expect(reason.value).toBe('A fix is needed for QA testing this week.')
    }
  )

  test('shows the order Rollback and the reason of a rollback (AC2)', () => {
    const page = build(
      deployedOperation({
        platform: {
          release: 'v0.13.2',
          previousRelease: 'v0.14.0',
          order: 'rollback',
          reason: 'v0.14.0 broke the queue.'
        }
      })
    )

    expect(page.rows.find(({ key }) => key === 'Order').tag.text).toBe(
      'Rollback'
    )
    expect(page.rows.find(({ key }) => key === 'Reason').value).toBe(
      'v0.14.0 broke the queue.'
    )
  })

  test(
    'shows a Settings order Rollback row and the reason for earlier ' +
      'settings, with the release in order (AC3)',
    () => {
      const page = build(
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
      const keys = page.rows.map(({ key }) => key)
      const settingsOrder = page.rows.find(
        ({ key }) => key === 'Settings order'
      )

      expect(keys).not.toContain('Order')
      expect(keys.indexOf('Reason')).toBe(keys.indexOf('Settings order') + 1)
      expect(settingsOrder.tag.text).toBe('Rollback')
      expect(settingsOrder.text).toBe(
        'Earlier than Infradev’s settings when this deployment was asked for.'
      )
      expect(page.rows.find(({ key }) => key === 'Reason').value).toBe(
        'The quota change broke the gateway.'
      )
    }
  )

  test(
    'shows no Settings order row for newer or unchanged settings, or a ' +
      'pin recorded before settings were chosen',
    () => {
      for (const settingsOrder of ['in-order', null, undefined]) {
        const page = build(
          deployedOperation({
            platform: {
              release: 'v0.15.0',
              previousRelease: 'v0.14.0',
              order: 'in-order',
              settingsOrder,
              reason: null
            }
          })
        )

        expect(page.rows.map(({ key }) => key)).not.toContain('Settings order')
      }
    }
  )

  test('masks a requester whose name is an email address', () => {
    const page = build(
      deployedOperation({ requestedByName: 'jo@defra.gov.uk' })
    )

    expect(
      page.rows.find(({ key }) => key === 'Asked for').value
    ).not.toContain('jo@defra.gov.uk')
  })

  test('says Asked for with no name when the backend gives none', () => {
    const page = build(deployedOperation({ requestedByName: null }))

    expect(page.rows.find(({ key }) => key === 'Asked for').value).toBe(
      'At 11:24'
    )
  })

  test('leaves out Finished when the backend gives no time', () => {
    const page = build(deployedOperation({ finishedAt: null }))

    expect(page.rows.map(({ key }) => key)).not.toContain('Finished')
  })
})

// The pin of a deployed operation, with what the backend read at the commit
// the platform applied (`applied`) and whether it differs from the request
// (`replaced`), as `GET /v1/admin/operations/{id}` gives them from B1.
function deployedWith (extra, overrides = {}) {
  return deployedOperation({
    platform: {
      release: 'v0.15.0',
      previousRelease: 'v0.14.0',
      order: 'in-order',
      reason: null,
      ...extra
    },
    ...overrides
  })
}

const REPLACED = {
  applied: {
    release: 'v0.16.0',
    settings: 'v0.3.0',
    settingsSha: 'a'.repeat(40)
  },
  replaced: true
}

describe(
  'buildOperationPage: deployed, but replaced before it was applied ' +
    '(Replaced before it is applied, AC18)',
  () => {
    test(
      'says the deployment was replaced and names what the environment ' +
        'runs now, with no panel',
      () => {
        const page = build(deployedWith(REPLACED))

        expect(page).toMatchObject({
          phase: 'done',
          result: 'replaced',
          inProgress: false,
          heading: 'v0.15.0 was replaced before it was deployed',
          pageTitle: 'v0.15.0 was replaced before it was deployed - Admin',
          lead:
            'A later change to Infradev’s pin was applied instead, so ' +
            'Infradev runs v0.16.0 now. Choose a release to deploy v0.15.0 ' +
            'again.'
        })
        expect(page).not.toHaveProperty('panelTitle')
        expect(page).not.toHaveProperty('panelText')
      }
    )

    test('keeps the summary list of a deployed page', () => {
      const page = build(deployedWith(REPLACED))

      expect(page.rows.map(({ key }) => key)).toEqual([
        'Release',
        'Previous release',
        'Asked for',
        'Finished',
        'Run report'
      ])
    })

    test('uses the environment’s name', () => {
      const page = build(deployedWith(REPLACED, { environment: 'qa' }))

      expect(page.lead).toBe(
        'A later change to QA’s pin was applied instead, so QA runs ' +
          'v0.16.0 now. Choose a release to deploy v0.15.0 again.'
      )
    })

    test(
      'is not claimed when the pin at the applied commit names the ' +
        'release asked for',
      () => {
        const page = build(
          deployedWith({
            applied: {
              release: 'v0.15.0',
              settings: 'v0.3.0',
              settingsSha: 'a'.repeat(40)
            },
            replaced: false
          })
        )

        expect(page.result).toBe('deployed')
        expect(page.panelTitle).toBe('v0.15.0 deployed')
      }
    )

    test(
      'claims neither when `replaced` is true but the release applied is ' +
        'not given',
      () => {
        const page = build(
          deployedWith({
            applied: { release: '', settings: null },
            replaced: true
          })
        )

        expect(page.result).toBe('unchecked')
      }
    )

    test('is not about a deployment that failed or is still deploying', () => {
      const failedPage = build(
        failed('deploy-failed', {
          platform: { ...REPLACED, release: 'v0.15.0', order: 'in-order' }
        })
      )
      const progress = build(
        platformOperation({
          platform: { ...REPLACED, release: 'v0.15.0', order: 'in-order' }
        })
      )

      expect(failedPage.result).toBeNull()
      expect(failedPage.phase).toBe('failed')
      expect(progress.result).toBeNull()
      expect(progress.phase).toBe('progress')
    })
  }
)

describe(
  'buildOperationPage: deployed, but the pin at the applied commit ' +
    'could not be read (Replaced before it is applied, AC18)',
  () => {
    test(
      'claims neither: no panel, and says it could not check which ' +
        'release was applied',
      () => {
        const page = build(deployedWith({ applied: null, replaced: false }))

        expect(page).toMatchObject({
          phase: 'done',
          result: 'unchecked',
          heading: 'Deployment of v0.15.0 to Infradev',
          lead:
            'We could not check which release Infradev applied. Its card ' +
            'on the Platform deployments tab shows the release it runs.'
        })
        expect(page).not.toHaveProperty('panelTitle')
        expect(page.rows.map(({ key }) => key)).toContain('Release')
      }
    )

    test('is the same when `replaced` is not given either', () => {
      const page = build(deployedWith({ applied: null }))

      expect(page.result).toBe('unchecked')
    })

    test(
      'is a deployed page when the backend gives neither field (an ' +
        'operation from before the check)',
      () => {
        const page = build(deployedWith({}))

        expect(page.result).toBe('deployed')
        expect(page.panelTitle).toBe('v0.15.0 deployed')
        expect(page).not.toHaveProperty('lead')
      }
    )
  }
)

describe(
  'buildOperationPage: when the settings change (06, 07, 14, 15 from ' + 'P7b)',
  () => {
    // The backend gives the settings of a pin as a release tag, and the commit
    // beside it, never a title.
    const NEWER = NEWER_SETTINGS
    const CURRENT = CURRENT_SETTINGS
    // Settings alone: the release is the one the pin already named.
    const SETTINGS_ONLY = {
      release: 'v0.14.0',
      previousRelease: 'v0.14.0',
      settings: NEWER,
      settingsSha: 'b'.repeat(40),
      previousSettings: CURRENT
    }
    const BOTH = { ...SETTINGS_ONLY, release: 'v0.15.0' }

    test.each([
      [
        'settings alone',
        SETTINGS_ONLY,
        'Deploying settings v0.4.0 to Infradev'
      ],
      [
        'the release and settings',
        BOTH,
        'Deploying v0.15.0 and settings v0.4.0 to Infradev'
      ]
    ])(
      'is headed with what it changes: %s (06, 14)',
      (_name, platform, heading) => {
        const page = build(platformOperation({ platform }))

        expect(page.heading).toBe(heading)
        expect(page.pageTitle).toBe(`${heading} - Admin`)
      }
    )

    test(
      'is a Deployed panel naming the settings, with a capital letter, ' +
        'and the Settings and Previous settings rows, each by tag with no ' +
        'commit (07, AC16)',
      () => {
        const page = build(deployedOperation({ platform: SETTINGS_ONLY }))

        expect(page).toMatchObject({
          result: 'deployed',
          heading: 'Settings v0.4.0 deployed to Infradev',
          pageTitle: 'Settings v0.4.0 deployed to Infradev - Admin',
          panelTitle: 'Settings v0.4.0 deployed',
          panelText: 'to Infradev'
        })
        expect(page.rows.slice(0, 4)).toEqual([
          { key: 'Release', value: 'v0.14.0' },
          { key: 'Previous release', value: 'v0.14.0' },
          { key: 'Settings', value: 'v0.4.0' },
          { key: 'Previous settings', value: 'v0.3.0' }
        ])
        expect(JSON.stringify(page)).not.toContain('b'.repeat(40))
      }
    )

    test(
      'shows a tag longer than seven characters in full in the Settings ' +
        'rows (the old short ID cut it)',
      () => {
        const page = build(
          deployedOperation({
            platform: {
              release: 'v0.14.0',
              previousRelease: 'v0.14.0',
              order: 'in-order',
              reason: null,
              settings: 'v0.12.10',
              settingsSha: 'b'.repeat(40),
              previousSettings: 'v0.12.9'
            }
          })
        )

        expect(page.heading).toBe('Settings v0.12.10 deployed to Infradev')
        expect(page.rows.slice(2, 4)).toEqual([
          { key: 'Settings', value: 'v0.12.10' },
          { key: 'Previous settings', value: 'v0.12.9' }
        ])
      }
    )

    test(
      'names the release and the settings, without a capital, when both ' +
        'changed (15)',
      () => {
        const page = build(deployedOperation({ platform: BOTH }))

        expect(page.heading).toBe(
          'v0.15.0 and settings v0.4.0 deployed to Infradev'
        )
        expect(page.panelTitle).toBe('v0.15.0 and settings v0.4.0 deployed')
      }
    )

    test(
      'leaves out Previous settings when the pin it replaced named none, ' +
        'and gives no advice to deploy them (P7a decision 1a, R1-12)',
      () => {
        const page = build(
          deployedOperation({
            platform: { ...BOTH, previousSettings: null }
          })
        )

        expect(page.rows.map(({ key }) => key)).toEqual([
          'Release',
          'Previous release',
          'Settings',
          'Asked for',
          'Finished',
          'Run report'
        ])
        expect(page).not.toHaveProperty('lead')
        expect(JSON.stringify(page)).not.toMatch(
          /deploy (the )?previous|put (it|them) back/i
        )
      }
    )

    test(
      'gives no advice to deploy the previous settings when they are ' +
        'named either',
      () => {
        const page = build(deployedOperation({ platform: SETTINGS_ONLY }))

        expect(page).not.toHaveProperty('lead')
        expect(page.actionText).toBeNull()
        expect(page.rows.map(({ value }) => value ?? '').join(' ')).not.toMatch(
          /choose|roll back|put (it|them) back|deploy (the )?previous/i
        )
      }
    )

    test(
      'keeps the Order and Reason rows after the settings for an earlier ' +
        'release deployed with settings',
      () => {
        const page = build(
          deployedOperation({
            platform: {
              ...BOTH,
              release: 'v0.13.2',
              previousRelease: 'v0.14.0',
              order: 'rollback',
              reason: 'v0.14.0 broke the queue.'
            }
          })
        )

        expect(page.rows.map(({ key }) => key)).toEqual([
          'Release',
          'Previous release',
          'Settings',
          'Previous settings',
          'Order',
          'Reason',
          'Asked for',
          'Finished',
          'Run report'
        ])
      }
    )

    test(
      'says what a later pin applied, release and settings, and what to ' +
        'choose, when settings were replaced before they were deployed ' +
        '(24, AC18)',
      () => {
        const page = build(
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

        expect(page).toMatchObject({
          result: 'replaced',
          heading: 'Settings v0.4.0 was replaced before it was deployed',
          pageTitle:
            'Settings v0.4.0 was replaced before it was deployed - Admin',
          lead:
            'A later change to Infradev’s pin was applied instead, so ' +
            'Infradev runs v0.14.0 with settings v0.5.0 now. Choose a ' +
            'release and settings to deploy settings v0.4.0 again.'
        })
        expect(page).not.toHaveProperty('panelTitle')
      }
    )

    test('leaves out "with settings …" when the pin applied names none', () => {
      const page = build(
        deployedOperation({
          platform: {
            ...BOTH,
            applied: { release: 'v0.16.0', settings: null, settingsSha: null },
            replaced: true
          }
        })
      )

      expect(page.lead).toBe(
        'A later change to Infradev’s pin was applied instead, so ' +
          'Infradev runs v0.16.0 now. Choose a release and settings to ' +
          'deploy v0.15.0 and settings v0.4.0 again.'
      )
    })

    test(
      'claims neither, and says it could not check the release and ' +
        'settings, when the pin applied could not be read (07, 15)',
      () => {
        const page = build(
          deployedOperation({
            platform: { ...SETTINGS_ONLY, applied: null, replaced: false }
          })
        )

        expect(page).toMatchObject({
          result: 'unchecked',
          heading: 'Deployment of settings v0.4.0 to Infradev',
          lead:
            'We could not check which release and settings Infradev ' +
            'applied. Its card on the Platform deployments tab shows the ' +
            'release and settings it runs.'
        })
        expect(page).not.toHaveProperty('panelTitle')
      }
    )

    test(
      'uses "were" for a title that names the release and settings ' +
        'together, and "was" for one of them (BR4-2)',
      () => {
        const titles = (platform) => ({
          failed: build(
            failed('checks-failed', { platform: { ...platform, reason: null } })
          ).heading,
          replaced: build(
            deployedOperation({
              platform: {
                ...platform,
                applied: {
                  release: 'v0.16.0',
                  settings: 'v0.5.0',
                  settingsSha: 'c'.repeat(40)
                },
                replaced: true
              }
            })
          ).heading
        })

        expect(titles(BOTH)).toEqual({
          failed: 'v0.15.0 and settings v0.4.0 were not deployed to Infradev',
          replaced:
            'v0.15.0 and settings v0.4.0 were replaced before they ' +
            'were deployed'
        })
        expect(titles(SETTINGS_ONLY)).toEqual({
          failed: 'Settings v0.4.0 was not deployed to Infradev',
          replaced: 'Settings v0.4.0 was replaced before it was deployed'
        })
        expect(
          titles({ ...BOTH, settings: CURRENT, previousSettings: CURRENT })
        ).toEqual({
          failed: 'v0.15.0 was not deployed to Infradev',
          replaced: 'v0.15.0 was replaced before it was deployed'
        })
      }
    )

    test(
      'names the settings in a failure, with a capital where the ' +
        'sentence starts',
      () => {
        const page = build(
          failed('checks-failed', {
            platform: { ...SETTINGS_ONLY, reason: null }
          })
        )

        expect(page.heading).toBe(
          'Settings v0.4.0 was not deployed to Infradev'
        )
        expect(page.lead).toBe('Nothing changed in Infradev.')

        const apply = build(
          failed('deploy-failed', { platform: { ...BOTH, reason: null } })
        )

        expect(apply.lead).toContain(
          'Infradev may now be partly on v0.15.0 and settings v0.4.0.'
        )
      }
    )
  }
)

describe('buildOperationPage: failed', () => {
  test(
    'a checks refusal says nothing changed and offers Choose another ' +
      'release only, no Try again (08, AC7a)',
    () => {
      const page = build(failed('checks-failed'), { runsNow: 'v0.14.0' })

      expect(page).toMatchObject({
        phase: 'failed',
        kind: 'checks',
        inProgress: false,
        heading: 'v0.15.0 was not deployed to Infradev',
        pageTitle: 'v0.15.0 was not deployed to Infradev - Admin',
        lead: 'Nothing changed in Infradev. It still runs v0.14.0.',
        retry: null,
        chooseUrl: '/admin/platform/infradev/deploy',
        actionText: null
      })
      expect(page.failure).toEqual({
        reason: 'The plan would remove resources this release may not remove.',
        runUrl:
          'https://github.com/DEFRA/ai-platform-deployments/actions/runs/8',
        reference: 'AIP-9C2D1'
      })
      expect(page.steps.map(({ state }) => state)).toEqual([
        'done',
        'failed',
        'waiting',
        'waiting',
        'waiting'
      ])
    }
  )

  test(
    'a checks refusal says only that nothing changed where what the ' +
      'environment runs is not known, whatever pin it carries (P2-F1)',
    () => {
      const page = build(failed('checks-failed'))

      expect(page.lead).toBe('Nothing changed in Infradev.')
    }
  )

  test(
    'a checks refusal names what the environment runs, not the pin the ' +
      'operation replaced (P2-F1)',
    () => {
      const page = build(
        failed('checks-failed', {
          platform: {
            release: 'v0.16.0',
            previousRelease: 'v0.15.0',
            order: 'in-order',
            reason: null
          }
        }),
        { runsNow: 'v0.14.0' }
      )

      expect(page.lead).toBe(
        'Nothing changed in Infradev. It still runs v0.14.0.'
      )
    }
  )

  test(
    'never offers Try again for a checks refusal, even if the backend ' +
      'said it could be retried',
    () => {
      expect(
        build(failed('checks-failed', { retryable: true })).retry
      ).toBeNull()
    }
  )

  test(
    'a stale pin says the release changed after the choice, that ' +
      'nothing changed, and offers Choose another release only (AC6)',
    () => {
      const page = build(failed('stale-revision'))

      expect(page).toMatchObject({
        phase: 'failed',
        kind: 'stale',
        heading: 'v0.15.0 was not deployed to Infradev',
        lead:
          'Infradev’s release changed after you chose v0.15.0, so this ' +
          'deployment was not made. Nothing changed in Infradev.',
        retry: null
      })
    }
  )

  describe(
    'when the deployment changes settings, page 08 uses the words of ' +
      'design F (BR3-F2-2)',
    () => {
      const SETTINGS_ONLY = {
        release: 'v0.14.0',
        previousRelease: 'v0.14.0',
        order: 'in-order',
        reason: null,
        settings: 'v0.4.0',
        settingsSha: 'b'.repeat(40),
        previousSettings: 'v0.3.0'
      }
      const BOTH = { ...SETTINGS_ONLY, release: 'v0.15.0' }
      // The release changes and the settings stay the pin's: P7a's words.
      const RELEASE_ONLY = {
        ...BOTH,
        settings: 'v0.3.0',
        previousSettings: 'v0.3.0'
      }

      test.each([
        [
          'settings alone',
          SETTINGS_ONLY,
          'Infradev’s release or settings changed after you chose ' +
            'settings v0.4.0, so this deployment was not made. Nothing ' +
            'changed in Infradev.',
          'Choose a release and settings'
        ],
        [
          'the release and settings',
          BOTH,
          'Infradev’s release or settings changed after you chose ' +
            'v0.15.0 and settings v0.4.0, so this deployment was not ' +
            'made. Nothing changed in Infradev.',
          'Choose a release and settings'
        ],
        [
          'the release alone, the settings unchanged',
          RELEASE_ONLY,
          'Infradev’s release changed after you chose v0.15.0, so this ' +
            'deployment was not made. Nothing changed in Infradev.',
          'Choose another release'
        ]
      ])(
        'a pin that moved, for %s, says what changed and offers the ' +
          'right choice',
        (_name, platform, lead, chooseText) => {
          const page = build(failed('stale-revision', { platform }))

          expect(page.lead).toBe(lead)
          expect(page.chooseText).toBe(chooseText)
          expect(page.retry).toBeNull()
        }
      )

      test.each([
        [
          'settings alone',
          SETTINGS_ONLY,
          'Try again, or choose a release and settings, such as ' +
            'v0.14.0, to put it back.',
          'Choose a release and settings, such as v0.14.0, to put it back.',
          'Try again to carry on from where it stopped, or choose a ' +
            'release and settings.',
          'Choose a release and settings.'
        ],
        [
          'the release and settings',
          BOTH,
          'Try again, or choose a release and settings, such as ' +
            'v0.14.0, to put it back.',
          'Choose a release and settings, such as v0.14.0, to put it back.',
          'Try again to carry on from where it stopped, or choose a ' +
            'release and settings.',
          'Choose a release and settings.'
        ],
        [
          'the release alone',
          RELEASE_ONLY,
          'Try again, or choose another release, such as v0.14.0, to ' +
            'put it back.',
          'Choose another release, such as v0.14.0, to put it back.',
          'Try again to carry on from where it stopped, or choose ' +
            'another release.',
          'Choose another release.'
        ]
      ])(
        'what to do next, for %s, names the release and settings ' +
          'together where both can be chosen',
        (
          _name,
          platform,
          retryApply,
          noRetryApply,
          retryTimeout,
          noRetryTimeout
        ) => {
          const apply = (retryable) =>
            build(failed('deploy-failed', { platform, retryable }), {
              runsNow: 'v0.14.0'
            })
          const timeout = (retryable) =>
            build(failed('timed-out', { platform, retryable }))

          expect(apply(true).actionText).toBe(retryApply)
          expect(apply(false).actionText).toBe(noRetryApply)
          expect(timeout(true).actionText).toBe(retryTimeout)
          expect(timeout(false).actionText).toBe(noRetryTimeout)
        }
      )
    }
  )

  test(
    'a failed apply says it may be partly done, in the words the user ' +
      'chose (08b, AC7b, Q3 A)',
    () => {
      const page = build(failed('deploy-failed'), { runsNow: 'v0.14.0' })

      expect(page).toMatchObject({
        phase: 'failed',
        kind: 'apply',
        heading: 'v0.15.0 was not deployed to Infradev',
        lead:
          'Infradev may now be partly on v0.15.0. The apply may have ' +
          'changed some resources before it stopped. View the run to see ' +
          'what changed.',
        actionText:
          'Try again, or choose another release, such as v0.14.0, to ' +
          'put it back.',
        retry: {
          url: '/admin/platform/operations/op-platform-1/retry',
          text: 'Try again'
        }
      })
    }
  )

  test(
    'a failed apply names what the environment runs to put it back, ' +
      'not the pin the operation replaced (P2-F1)',
    () => {
      const page = build(
        failed('deploy-failed', {
          platform: {
            release: 'v0.16.0',
            previousRelease: 'v0.15.0',
            order: 'in-order',
            reason: null
          }
        }),
        { runsNow: 'v0.14.0' }
      )

      expect(page.actionText).toBe(
        'Try again, or choose another release, such as v0.14.0, to put it back.'
      )
    }
  )

  test(
    'a failed apply does not name a release to put it back to where ' +
      'what the environment runs is not known, whatever pin it carries ' +
      '(P2-F1)',
    () => {
      const page = build(failed('deploy-failed'))

      expect(page.actionText).toBe('Try again, or choose another release.')
    }
  )

  test(
    'a failed apply offers no Try again when the backend says it ' +
      'cannot be retried',
    () => {
      const page = build(failed('deploy-failed', { retryable: false }), {
        runsNow: 'v0.14.0'
      })

      expect(page.retry).toBeNull()
      expect(page.actionText).toBe(
        'Choose another release, such as v0.14.0, to put it back.'
      )
    }
  )

  test(
    'a timed-out deployment the backend says cannot be retried offers ' +
      'Choose another release only',
    () => {
      const page = build(failed('timed-out', { retryable: false }))

      expect(page.retry).toBeNull()
      expect(page.actionText).toBe('Choose another release.')
    }
  )

  test(
    'a timed-out deployment shows its reference and offers Try again ' +
      'to resume it (AC7c)',
    () => {
      const page = build(failed('timed-out'))

      expect(page).toMatchObject({
        phase: 'failed',
        kind: 'timed-out',
        heading: 'v0.15.0 did not finish deploying to Infradev',
        pageTitle: 'v0.15.0 did not finish deploying to Infradev - Admin',
        lead:
          'We stopped waiting for this deployment to finish, so we ' +
          'cannot say whether Infradev is on v0.15.0. View the run to ' +
          'see what changed.',
        actionText:
          'Try again to carry on from where it stopped, or choose ' +
          'another release.',
        retry: {
          url: '/admin/platform/operations/op-platform-1/retry',
          text: 'Try again'
        }
      })
    }
  )

  test(
    'a timed-out deployment with no reason from the backend says it ' +
      'did not finish in time',
    () => {
      const response = failed('timed-out')

      response.operation.failure.reason = null

      expect(build(response).failure.reason).toBe(
        'It did not finish in the time allowed.'
      )
    }
  )

  test(
    'a failure of another kind is shown with its reason and offers ' +
      'Choose another release only',
    () => {
      const response = failed('something-new')

      response.operation.retryable = true

      const page = build(response)

      expect(page).toMatchObject({
        phase: 'failed',
        kind: 'other',
        heading: 'v0.15.0 did not finish deploying to Infradev',
        lead: 'This deployment did not go through. Read why below.',
        retry: null
      })
    }
  )

  test(
    'a failed step with no failure from the backend is still a ' +
      'failure, shown without a reason',
    () => {
      const page = build(
        platformOperation({
          state: 'deploy-failed',
          steps: steps(['done', 'done', 'failed', 'todo', 'todo']),
          failure: null
        })
      )

      expect(page.phase).toBe('failed')
      expect(page.kind).toBe('other')
      expect(page.failure).toBeNull()
    }
  )

  test(
    'shows no run when the failure ' + 'names an address that is not https',
    () => {
      const response = failed('deploy-failed')

      response.operation.failure.runUrl = 'http://example.test/run'

      expect(build(response).failure.runUrl).toBeNull()
    }
  )
})

describe('whether a change needs an environment in its words', () => {
  test.each([
    ['a refused check', failed('checks-failed')],
    ['a failed apply', failed('deploy-failed')],
    [
      'an out of order deployment in progress',
      platformOperation({
        platform: {
          release: 'v0.15.0',
          previousRelease: 'v0.13.2',
          order: 'out-of-order',
          reason: 'A fix is needed.'
        }
      })
    ]
  ])('is true for %s, whose words name an environment', (_name, response) => {
    expect(needsEnvironment(response.operation)).toBe(true)
  })

  test.each([
    ['a deployment in order in progress', platformOperation()],
    ['a deployment in order that is done', deployedOperation()],
    ['a pin that moved', failed('stale-revision')],
    ['a timed-out deployment', failed('timed-out')],
    ['a failure of another kind', failed('something-new')]
  ])('is false for %s, whose words name none', (_name, response) => {
    expect(needsEnvironment(response.operation)).toBe(false)
  })
})
