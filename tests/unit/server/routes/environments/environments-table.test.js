import { config } from '../../../../../src/config/config.js'
import { buildEnvironmentsTable } from
  '../../../../../src/server/routes/environments/environments-table.js'

const team = { slug: 'flood-risk-team', name: 'Flood Risk Team' }
const modelNames = { 'gpt-4o': 'GPT-4o', 'gpt-4-1-nano': 'GPT-4.1 nano' }

function summary (overrides = {}) {
  return {
    environment: 'infradev',
    setUp: true,
    models: {
      count: 1,
      items: [
        { id: 'd-1', modelSlug: 'gpt-4o', status: 'active' },
        { id: 'd-2', modelSlug: 'gpt-4-1-nano', status: 'deploying' }
      ]
    },
    clientSecrets: { allowed: true, used: 2, limit: 3 },
    applications: { used: 3, limit: 20 },
    ...overrides
  }
}

describe('building the Environments table', () => {
  const configured = config.get('teamEnvironments')

  afterEach(() => {
    config.set('teamEnvironments', configured)
  })

  test('has a row for each available environment, linked to its page', () => {
    const { rows } = buildEnvironmentsTable({
      team,
      summaries: [summary()],
      modelNames
    })

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      code: 'infradev',
      name: 'Development',
      href: '/teams/flood-risk-team/environments/development'
    })
  })

  test('names the models, with what is happening to each', () => {
    const [row] = buildEnvironmentsTable({
      team,
      summaries: [summary()],
      modelNames
    }).rows

    expect(row.models).toEqual([
      { name: 'GPT-4.1 nano', suffix: 'setting up', failed: false },
      { name: 'GPT-4o', suffix: null, failed: false }
    ])
  })

  test('counts the ways to connect, leaving out a part that is zero', () => {
    const both = buildEnvironmentsTable({
      team,
      summaries: [summary()],
      modelNames
    }).rows[0]
    const secretsOnly = buildEnvironmentsTable({
      team,
      summaries: [
        summary({
          clientSecrets: { allowed: true, used: 1, limit: 3 },
          applications: { used: 0, limit: 20 }
        })
      ],
      modelNames
    }).rows[0]
    const applicationsOnly = buildEnvironmentsTable({
      team,
      summaries: [
        summary({
          clientSecrets: { allowed: false, used: 0, limit: 0 },
          applications: { used: 1, limit: 20 }
        })
      ],
      modelNames
    }).rows[0]

    expect(both.ways).toBe('2 client secrets, 3 connected applications')
    expect(secretsOnly.ways).toBe('1 client secret')
    expect(applicationsOnly.ways).toBe('1 connected application')
  })

  test('says None yet for no way to connect, and no models', () => {
    const [row] = buildEnvironmentsTable({
      team,
      summaries: [
        summary({
          models: { count: 0, items: [] },
          clientSecrets: undefined,
          applications: { used: 0, limit: 20 }
        })
      ],
      modelNames
    }).rows

    expect(row.ways).toBe('None yet')
    expect(row.models).toEqual([])
  })

  test(
    'keeps a model’s state, even one that failed, when the team file is ' +
      'not set up yet, but still says None yet to connect',
    () => {
      const [row] = buildEnvironmentsTable({
        team,
        summaries: [
          summary({
            setUp: false,
            models: {
              count: 1,
              items: [
                { id: 'd-1', modelSlug: 'gpt-4o', status: 'deploy-failed' }
              ]
            }
          })
        ],
        modelNames
      }).rows

      expect(row.models).toEqual([
        { name: 'GPT-4o', suffix: 'could not be set up', failed: true }
      ])
      expect(row.ways).toBe('None yet')
    }
  )

  test(
    'says an available environment the backend sent nothing for is not ' +
      'available just now',
    () => {
      config.set('teamEnvironments', ['infradev', 'qa'])

      const { rows } = buildEnvironmentsTable({
        team,
        summaries: [summary()],
        modelNames
      })

      expect(rows.map(({ name }) => name)).toEqual(['Development', 'Test'])
      expect(rows[1].models).toBeNull()
      expect(rows[1].ways).toBe('Not available just now')
    }
  )

  test('lists only environments that are available', () => {
    const { rows } = buildEnvironmentsTable({
      team,
      summaries: [summary()],
      modelNames
    })

    expect(rows.map(({ name }) => name)).toEqual(['Development'])
  })

  test('builds the sentence for those not available from the slots', () => {
    const { notAvailable } = buildEnvironmentsTable({
      team,
      summaries: [summary()],
      modelNames
    })

    expect(notAvailable).toBe(
      'Test, pre-production and production are not available yet.'
    )
  })

  test(
    'says is, not are, when one is not available, and nothing when all are',
    () => {
      config.set('teamEnvironments', ['infradev', 'qa', 'preprod'])

      expect(
        buildEnvironmentsTable({ team, summaries: [], modelNames }).notAvailable
      ).toBe('Production is not available yet.')

      config.set('teamEnvironments', ['infradev', 'qa', 'preprod', 'prod'])

      expect(
        buildEnvironmentsTable({ team, summaries: [], modelNames }).notAvailable
      ).toBeNull()
    }
  )

  test('knows whether the team has any model', () => {
    const none = buildEnvironmentsTable({
      team,
      summaries: [summary({ models: { count: 0, items: [] } })],
      modelNames
    })
    const some = buildEnvironmentsTable({
      team,
      summaries: [summary()],
      modelNames
    })
    const unread = buildEnvironmentsTable({ team, summaries: [], modelNames })

    expect(none.hasModels).toBe(false)
    expect(some.hasModels).toBe(true)
    expect(unread.hasModels).toBe(false)
  })
})
