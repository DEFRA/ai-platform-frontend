import { config } from '../../../../../src/config/config.js'
import {
  buildCards,
  buildChangesInProgress,
  buildRecentRows
} from '../../../../../src/server/routes/admin/platform-view.js'
import { steps } from '../../../../fixtures/environments-helpers.js'
import {
  CURRENT_SETTINGS,
  NEWER_SETTINGS,
  platformChange,
  platformEnvironment
} from '../../../../fixtures/platform-helpers.js'

const NOW = new Date('2026-11-26T12:00:00.000Z')

describe('the platform cards', () => {
  const configured = config.get('teamEnvironments')

  beforeEach(() => {
    config.set('teamEnvironments', ['infradev', 'qa'])
  })

  afterAll(() => {
    config.set('teamEnvironments', configured)
  })

  test(
    'has a card for each of the four environments in the order a ' +
      'release moves through them',
    () => {
      const cards = buildCards([platformEnvironment()], { now: NOW })

      expect(
        cards.map(({ code, name, displayName }) => [code, name, displayName])
      ).toEqual([
        ['infradev', 'Infradev', 'Development'],
        ['qa', 'QA', 'Test'],
        ['preprod', 'PREPROD', 'Pre-production'],
        ['prod', 'PROD', 'Production']
      ])
    }
  )

  test(
    'offers Deploy where the backend lists the environment, with a row ' +
      'for the release pin: the version it runs, and one Deployed row ' +
      'for when',
    () => {
      const [card] = buildCards([platformEnvironment()], { now: NOW })

      expect(card).toMatchObject({
        available: true,
        tag: { text: 'Available', tagClass: 'govuk-tag--green' },
        deployLocked: false,
        deployUrl: '/admin/platform/infradev/deploy',
        note: null
      })
      expect(card.rows).toEqual([
        { key: 'Release', value: 'v0.14.0' },
        { key: 'Settings', value: 'Not known yet' },
        { key: 'Deployed', value: '19 November', testId: 'deployed-when' }
      ])
    }
  )

  test(
    'adds a row for the settings pin beside the release: the tag of ' +
      'the settings release it last applied, with the one Deployed row ' +
      'after both (AC16)',
    () => {
      const [card] = buildCards(
        [
          platformEnvironment({
            runs: {
              release: 'v0.14.0',
              settings: { tag: CURRENT_SETTINGS, sha: 'a'.repeat(40) },
              deployedAt: '2026-11-19T10:00:00.000Z'
            }
          })
        ],
        { now: NOW }
      )

      expect(card.rows).toEqual([
        { key: 'Release', value: 'v0.14.0' },
        { key: 'Settings', value: 'v0.3.0' },
        { key: 'Deployed', value: '19 November', testId: 'deployed-when' }
      ])
    }
  )

  test(
    'says the date once, in a Deployed row, and not under the release ' +
      'or the settings: one platform apply applies both',
    () => {
      const [card] = buildCards(
        [
          platformEnvironment({
            runs: {
              release: 'v0.14.0',
              settings: { tag: CURRENT_SETTINGS, sha: 'a'.repeat(40) },
              deployedAt: '2026-11-26T10:30:00.000Z'
            }
          })
        ],
        { now: NOW }
      )

      expect(card.rows.map(({ key, value }) => [key, value])).toEqual([
        ['Release', 'v0.14.0'],
        ['Settings', 'v0.3.0'],
        ['Deployed', 'today at 10:30']
      ])
      expect(card.rows.filter((row) => 'deployed' in row)).toEqual([])
    }
  )

  test(
    'has no Deployed row when the ' + 'backend gives no time for the apply',
    () => {
      const [card] = buildCards(
        [
          platformEnvironment({
            runs: {
              release: 'v0.14.0',
              settings: { tag: CURRENT_SETTINGS, sha: 'a'.repeat(40) },
              deployedAt: null
            }
          })
        ],
        { now: NOW }
      )

      expect(card.rows).toEqual([
        { key: 'Release', value: 'v0.14.0' },
        { key: 'Settings', value: 'v0.3.0' }
      ])
    }
  )

  test(
    'has no Deployed row, and says Not known yet for both, when ' +
      'nothing has been applied',
    () => {
      const [card] = buildCards(
        [platformEnvironment({ runs: { release: null, deployedAt: null } })],
        { now: NOW }
      )

      expect(card.rows).toEqual([
        { key: 'Release', value: 'Not known yet' },
        { key: 'Settings', value: 'Not known yet' }
      ])
    }
  )

  test(
    'says the settings are not known when the backend gives none, and ' +
      'keeps the release and the one Deployed row',
    () => {
      const [card] = buildCards(
        [
          platformEnvironment({
            runs: {
              release: 'v0.14.0',
              settings: null,
              deployedAt: '2026-11-19T10:00:00.000Z'
            }
          })
        ],
        { now: NOW }
      )

      expect(card.rows).toEqual([
        { key: 'Release', value: 'v0.14.0' },
        { key: 'Settings', value: 'Not known yet' },
        { key: 'Deployed', value: '19 November', testId: 'deployed-when' }
      ])
    }
  )

  test(
    'says Not available yet, with no action, for an environment the ' +
      'backend does not list',
    () => {
      const [, qa] = buildCards([platformEnvironment()], { now: NOW })

      expect(qa).toEqual({
        code: 'qa',
        name: 'QA',
        displayName: 'Test',
        available: false,
        tag: { text: 'Not available yet', tagClass: 'govuk-tag--grey' },
        message:
          'You cannot deploy to QA yet. It is added here when the ' +
          'environment is ready.'
      })
    }
  )

  test(
    'adds an environment the backend ' + 'lists with no code change (AC11)',
    () => {
      const cards = buildCards(
        [platformEnvironment(), platformEnvironment({ name: 'qa' })],
        { now: NOW }
      )

      expect(cards.map(({ available }) => available)).toEqual([
        true,
        true,
        false,
        false
      ])
    }
  )

  test(
    'locks Deploy, and says why, while a deployment is open, naming ' +
      'what is deploying',
    () => {
      const [card, qa] = buildCards(
        [
          platformEnvironment({
            openOperation: {
              id: 'op-1',
              release: 'v0.15.0',
              order: 'in-order',
              state: 'deploying'
            }
          }),
          platformEnvironment({ name: 'qa' })
        ],
        { now: NOW }
      )

      expect(card.tag).toEqual({
        text: 'Deploying',
        tagClass: 'govuk-tag--yellow'
      })
      expect(card.deployLocked).toBe(true)
      expect(card.deployUrl).toBeNull()
      expect(card.note).toBe(
        'v0.15.0 is deploying. You can deploy again when it finishes.'
      )
      expect(card.rows).toEqual([
        { key: 'Release', value: 'v0.14.0' },
        { key: 'Settings', value: 'Not known yet' },
        { key: 'Deployed', value: '19 November', testId: 'deployed-when' }
      ])
      expect(qa.deployLocked).toBe(false)
    }
  )

  test.each([
    [
      'settings alone',
      {
        release: 'v0.14.0',
        previousRelease: 'v0.14.0',
        settings: NEWER_SETTINGS,
        previousSettings: CURRENT_SETTINGS
      },
      'Deploying settings v0.4.0. You can deploy again when it finishes.'
    ],
    [
      'the release and settings',
      {
        release: 'v0.15.0',
        previousRelease: 'v0.14.0',
        settings: NEWER_SETTINGS,
        previousSettings: CURRENT_SETTINGS
      },
      'Deploying v0.15.0 and settings v0.4.0. You can deploy again ' +
        'when it finishes.'
    ],
    [
      'the release alone, the settings unchanged',
      {
        release: 'v0.15.0',
        previousRelease: 'v0.14.0',
        settings: CURRENT_SETTINGS,
        previousSettings: CURRENT_SETTINGS
      },
      'v0.15.0 is deploying. You can deploy again when it finishes.'
    ]
  ])(
    'names %s when a deployment is open, read from the open operation alone',
    (_name, change, note) => {
      const [card] = buildCards(
        [
          platformEnvironment({
            openOperation: {
              id: 'op-1',
              order: 'in-order',
              state: 'deploying',
              ...change
            }
          })
        ],
        {
          now: NOW,
          // Another change in progress with the same id is not read: the
          // card does not join on the list of changes (D24).
          inProgress: [
            platformChange({
              id: 'op-1',
              release: 'v0.99.0',
              previousRelease: 'v0.98.0',
              settings: 'v9.9.9',
              previousSettings: 'v9.9.8'
            })
          ]
        }
      )

      expect(card.note).toBe(note)
    }
  )

  test(
    'names the release alone when the open operation names no settings ' +
      '(a deployment from before settings were pinned)',
    () => {
      const [card] = buildCards(
        [
          platformEnvironment({
            openOperation: {
              id: 'op-1',
              release: 'v0.15.0',
              order: 'in-order',
              state: 'deploying'
            }
          })
        ],
        { now: NOW }
      )

      expect(card.note).toBe(
        'v0.15.0 is deploying. You can deploy again when it finishes.'
      )
    }
  )

  test(
    'says so, and gives no date, when the release the environment runs ' +
      'is not known',
    () => {
      const [card] = buildCards([platformEnvironment({ runs: null })], {
        now: NOW
      })

      expect(card.rows).toEqual([
        { key: 'Release', value: 'Not known yet' },
        { key: 'Settings', value: 'Not known yet' }
      ])
    }
  )

  test(
    'has a card with Deploy for a platform environment the teams do ' +
      'not use: a platform `dev` while teams use infradev ' +
      '(PRRT_kwDOUdSeX86-NTdV)',
    () => {
      const cards = buildCards(
        [
          platformEnvironment({ name: 'dev' }),
          platformEnvironment({ name: 'qa' })
        ],
        { now: NOW }
      )

      expect(
        cards.map(({ code, available, deployUrl }) => [
          code,
          available,
          deployUrl ?? null
        ])
      ).toEqual([
        ['dev', true, '/admin/platform/dev/deploy'],
        ['qa', true, '/admin/platform/qa/deploy'],
        ['preprod', false, null],
        ['prod', false, null]
      ])
    }
  )

  test(
    'has a card for each of dev and infradev when the backend lists ' +
      'both, in the development place',
    () => {
      const cards = buildCards(
        [
          platformEnvironment({ name: 'infradev' }),
          platformEnvironment({ name: 'dev' })
        ],
        { now: NOW }
      )

      expect(cards.map(({ code, available }) => [code, available])).toEqual([
        ['infradev', true],
        ['dev', true],
        ['qa', false],
        ['preprod', false],
        ['prod', false]
      ])
    }
  )

  test(
    'keeps the place of an environment the backend does not list, as ' +
      'the teams name it, when only the other development code is listed',
    () => {
      config.set('teamEnvironments', ['dev', 'qa'])

      const cards = buildCards([platformEnvironment({ name: 'infradev' })], {
        now: NOW
      })

      expect(cards.map(({ code, available }) => [code, available])).toEqual([
        ['infradev', true],
        ['qa', false],
        ['preprod', false],
        ['prod', false]
      ])
    }
  )

  test('says today, with the time, for a release deployed today', () => {
    const [card] = buildCards(
      [
        platformEnvironment({
          runs: { release: 'v0.14.0', deployedAt: '2026-11-26T09:30:00.000Z' }
        })
      ],
      { now: NOW }
    )

    expect(card.rows).toEqual([
      { key: 'Release', value: 'v0.14.0' },
      { key: 'Settings', value: 'Not known yet' },
      { key: 'Deployed', value: 'today at 09:30', testId: 'deployed-when' }
    ])
  })
})

describe('the changes in progress', () => {
  test(
    'says what is deploying where, who asked, the step it is at and ' +
      'where to follow it',
    () => {
      const operationSteps = steps(['done', 'done', 'current', 'todo', 'todo'])
      const [change] = buildChangesInProgress(
        [platformChange({ state: 'deploying', finishedAt: null })],
        new Map([['op-platform-1', operationSteps]])
      )

      expect(change).toMatchObject({
        heading: 'Deploying v0.15.0 in Infradev',
        askedBy: 'Asked for by Jo Bloggs at 10:00',
        stepText: 'Step 3 of 5',
        href: '/admin/platform/operations/op-platform-1'
      })
      expect(change.steps.map(({ text, state }) => [text, state])).toEqual([
        ['Request received', 'done'],
        ['Checks passed', 'done'],
        ['Deploying', 'current'],
        ['Deployed', 'waiting'],
        ['Ready to use', 'waiting']
      ])
    }
  )

  test('shows the change without steps when they could not be read', () => {
    const [change] = buildChangesInProgress([platformChange()], new Map())

    expect(change.steps).toEqual([])
    expect(change.stepText).toBeNull()
  })

  test.each([
    ['release', 'Pinned by a release at 10:00'],
    ['break-glass', 'Break-glass at 10:00']
  ])(
    'names a change from %s by the same words as Recent changes, not ' +
      'as asked for by a person, and has no page to follow it on',
    (source, askedBy) => {
      const [change] = buildChangesInProgress(
        [
          platformChange({
            source,
            requestedByName: null,
            state: 'deploying',
            finishedAt: null
          })
        ],
        new Map()
      )

      expect(change.askedBy).toBe(askedBy)
      expect(change.href).toBeNull()
      expect(change.heading).toBe('Deploying v0.15.0 in Infradev')
    }
  )

  test(
    'names what is deploying in the words of the design when the ' +
      'settings change: Deploying {what} in {Environment} (design F ' +
      'Words)',
    () => {
      const headings = buildChangesInProgress(
        [
          platformChange({
            release: 'v0.14.0',
            previousRelease: 'v0.14.0',
            settings: NEWER_SETTINGS,
            previousSettings: CURRENT_SETTINGS
          }),
          platformChange({
            release: 'v0.15.0',
            previousRelease: 'v0.14.0',
            settings: NEWER_SETTINGS,
            previousSettings: CURRENT_SETTINGS
          }),
          platformChange({
            release: 'v0.15.0',
            previousRelease: 'v0.14.0',
            settings: CURRENT_SETTINGS,
            previousSettings: CURRENT_SETTINGS
          })
        ],
        new Map()
      ).map(({ heading }) => heading)

      expect(headings).toEqual([
        'Deploying settings v0.4.0 in Infradev',
        'Deploying v0.15.0 and settings v0.4.0 in Infradev',
        'Deploying v0.15.0 in Infradev'
      ])
    }
  )

  test(
    'names a pin a settings merge wrote as pinned by a settings ' +
      'change, not by a release',
    () => {
      const [change] = buildChangesInProgress(
        [
          platformChange({
            source: 'release',
            requestedByName: null,
            release: 'v0.14.0',
            previousRelease: 'v0.14.0',
            settings: NEWER_SETTINGS,
            previousSettings: CURRENT_SETTINGS,
            state: 'deploying',
            finishedAt: null
          })
        ],
        new Map()
      )

      expect(change.askedBy).toBe('Pinned by a settings change at 10:00')
      expect(change.href).toBeNull()
    }
  )

  test('says the source without a time when the change has none', () => {
    const [change] = buildChangesInProgress(
      [
        platformChange({
          source: 'release',
          requestedByName: null,
          createdAt: null
        })
      ],
      new Map()
    )

    expect(change.askedBy).toBe('Pinned by a release')
  })

  test(
    'keeps the link to the portal page ' + 'for a change the portal started',
    () => {
      const [change] = buildChangesInProgress([platformChange()], new Map())

      expect(change.href).toBe('/admin/platform/operations/op-platform-1')
    }
  )

  test('names PREPROD and PROD in capitals', () => {
    const [change] = buildChangesInProgress(
      [platformChange({ environment: 'preprod' })],
      new Map()
    )

    expect(change.heading).toBe('Deploying v0.15.0 in PREPROD')
  })
})

describe('the recent changes', () => {
  test(
    'says when, what and how it went, ' + 'newest as the backend gives them',
    () => {
      const rows = buildRecentRows(
        [
          platformChange(),
          platformChange({
            id: 'op-2',
            environment: 'qa',
            release: 'v0.13.2',
            createdAt: '2026-11-26T09:00:00.000Z'
          })
        ],
        { now: NOW }
      )

      expect(rows).toEqual([
        {
          id: 'op-platform-1',
          createdAt: '2026-11-19T10:00:00.000Z',
          when: '19 November',
          change: 'Deploy v0.15.0',
          environmentName: 'Infradev',
          result: { text: 'Done', tagClass: 'govuk-tag--green' },
          failure: null
        },
        expect.objectContaining({
          id: 'op-2',
          when: 'Today at 09:00',
          environmentName: 'QA'
        })
      ])
    }
  )

  test.each([
    ['active', 'Done', 'govuk-tag--green'],
    ['deployed', 'Done', 'govuk-tag--green'],
    ['checks-failed', 'Failed', 'govuk-tag--red'],
    ['deploy-failed', 'Failed', 'govuk-tag--red'],
    ['timed-out', 'Failed', 'govuk-tag--red'],
    ['deploying', 'In progress', 'govuk-tag--yellow']
  ])('shows a change in state %s as %s', (state, text, tagClass) => {
    const [row] = buildRecentRows([platformChange({ state })], { now: NOW })

    expect(row.result).toEqual({ text, tagClass })
  })

  test.each(['committed', 'deployed', 'deploying'])(
    'shows a break-glass change, whatever its state (%s), as ' +
      'Committed in a grey tag: the portal does not follow its apply ' +
      '(P2-F10)',
    (state) => {
      const [row] = buildRecentRows(
        [platformChange({ source: 'break-glass', state })],
        { now: NOW }
      )

      expect(row.result).toEqual({
        text: 'Committed',
        tagClass: 'govuk-tag--grey'
      })
    }
  )

  test(
    'still shows a change a release pinned as Done when it is deployed ' +
      '(P2-F10)',
    () => {
      const [row] = buildRecentRows(
        [platformChange({ source: 'release', state: 'deployed' })],
        { now: NOW }
      )

      expect(row.result).toEqual({ text: 'Done', tagClass: 'govuk-tag--green' })
    }
  )

  test(
    'says in words when a deployment was a rollback, out of order, or ' +
      'not made in the portal',
    () => {
      const changes = [
        platformChange({ order: 'rollback' }),
        platformChange({ order: 'out-of-order' }),
        platformChange({ source: 'release' }),
        platformChange({ source: 'break-glass', order: 'rollback' }),
        platformChange({
          settings: CURRENT_SETTINGS,
          previousSettings: NEWER_SETTINGS,
          settingsOrder: 'rollback',
          source: 'break-glass'
        })
      ]

      expect(
        buildRecentRows(changes, { now: NOW }).map(({ change }) => change)
      ).toEqual([
        'Deploy v0.15.0 (rollback)',
        'Deploy v0.15.0 (out of order)',
        'Deploy v0.15.0 (pinned by a release)',
        'Deploy v0.15.0 (rollback, break-glass)',
        'Deploy v0.15.0 and settings v0.3.0 (settings rollback, break-glass)'
      ])
    }
  )

  test(
    'says "Deploy {what}" for a change of settings, alone or with a ' +
      'release, and notes a settings merge’s pin (design F Words)',
    () => {
      const settings = {
        settings: NEWER_SETTINGS,
        previousSettings: CURRENT_SETTINGS
      }
      const changes = [
        platformChange({
          release: 'v0.14.0',
          previousRelease: 'v0.14.0',
          ...settings
        }),
        platformChange({
          release: 'v0.15.0',
          previousRelease: 'v0.14.0',
          ...settings
        }),
        platformChange({
          release: 'v0.15.0',
          previousRelease: 'v0.14.0',
          settings: CURRENT_SETTINGS,
          previousSettings: CURRENT_SETTINGS
        }),
        platformChange({
          source: 'release',
          release: 'v0.14.0',
          previousRelease: 'v0.14.0',
          ...settings
        }),
        platformChange({
          source: 'release',
          release: 'v0.15.0',
          previousRelease: 'v0.14.0',
          ...settings
        })
      ]

      expect(
        buildRecentRows(changes, { now: NOW }).map(({ change }) => change)
      ).toEqual([
        'Deploy settings v0.4.0',
        'Deploy v0.15.0 and settings v0.4.0',
        'Deploy v0.15.0',
        'Deploy settings v0.4.0 (pinned by a settings change)',
        'Deploy v0.15.0 and settings v0.4.0 (pinned by a release)'
      ])
    }
  )

  test('has no rows when there are no changes', () => {
    expect(buildRecentRows([], { now: NOW })).toEqual([])
  })
})
