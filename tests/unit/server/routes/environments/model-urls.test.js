import { modelRemoveUrl } from
  '../../../../../src/server/routes/environments/model-urls.js'

describe('the model remove URL', () => {
  test('is in the environment’s own address, by its slug', () => {
    expect(modelRemoveUrl('flood-risk-team', 'infradev', 'deployment-1')).toBe(
      '/teams/flood-risk-team/environments/development/models/' +
        'deployment-1/remove'
    )
  })

  test('encodes the deployment id', () => {
    expect(modelRemoveUrl('flood-risk-team', 'qa', 'a b/c')).toBe(
      '/teams/flood-risk-team/environments/test/models/a%20b%2Fc/remove'
    )
  })
})
