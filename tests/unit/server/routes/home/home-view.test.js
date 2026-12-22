import {
  buildAttention,
  buildTeamRow
} from '../../../../../src/server/routes/home/home-view.js'

const DAY_MS = 24 * 60 * 60 * 1000
const modelNames = { 'gpt-4o': 'GPT-4o', 'gpt-4-1-nano': 'GPT-4.1 nano' }
const adminTeam = {
  name: 'Flood Risk Team',
  slug: 'flood-risk-team',
  role: 'admin'
}
const memberTeam = {
  name: 'Plant Health Data',
  slug: 'plant-health-data',
  role: 'user'
}

function deployment (overrides = {}) {
  return {
    _id: 'deployment-1',
    modelSlug: 'gpt-4o',
    environment: 'infradev',
    status: 'active',
    createdAt: new Date(Date.now() - DAY_MS).toISOString(),
    ...overrides
  }
}

function key (daysLeft, overrides = {}) {
  return {
    _id: 'cred-1',
    modelDisplayName: 'GPT-4o',
    expired: false,
    expiresAt: new Date(Date.now() + daysLeft * DAY_MS).toISOString(),
    ...overrides
  }
}

describe('building a team row', () => {
  test('reads an admin of a team with a ready model and its tokens', () => {
    expect(
      buildTeamRow(
        { team: adminTeam, deployments: [deployment()] },
        modelNames,
        { value: '515,000', isMock: false }
      )
    ).toEqual({
      name: 'Flood Risk Team',
      slug: 'flood-risk-team',
      href: '/teams/flood-risk-team',
      role: 'Admin',
      models: [{ name: 'GPT-4o', suffix: null, failed: false }],
      tokens: '515,000',
      tokensAreMock: false
    })
  })

  test('marks tokens as an example when the usage behind them is mock', () => {
    const row = buildTeamRow(
      { team: adminTeam, deployments: [] },
      modelNames,
      { value: '12', isMock: true }
    )

    expect(row.tokens).toBe('12')
    expect(row.tokensAreMock).toBe(true)
  })

  test('reads a member, and says what a model that is not ready is', () => {
    const row = buildTeamRow(
      {
        team: memberTeam,
        deployments: [
          deployment({ modelSlug: 'gpt-4-1-nano', status: 'deploying' }),
          deployment({ _id: 'deployment-2', status: 'deploy-failed' })
        ]
      },
      modelNames,
      null
    )

    expect(row.role).toBe('Member')
    expect(row.models).toEqual([
      { name: 'GPT-4.1 nano', suffix: 'setting up', failed: false },
      { name: 'GPT-4o', suffix: 'could not be set up', failed: true }
    ])
    expect(row.tokens).toBeNull()
    expect(row.tokensAreMock).toBe(false)
  })

  test('has no models, not an empty list, when they were not read', () => {
    expect(
      buildTeamRow({ team: memberTeam, deployments: null }, modelNames, null)
        .models
    ).toBeNull()
  })

  test('has an empty list for a team with no models', () => {
    expect(
      buildTeamRow(
        { team: adminTeam, deployments: [] },
        modelNames,
        { value: '0', isMock: false }
      ).models
    ).toEqual([])
  })
})

describe('building what needs attention', () => {
  test('is empty when nothing needs attention', () => {
    expect(
      buildAttention(
        [{ team: adminTeam, deployments: [deployment()] }],
        [key(10)],
        modelNames
      )
    ).toEqual([])
  })

  test(
    'names a failed model, its team and environment, and links the fix',
    () => {
      const [item] = buildAttention(
        [
          {
            team: adminTeam,
            deployments: [deployment({ status: 'deploy-failed' })]
          }
        ],
        [],
        modelNames
      )

      expect(item).toEqual({
        date: 'This week',
        text: 'GPT-4o could not be set up',
        href:
          '/teams/flood-risk-team/environments/development/' +
          'add-model/progress/deployment-1',
        context: 'Flood Risk Team, Development'
      })
    }
  )

  test('does not call out a model that is only being set up', () => {
    expect(
      buildAttention(
        [
          {
            team: memberTeam,
            deployments: [deployment({ status: 'committed' })]
          }
        ],
        [],
        modelNames
      )
    ).toEqual([])
  })

  test('puts failures first, then refused calls, then keys', () => {
    const refused = [
      {
        date: 'This week',
        text: '3 calls refused for going over the limit',
        href: '/usage/flood-risk-team',
        context: 'Flood Risk Team, Development'
      }
    ]
    const items = buildAttention(
      [
        {
          team: adminTeam,
          deployments: [deployment({ status: 'deploy-failed' })]
        }
      ],
      [key(3)],
      modelNames,
      refused
    )

    expect(items.map(({ text }) => text)).toEqual([
      'GPT-4o could not be set up',
      '3 calls refused for going over the limit',
      'Your GPT-4o key expires'
    ])
  })

  test('calls out a key that expires within 7 days, not one later', () => {
    const items = buildAttention(
      [],
      [key(7), key(8, { _id: 'cred-2' })],
      modelNames
    )

    expect(items).toHaveLength(1)
    expect(items[0]).toEqual({
      date: expect.stringMatching(/^\d{1,2} [A-Z][a-z]{2}$/),
      text: 'Your GPT-4o key expires',
      href: '/keys',
      context: 'Renew it to keep using it'
    })
  })

  test('leaves out an expired key and one with no expiry', () => {
    expect(
      buildAttention(
        [],
        [key(1, { expired: true }), key(1, { expiresAt: null })],
        modelNames
      )
    ).toEqual([])
  })
})
