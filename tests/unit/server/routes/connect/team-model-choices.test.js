import {
  apiClient
} from '../../../../../src/server/common/helpers/api-client.js'
import {
  alreadyHasSentence,
  buildModelCheckboxes,
  couldNotBeSetUpSentence,
  loadModelChoices,
  nothingOnOfferSentence
} from '../../../../../src/server/routes/connect/team-model-choices.js'
import {
  abroadModel,
  nanoModel,
  sampleModel
} from '../../../../fixtures/team-connect-helpers.js'

vi.mock('../../../../../src/server/common/helpers/api-client.js', () => ({
  apiClient: vi.fn()
}))

describe('team-model-choices', () => {
  describe('the line naming what an environment already has', () => {
    test('is none when it has nothing', () => {
      expect(alreadyHasSentence('Development', [])).toBeNull()
    })

    test('names one model', () => {
      expect(alreadyHasSentence('Development', ['GPT-4o'])).toBe(
        'Development already has GPT-4o.'
      )
    })

    test('joins two models with and', () => {
      expect(alreadyHasSentence('Test', ['GPT-4o', 'GPT-4.1 nano'])).toBe(
        'Test already has GPT-4o and GPT-4.1 nano.'
      )
    })

    test('joins more with commas and a last and', () => {
      expect(alreadyHasSentence('Test', ['A', 'B', 'C'])).toBe(
        'Test already has A, B and C.'
      )
    })
  })

  describe('the line naming what could not be set up', () => {
    test('is none when nothing failed', () => {
      expect(couldNotBeSetUpSentence([])).toBeNull()
    })

    test('names one model, or joins several', () => {
      expect(couldNotBeSetUpSentence(['GPT-4o'])).toBe(
        'GPT-4o could not be set up.'
      )
      expect(couldNotBeSetUpSentence(['A', 'B', 'C'])).toBe(
        'A, B and C could not be set up.'
      )
    })
  })

  describe('the line saying why nothing can be added', () => {
    test('says no models when the environment has none', () => {
      expect(nothingOnOfferSentence('Development', false)).toBe(
        'No models can be added in Development yet.'
      )
    })

    test('says no other models when it has some', () => {
      expect(nothingOnOfferSentence('Test', true)).toBe(
        'No other models can be added in Test yet.'
      )
    })
  })

  describe('the checkboxes', () => {
    const models = [sampleModel, nanoModel]

    test('are one for each model the environment does not have', () => {
      expect(
        buildModelCheckboxes({ models, held: new Set(['gpt-4o']) }, []).map(
          ({ value }) => value
        )
      ).toEqual(['gpt-4-1-nano'])
    })

    test('give each its slug, its name and its use cases as a hint', () => {
      expect(
        buildModelCheckboxes({ models: [sampleModel], held: new Set() }, [])
      ).toEqual([
        {
          value: 'gpt-4o',
          text: 'GPT-4o',
          hint: { text: 'Chat assistants, summarising documents' },
          checked: false
        }
      ])
    })

    test('have no hint for a model with no use cases', () => {
      const [item] = buildModelCheckboxes(
        { models: [{ ...sampleModel, useCases: [] }], held: new Set() },
        []
      )

      expect(item.hint).toBeUndefined()
    })

    test('tick the models selected, and no other', () => {
      expect(
        buildModelCheckboxes({ models, held: new Set() }, ['gpt-4-1-nano']).map(
          ({ value, checked }) => [value, checked]
        )
      ).toEqual([
        ['gpt-4o', false],
        ['gpt-4-1-nano', true]
      ])
    })

    test('do not offer a model selected that the environment has', () => {
      expect(
        buildModelCheckboxes({ models, held: new Set(['gpt-4o']) }, ['gpt-4o'])
      ).toHaveLength(1)
    })

    test('are none when the environment has every model', () => {
      expect(
        buildModelCheckboxes(
          { models, held: new Set(['gpt-4o', 'gpt-4-1-nano']) },
          []
        )
      ).toEqual([])
    })
  })

  describe('the names of the models an environment holds', () => {
    // The backend answers each read by its address; the test sets what it
    // says for the three the models question makes.
    function backendSays ({ offered, catalogue = offered, deployments }) {
      const get = vi.fn(async (path) => {
        if (path.startsWith('/v1/models?tier=team')) {
          return { items: offered }
        }

        if (path === '/v1/models') {
          return { items: catalogue }
        }

        return { items: deployments }
      })

      apiClient.mockReturnValue({ get })

      return get
    }

    function held (slug, overrides = {}) {
      return {
        modelSlug: slug,
        status: 'active',
        environment: 'infradev',
        ...overrides
      }
    }

    test('are the display names of the models it holds, in order', async () => {
      backendSays({
        offered: [sampleModel, nanoModel],
        deployments: [held('gpt-4-1-nano'), held('gpt-4o')]
      })

      const { heldNames, held: slugs } = await loadModelChoices({}, {
        teamSlug: 'flood-risk-team',
        environment: 'infradev'
      })

      expect(heldNames).toEqual(['GPT-4.1 nano', 'GPT-4o'])
      expect([...slugs]).toEqual(['gpt-4-1-nano', 'gpt-4o'])
    })

    test('take a name from the catalogue when it is not on offer', async () => {
      backendSays({
        offered: [sampleModel],
        catalogue: [sampleModel, nanoModel],
        deployments: [held('gpt-4-1-nano')]
      })

      const { heldNames } = await loadModelChoices({}, {
        teamSlug: 'flood-risk-team',
        environment: 'infradev'
      })

      expect(heldNames).toEqual(['GPT-4.1 nano'])
    })

    test('fall back to the slug of a model the catalogue lacks', async () => {
      backendSays({
        offered: [sampleModel],
        deployments: [held('retired-model')]
      })

      const { heldNames } = await loadModelChoices({}, {
        teamSlug: 'flood-risk-team',
        environment: 'infradev'
      })

      expect(heldNames).toEqual(['retired-model'])
    })

    test('leave out a removed model, and one held elsewhere', async () => {
      backendSays({
        offered: [sampleModel, nanoModel],
        deployments: [
          held('gpt-4o', { status: 'removed' }),
          held('gpt-4-1-nano', { environment: 'qa' })
        ]
      })

      const { heldNames, held: slugs } = await loadModelChoices({}, {
        teamSlug: 'flood-risk-team',
        environment: 'infradev'
      })

      expect(heldNames).toEqual([])
      expect(slugs.size).toBe(0)
    })

    test('name what could not be set up, apart from the rest', async () => {
      backendSays({
        offered: [sampleModel, nanoModel],
        deployments: [
          held('gpt-4o'),
          held('gpt-4-1-nano', { status: 'deploy-failed' }),
          held('retired-model', { status: 'timed-out' }),
          held('gpt-5-nano', { status: 'checks-failed', environment: 'qa' })
        ]
      })

      const { failedNames, heldNames } = await loadModelChoices({}, {
        teamSlug: 'flood-risk-team',
        environment: 'infradev'
      })

      expect(failedNames).toEqual(['GPT-4.1 nano', 'retired-model'])
      expect(heldNames).toEqual(['GPT-4o'])
    })

    test('have no failed names when none failed or was removed', async () => {
      backendSays({
        offered: [sampleModel],
        deployments: [held('gpt-4o', { status: 'removed' })]
      })

      const { failedNames } = await loadModelChoices({}, {
        teamSlug: 'flood-risk-team',
        environment: 'infradev'
      })

      expect(failedNames).toEqual([])
    })

    test('count a model still being set up as held', async () => {
      backendSays({
        offered: [sampleModel],
        deployments: [held('gpt-4o', { status: 'deploying' })]
      })

      const { heldNames } = await loadModelChoices({}, {
        teamSlug: 'flood-risk-team',
        environment: 'infradev'
      })

      expect(heldNames).toEqual(['GPT-4o'])
    })

    test('ask for the environment, and the team by encoded slug', async () => {
      const get = backendSays({ offered: [], deployments: [] })

      await loadModelChoices({}, { teamSlug: 'a/b', environment: 'qa' })

      expect(get.mock.calls.map(([path]) => path)).toEqual([
        '/v1/models?tier=team&environment=qa',
        '/v1/models',
        '/v1/teams/a%2Fb/deployments'
      ])
    })

    test('name the models not in the UK or EU yet', async () => {
      backendSays({
        offered: [sampleModel, abroadModel],
        deployments: []
      })

      const { models, notInRegionsNames } = await loadModelChoices({}, {
        teamSlug: 'flood-risk-team',
        environment: 'infradev'
      })

      expect(models.map(({ slug }) => slug)).toEqual(['gpt-4o'])
      expect(notInRegionsNames).toEqual(['GPT-5 mini'])
    })
  })
})
