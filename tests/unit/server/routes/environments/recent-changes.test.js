import { buildStatusChangeRows } from
  '../../../../../src/server/routes/environments/recent-changes.js'

describe('building the status change rows', () => {
  test(
    'says a disable and an enable in the platform team’s words, with ' +
      'no reason and no name',
    () => {
      const rows = buildStatusChangeRows([
        {
          change: 'disabled',
          environments: ['infradev', 'qa'],
          at: '2026-11-16T10:00:00.000Z'
        },
        {
          change: 'enabled',
          environments: [],
          at: '2026-11-15T09:00:00.000Z'
        }
      ])

      expect(rows).toEqual([
        {
          createdAt: '2026-11-16T10:00:00.000Z',
          change: 'Team disabled by the platform team',
          environmentName: 'Development and Test'
        },
        {
          createdAt: '2026-11-15T09:00:00.000Z',
          change: 'Team enabled by the platform team',
          environmentName: null
        }
      ])
      expect(JSON.stringify(rows)).not.toMatch(/reason|@/)
    }
  )

  test('names three environments in a list', () => {
    const [row] = buildStatusChangeRows([
      {
        change: 'disabled',
        environments: ['infradev', 'qa', 'prod'],
        at: '2026-11-16T10:00:00.000Z'
      }
    ])

    expect(row.environmentName).toBe('Development, Test and Production')
  })

  test(
    'reads a change with no environment list as none, and leaves out a ' +
      'change it has no words for',
    () => {
      const rows = buildStatusChangeRows([
        { change: 'disabled', at: '2026-11-16T10:00:00.000Z' },
        { change: 'archived', at: '2026-11-16T10:01:00.000Z' }
      ])

      expect(rows).toHaveLength(1)
      expect(rows[0].environmentName).toBeNull()
    }
  )
})
