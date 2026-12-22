import {
  addModelProgressUrl,
  addModelUrl
} from '../../../../../src/server/routes/connect/add-model-urls.js'

const BASE = '/teams/flood-risk-team/environments'

describe('add-model-urls', () => {
  describe('the address of a step', () => {
    test('is the models question of the environment page by default', () => {
      expect(addModelUrl('flood-risk-team', 'infradev')).toBe(
        `${BASE}/development/add-model`
      )
    })

    test.each([
      ['dev', 'development'],
      ['infradev', 'development'],
      ['qa', 'test'],
      ['preprod', 'pre-production'],
      ['prod', 'production']
    ])('names the environment code %s by its slug, %s', (code, slug) => {
      expect(addModelUrl('flood-risk-team', code)).toBe(
        `${BASE}/${slug}/add-model`
      )
    })

    test.each(['details', 'check', 'ready', 'failed'])(
      'adds the step %s after add-model',
      (step) => {
        expect(addModelUrl('flood-risk-team', 'infradev', step)).toBe(
          `${BASE}/development/add-model/${step}`
        )
      }
    )

    test('opens a step from Change on the check page', () => {
      expect(
        addModelUrl('flood-risk-team', 'infradev', 'details', { change: true })
      ).toBe(`${BASE}/development/add-model/details?change=check`)
    })

    test('carries the model a person came from', () => {
      expect(
        addModelUrl('flood-risk-team', 'infradev', '', { model: 'gpt-4o' })
      ).toBe(`${BASE}/development/add-model?model=gpt-4o`)
    })

    test('carries the request that ready and failed tell the end of', () => {
      expect(
        addModelUrl('flood-risk-team', 'qa', 'ready', {
          deployment: 'deployment-1'
        })
      ).toBe(`${BASE}/test/add-model/ready?deployment=deployment-1`)
    })

    test('keeps the query in one order, whatever the options order', () => {
      expect(
        addModelUrl('flood-risk-team', 'infradev', 'failed', {
          deployment: 'deployment-1',
          model: 'gpt-4o',
          change: true
        })
      ).toBe(
        `${BASE}/development/add-model/failed` +
          '?change=check&model=gpt-4o&deployment=deployment-1'
      )
    })

    test('leaves out an option that is not given', () => {
      expect(
        addModelUrl('flood-risk-team', 'infradev', 'check', {
          change: false,
          model: undefined
        })
      ).toBe(`${BASE}/development/add-model/check`)
    })

    test('encodes a team slug and a query value', () => {
      expect(
        addModelUrl('a/b?c', 'infradev', '', { model: 'x&y=z' })
      ).toBe(
        '/teams/a%2Fb%3Fc/environments/development/add-model?model=x%26y%3Dz'
      )
    })

    test('leaves a code with no slug as it is, to be Page not found', () => {
      expect(addModelUrl('flood-risk-team', 'nowhere')).toBe(
        `${BASE}/nowhere/add-model`
      )
    })
  })

  describe('the address of a request\u2019s progress', () => {
    test('is the progress step with the request in it', () => {
      expect(
        addModelProgressUrl('flood-risk-team', 'infradev', 'deployment-1')
      ).toBe(`${BASE}/development/add-model/progress/deployment-1`)
    })

    test('encodes the request', () => {
      expect(addModelProgressUrl('flood-risk-team', 'qa', 'a/b?c')).toBe(
        `${BASE}/test/add-model/progress/a%2Fb%3Fc`
      )
    })
  })
})
