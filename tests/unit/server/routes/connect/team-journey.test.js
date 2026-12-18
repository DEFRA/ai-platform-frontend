import {
  journeyFor,
  selectedModelSlugs
} from '../../../../../src/server/routes/connect/team-journey.js'

const TEAM = { slug: 'flood-risk-team' }

// A request whose session holds only what a test gives it.
function requestWith ({ user = { id: 'user-1' }, pendingAccess } = {}) {
  const store = { user, pendingAccess }

  return {
    yar: {
      get: vi.fn((key) => store[key]),
      clear: vi.fn((key) => {
        delete store[key]
      })
    }
  }
}

function answers (overrides = {}) {
  return {
    accessType: 'team',
    teamSlug: 'flood-risk-team',
    environment: 'infradev',
    userId: 'user-1',
    modelSlugs: ['gpt-4o'],
    ...overrides
  }
}

describe('team-journey', () => {
  describe('the journey for a team and environment', () => {
    test('is the answers given for that team and environment', () => {
      const journey = answers()

      expect(
        journeyFor(requestWith({ pendingAccess: journey }), TEAM, 'infradev')
      ).toBe(journey)
    })

    test('is none when nothing has been answered', () => {
      expect(journeyFor(requestWith(), TEAM, 'infradev')).toBeUndefined()
    })

    test('is none for another team', () => {
      const request = requestWith({ pendingAccess: answers() })

      expect(
        journeyFor(request, { slug: 'plant-health-data' }, 'infradev')
      ).toBeUndefined()
    })

    test('is none for another environment', () => {
      const request = requestWith({ pendingAccess: answers() })

      expect(journeyFor(request, TEAM, 'qa')).toBeUndefined()
    })

    test('is none for answers that are not a team request', () => {
      const request = requestWith({
        pendingAccess: answers({ accessType: 'research' })
      })

      expect(journeyFor(request, TEAM, 'infradev')).toBeUndefined()
    })

    test('leaves the answers of the other team and environment', () => {
      const request = requestWith({ pendingAccess: answers() })

      journeyFor(request, { slug: 'plant-health-data' }, 'qa')

      expect(request.yar.clear).not.toHaveBeenCalled()
    })

    test('is none, and dropped, when another person gave the answers', () => {
      const request = requestWith({
        pendingAccess: answers({ userId: 'user-2' })
      })

      expect(journeyFor(request, TEAM, 'infradev')).toBeUndefined()
      expect(request.yar.clear).toHaveBeenCalledWith('pendingAccess')
    })

    test('counts answers that are not yet stamped with a person', () => {
      const journey = answers({ userId: undefined })

      expect(
        journeyFor(requestWith({ pendingAccess: journey }), TEAM, 'infradev')
      ).toBe(journey)
    })
  })

  describe('the models to tick', () => {
    test('are the ones chosen in this journey', () => {
      expect(
        selectedModelSlugs(answers({ modelSlugs: ['gpt-4o', 'gpt-4-1-nano'] }))
      ).toEqual(['gpt-4o', 'gpt-4-1-nano'])
    })

    test('prefer what was chosen to the model a person came from', () => {
      expect(selectedModelSlugs(answers(), 'gpt-4-1-nano')).toEqual(['gpt-4o'])
    })

    test('are the model a person came from, when nothing was chosen', () => {
      expect(selectedModelSlugs(undefined, 'gpt-4-1-nano')).toEqual([
        'gpt-4-1-nano'
      ])
    })

    test('are the model a person came from, when the choice is empty', () => {
      expect(
        selectedModelSlugs(answers({ modelSlugs: [] }), 'gpt-4-1-nano')
      ).toEqual(['gpt-4-1-nano'])
    })

    test('are none without a journey or a model', () => {
      expect(selectedModelSlugs(undefined, undefined)).toEqual([])
      expect(selectedModelSlugs(answers({ modelSlugs: [] }))).toEqual([])
    })
  })
})
