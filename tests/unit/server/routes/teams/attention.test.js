import { failedModelItems } from
  '../../../../../src/server/routes/teams/attention.js'

const team = { slug: 'flood-risk-team', name: 'Flood Risk Team' }
const modelNames = { 'gpt-4o': 'GPT-4o' }

function deployment (overrides = {}) {
  return {
    _id: 'deployment-1',
    modelSlug: 'gpt-4o',
    environment: 'infradev',
    status: 'deploy-failed',
    createdAt: '2026-12-10T10:00:00.000Z',
    ...overrides
  }
}

describe('the items for models that could not be set up', () => {
  const items = (deployments, names = modelNames) =>
    failedModelItems(team, deployments, names, (environment) => environment)

  test('names the model, links to what happened and says where', () => {
    expect(items([deployment()])).toEqual([
      {
        date: '10 Dec',
        text: 'GPT-4o could not be set up',
        href:
          '/teams/flood-risk-team/environments/development/' +
          'add-model/progress/deployment-1',
        context: 'Development'
      }
    ])
  })

  test('names a model by its slug when the catalogue has no name', () => {
    expect(items([deployment({ modelSlug: 'gpt-5' })], {})[0].text).toBe(
      'gpt-5 could not be set up'
    )
  })

  test('has a model of each failure status, and no other', () => {
    const statuses = ['checks-failed', 'deploy-failed', 'timed-out', 'active']

    expect(
      items(
        statuses.map((status, index) =>
          deployment({ _id: `deployment-${index}`, status })
        )
      )
    ).toHaveLength(3)
  })

  test('has the date empty when the deployment has none', () => {
    expect(items([deployment({ createdAt: undefined })])[0].date).toBe('')
  })

  test('puts what the page asks for on the line under the link', () => {
    const [item] = failedModelItems(
      team,
      [deployment()],
      modelNames,
      (environment) => `${team.name}, ${environment}`
    )

    expect(item.context).toBe('Flood Risk Team, Development')
  })
})
