import { buildOverviewTab, buildRecentItems } from
  '../../../../../src/server/routes/teams/overview-tab.js'

const NOW = new Date('2026-12-15T12:00:00.000Z')
const team = { slug: 'flood-risk-team', name: 'Flood Risk Team' }
const modelNames = { 'gpt-4o': 'GPT-4o', 'gpt-4-1-nano': 'GPT-4.1 nano' }

function operation (overrides = {}) {
  return {
    id: 'op-1',
    environment: 'infradev',
    open: false,
    createdAt: '2026-12-15T09:00:00.000Z',
    requestedBy: { name: 'Team Admin' },
    changes: [{ kind: 'model', change: 'add', modelSlug: 'gpt-4o' }],
    steps: [{ status: 'done' }],
    ...overrides
  }
}

describe('building Recent changes', () => {
  const build = (operations, statusChanges = []) =>
    buildRecentItems({ team, operations, statusChanges, modelNames, now: NOW })

  test('names a model added, with its environment and who asked', () => {
    expect(build([operation()])).toEqual([
      {
        date: 'Today',
        text: 'GPT-4o added',
        href: '/teams/flood-risk-team/environments/development',
        context: 'Development, by Team Admin'
      }
    ])
  })

  test('groups the models of one change under one verb', () => {
    const [item] = build([
      operation({
        changes: [
          { kind: 'model', change: 'add', modelSlug: 'gpt-4o' },
          { kind: 'model', change: 'add', modelSlug: 'gpt-4-1-nano' },
          { kind: 'model', change: 'remove', modelSlug: 'gpt-5' }
        ]
      })
    ])

    expect(item.text).toBe(
      'GPT-4o and GPT-4.1 nano added and gpt-5 removed'
    )
  })

  test('names an application connected, changed or removed', () => {
    const titles = ['add', 'change', 'remove'].map(
      (change) =>
        build([
          operation({
            changes: [
              {
                kind: 'federation',
                change,
                application: { name: 'flood-risk-api', host: 'cdp' }
              }
            ]
          })
        ])[0].text
    )

    expect(titles).toEqual([
      'flood-risk-api connected',
      'flood-risk-api changed',
      'flood-risk-api removed'
    ])
  })

  test('says limits changed, and falls back for a change with no words', () => {
    expect(
      build([
        operation({
          changes: [
            {
              kind: 'limits',
              change: 'set',
              limits: { tokensPerMinute: 1000, requestsPerMinute: 60 }
            }
          ]
        })
      ])[0].text
    ).toBe('Limits changed')
    expect(build([operation({ changes: [] })])[0].text).toBe(
      'Environment changed'
    )
    expect(
      build([
        operation({ changes: [{ kind: 'federation', change: 'add' }] })
      ])[0].text
    ).toBe('Applications changed')
  })

  test(
    'leaves "by" out when the list gives no name, and masks an address',
    () => {
      expect(build([operation({ requestedBy: null })])[0].context).toBe(
        'Development'
      )
      const masked = build([
        operation({ requestedBy: { name: 'team.admin@example.gov.uk' } })
      ])

      expect(masked[0].context).toBe(
        'Development, by t*********@example.gov.uk'
      )
    }
  )

  test('says a change failed or is in progress, in words', () => {
    const failed = build([
      operation({ steps: [{ status: 'done' }, { status: 'failed' }] })
    ])
    const inProgress = build([operation({ open: true })])

    expect(failed[0].text).toBe('Deploy GPT-4o')
    expect(failed[0].context).toBe('Development, by Team Admin. Failed')
    expect(inProgress[0].text).toBe('Deploy GPT-4o')
    expect(inProgress[0].context).toBe(
      'Development, by Team Admin. In progress'
    )
  })

  test(
    'says what was requested and "Not applied" for a closed request whose ' +
      'final step did not finish',
    () => {
      const items = build([
        operation({ steps: [{ status: 'done' }, { status: 'waiting' }] })
      ])

      expect(items[0].text).toBe('Deploy GPT-4o')
      expect(items[0].context).toBe('Development, by Team Admin. Not applied')
    }
  )

  test('adds the platform team’s status changes, as text with no link', () => {
    const items = build([], [
      {
        change: 'disabled',
        environments: ['infradev'],
        at: '2026-12-10T10:00:00.000Z'
      }
    ])

    expect(items).toEqual([
      {
        date: 'This week',
        text: 'Team disabled by the platform team',
        context: 'Development'
      }
    ])
    expect(items[0]).not.toHaveProperty('href')
  })

  test(
    'puts operations and status changes in one list, newest first, 10 at ' +
      'most',
    () => {
      const operations = Array.from({ length: 10 }, (_, index) => {
        const day = String(index + 1).padStart(2, '0')

        return operation({
          id: `op-${index}`,
          createdAt: `2026-12-${day}T09:00:00.000Z`
        })
      })
      const items = build(operations, [
        {
          change: 'enabled',
          environments: [],
          at: '2026-12-14T09:00:00.000Z'
        }
      ])

      expect(items).toHaveLength(10)
      expect(items[0].text).toBe('Team enabled by the platform team')
      expect(items.at(-1).date).toBe('2 Dec')
    }
  )

  test('is empty with nothing to show', () => {
    expect(build([])).toEqual([])
  })
})

describe('building the Overview', () => {
  const summaries = [
    {
      environment: 'infradev',
      setUp: true,
      models: {
        count: 1,
        items: [{ id: 'd-1', modelSlug: 'gpt-4o', status: 'active' }]
      },
      clientSecrets: { allowed: true, used: 1, limit: 3 },
      applications: { used: 0, limit: 20 }
    }
  ]

  test('has the Environments table, attention and recent changes', () => {
    const overview = buildOverviewTab({
      team,
      summaries,
      modelNames,
      deployments: [
        {
          _id: 'd-9',
          modelSlug: 'gpt-4-1-nano',
          environment: 'infradev',
          status: 'deploy-failed',
          createdAt: '2026-12-15T08:00:00.000Z'
        }
      ],
      operations: [operation()],
      statusChanges: [],
      now: NOW
    })

    expect(overview.rows[0].ways).toBe('1 client secret')
    expect(overview.hasModels).toBe(true)
    expect(overview.environmentsUrl).toBe('/teams/flood-risk-team/environments')
    expect(overview.attention).toEqual([
      expect.objectContaining({
        text: 'GPT-4.1 nano could not be set up',
        context: 'Development'
      })
    ])
    expect(overview.recent).toHaveLength(1)
  })

  test(
    'leaves attention and recent changes empty when they were not read',
    () => {
      const overview = buildOverviewTab({
        team,
        summaries,
        modelNames,
        deployments: null,
        operations: null,
        statusChanges: null
      })

      expect(overview.attention).toEqual([])
      expect(overview.recent).toEqual([])
      expect(overview.rows).toHaveLength(1)
    }
  )
})
