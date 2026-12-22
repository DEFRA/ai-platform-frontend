import { config } from '../../../../../src/config/config.js'
import {
  KIND,
  STEP,
  asksEnvironments,
  backUrl,
  isAnswered,
  stepAfter,
  stepBefore
} from '../../../../../src/server/routes/environments/federation-journey.js'

const team = { slug: 'flood-risk-team' }
const cdp = { kind: KIND.add, host: 'cdp' }
const azure = { kind: KIND.add, host: 'azure' }
const changeCdp = { kind: KIND.change, host: 'cdp' }
const changeAzure = { kind: KIND.change, host: 'azure' }
const DEVELOPMENT = '/teams/flood-risk-team/environments/development'

describe('federation journey order', () => {
  const configured = config.get('teamEnvironments')

  afterEach(() => {
    config.set('teamEnvironments', configured)
  })

  describe('whether the environments are asked', () => {
    test('is not when the team has one available environment', () => {
      config.set('teamEnvironments', ['infradev'])

      expect(asksEnvironments()).toBe(false)
    })

    test('is when the team has more than one available environment', () => {
      config.set('teamEnvironments', ['infradev', 'qa'])

      expect(asksEnvironments()).toBe(true)
    })
  })

  describe('the step after, with more than one environment', () => {
    beforeEach(() => {
      config.set('teamEnvironments', ['infradev', 'qa'])
    })

    test('asks which environments straight after where it runs', () => {
      expect(stepAfter(cdp, STEP.where)).toBe(STEP.environments)
      expect(stepAfter(azure, STEP.where)).toBe(STEP.environments)
    })

    test(
      'goes from the environments to the CDP service, or to the Azure ' +
        'principal ID',
      () => {
        expect(stepAfter(cdp, STEP.environments)).toBe(STEP.service)
        expect(stepAfter(azure, STEP.environments)).toBe(STEP.principalId)
      }
    )

    test(
      'goes from the environments straight to the check when every ' +
        'answer is already held',
      () => {
        expect(
          stepAfter(
            { ...cdp, service: 'a', environments: ['qa'] },
            STEP.environments
          )
        ).toBe(STEP.check)
      }
    )
  })

  describe('the step after, with one environment', () => {
    beforeEach(() => {
      config.set('teamEnvironments', ['infradev'])
    })

    test('skips the environments and asks the application itself', () => {
      expect(stepAfter(cdp, STEP.where)).toBe(STEP.service)
      expect(stepAfter(azure, STEP.where)).toBe(STEP.principalId)
    })
  })

  describe('the step after, whichever environments there are', () => {
    test('asks for an Azure application’s name after its principal ID', () => {
      expect(stepAfter(azure, STEP.principalId)).toBe(STEP.name)
    })

    test(
      'checks the answers after the last question, of an addition or a ' +
        'change',
      () => {
        expect(stepAfter(cdp, STEP.service)).toBe(STEP.check)
        expect(stepAfter(azure, STEP.name)).toBe(STEP.check)
        expect(stepAfter(changeCdp, STEP.service)).toBe(STEP.check)
        expect(stepAfter(changeAzure, STEP.name)).toBe(STEP.check)
      }
    )
  })

  describe('the step before', () => {
    test('has nothing before the first question', () => {
      expect(stepBefore(cdp, STEP.where)).toBeNull()
    })

    test('goes back from the environments to where it runs', () => {
      expect(stepBefore(cdp, STEP.environments)).toBe(STEP.where)
    })

    test(
      'goes back from the CDP service or the principal ID to the ' +
        'environments when they are asked, for an addition only',
      () => {
        config.set('teamEnvironments', ['infradev', 'qa'])

        expect(stepBefore(cdp, STEP.service)).toBe(STEP.environments)
        expect(stepBefore(azure, STEP.principalId)).toBe(STEP.environments)
        expect(stepBefore(changeCdp, STEP.service)).toBeNull()
        expect(stepBefore(changeAzure, STEP.principalId)).toBeNull()
      }
    )

    test(
      'goes back from the CDP service or the principal ID to where it ' +
        'runs when the environments are not asked',
      () => {
        config.set('teamEnvironments', ['infradev'])

        expect(stepBefore(cdp, STEP.service)).toBe(STEP.where)
        expect(stepBefore(azure, STEP.principalId)).toBe(STEP.where)
        expect(stepBefore(changeCdp, STEP.service)).toBeNull()
      }
    )

    test('goes back from the name to the principal ID', () => {
      expect(stepBefore(azure, STEP.name)).toBe(STEP.principalId)
    })

    test('goes back from the check to the last question', () => {
      expect(stepBefore(cdp, STEP.check)).toBe(STEP.service)
      expect(stepBefore(azure, STEP.check)).toBe(STEP.name)
      expect(stepBefore(changeAzure, STEP.check)).toBe(STEP.name)
    })
  })

  describe('the back URL', () => {
    test('is the step before, in the environment’s own address', () => {
      config.set('teamEnvironments', ['infradev', 'qa'])

      expect(backUrl(team, 'infradev', cdp, STEP.service)).toBe(
        `${DEVELOPMENT}/connect/environments`
      )
      expect(backUrl(team, 'qa', azure, STEP.name)).toBe(
        '/teams/flood-risk-team/environments/test/connect/principal-id'
      )
    })

    test('is where it runs when the environments are not asked', () => {
      config.set('teamEnvironments', ['infradev'])

      expect(backUrl(team, 'infradev', cdp, STEP.service)).toBe(
        `${DEVELOPMENT}/connect`
      )
    })

    test('is the environment’s page, from the first question', () => {
      expect(backUrl(team, 'infradev', cdp, STEP.where)).toBe(DEVELOPMENT)
    })

    test('is the list of environments when there is no environment', () => {
      expect(backUrl(team, undefined, cdp, STEP.where)).toBe(
        '/teams/flood-risk-team/environments'
      )
    })

    test('is the environment of the application being changed', () => {
      expect(
        backUrl(
          team,
          'infradev',
          { ...changeCdp, target: { environment: 'qa', federationId: 'a' } },
          STEP.service
        )
      ).toBe('/teams/flood-risk-team/environments/test')
    })
  })

  describe('checking whether a step is answered', () => {
    test('needs a CDP service and the environments', () => {
      expect(isAnswered(undefined)).toBe(false)
      expect(isAnswered({ host: 'cdp', service: 'a' })).toBe(false)
      expect(isAnswered({ host: 'cdp', environments: ['qa'] })).toBe(false)
      expect(
        isAnswered({ host: 'cdp', service: 'a', environments: ['qa'] })
      ).toBe(true)
    })

    test('needs an Azure principal ID, a name and the environments', () => {
      expect(
        isAnswered({ host: 'azure', principalId: 'p', environments: ['qa'] })
      ).toBe(false)
      expect(
        isAnswered({
          host: 'azure',
          principalId: 'p',
          name: 'n',
          environments: ['qa']
        })
      ).toBe(true)
    })

    test('is not answered with no environments', () => {
      expect(isAnswered({ host: 'cdp', service: 'a', environments: [] })).toBe(
        false
      )
    })
  })
})
