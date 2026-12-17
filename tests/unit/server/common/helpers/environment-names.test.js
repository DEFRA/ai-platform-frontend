import { config } from '../../../../../src/config/config.js'
import {
  credentialEnvironment,
  credentialEnvironmentName,
  defaultTeamEnvironment,
  environmentCodeFromSlug,
  environmentFromAddress,
  environmentFromSlug,
  environmentJourneyUrl,
  environmentName,
  environmentPageUrl,
  environmentPlaces,
  environmentRegistryName,
  environmentSetUpUrl,
  environmentSlug,
  isEnvironmentsPath,
  researchEnvironment,
  teamEnvironmentList,
  teamEnvironmentsUrl
} from '../../../../../src/server/common/helpers/environment-names.js'

describe('environment-names', () => {
  const configured = config.get('teamEnvironments')
  const configuredResearch = config.get('researchEnvironment')

  afterEach(() => {
    config.set('teamEnvironments', configured)
    config.set('researchEnvironment', configuredResearch)
  })

  test(
    'names the environments the platform knows (D12) and passes an ' +
      'unknown code through',
    () => {
      expect(environmentName('dev')).toBe('Development')
      expect(environmentName('infradev')).toBe('Development')
      expect(environmentName('qa')).toBe('Test')
      expect(environmentName('preprod')).toBe('Pre-production')
      expect(environmentName('prod')).toBe('Production')
      expect(environmentName('made-up')).toBe('made-up')
    }
  )

  describe('the list of team environments', () => {
    test(
      'lists dev, qa, preprod and prod in order under their names, ' +
        'available when configured',
      () => {
        config.set('teamEnvironments', ['dev', 'qa'])

        expect(teamEnvironmentList()).toEqual([
          { environment: 'dev', name: 'Development', available: true },
          { environment: 'qa', name: 'Test', available: true },
          { environment: 'preprod', name: 'Pre-production', available: false },
          { environment: 'prod', name: 'Production', available: false }
        ])
      }
    )

    test(
      'keeps the order whatever order the environments are configured ' + 'in',
      () => {
        config.set('teamEnvironments', ['prod', 'qa', 'dev'])

        expect(teamEnvironmentList().map((item) => item.environment)).toEqual([
          'dev',
          'qa',
          'preprod',
          'prod'
        ])
      }
    )

    test(
      'puts infradev in the dev slot, reading Development, when it is ' +
        'configured',
      () => {
        config.set('teamEnvironments', ['infradev'])

        expect(teamEnvironmentList()[0]).toEqual({
          environment: 'infradev',
          name: 'Development',
          available: true
        })
      }
    )

    test('prefers dev when both dev and infradev are configured', () => {
      config.set('teamEnvironments', ['infradev', 'dev'])

      expect(teamEnvironmentList()[0].environment).toBe('dev')
    })

    test(
      'shows every environment as not available yet when none is ' +
        'configured, and ignores codes outside the list',
      () => {
        config.set('teamEnvironments', ['sandbox'])

        expect(teamEnvironmentList().map((item) => item.available)).toEqual([
          false,
          false,
          false,
          false
        ])
      }
    )
  })

  describe('the places an environment can fill', () => {
    test(
      'lists each place in order with every code that can fill it and ' +
        'the code the teams use for it',
      () => {
        config.set('teamEnvironments', ['infradev', 'qa'])

        expect(environmentPlaces()).toEqual([
          { codes: ['dev', 'infradev'], environment: 'infradev' },
          { codes: ['qa'], environment: 'qa' },
          { codes: ['preprod'], environment: 'preprod' },
          { codes: ['prod'], environment: 'prod' }
        ])
      }
    )
  })

  describe('the default team environment', () => {
    test('is the first available environment', () => {
      config.set('teamEnvironments', ['qa', 'prod'])

      expect(defaultTeamEnvironment()).toBe('qa')
    })

    test(
      'is infradev on the test instance, ' + 'where it fills the dev slot',
      () => {
        config.set('teamEnvironments', ['infradev', 'qa'])

        expect(defaultTeamEnvironment()).toBe('infradev')
      }
    )

    test('is undefined when nothing is available', () => {
      config.set('teamEnvironments', [])

      expect(defaultTeamEnvironment()).toBeUndefined()
    })
  })

  describe('environment slugs (spec 7.1)', () => {
    test.each([
      ['dev', 'development'],
      ['infradev', 'development'],
      ['qa', 'test'],
      ['preprod', 'pre-production'],
      ['prod', 'production']
    ])('the slug of the code %s is %s', (code, slug) => {
      expect(environmentSlug(code)).toBe(slug)
    })

    test.each(['sandbox', 'nowhere', 'Infradev', '', undefined])(
      'has no slug for the code %j',
      (code) => {
        expect(environmentSlug(code)).toBeUndefined()
      }
    )

    test(
      'gives the configured code of the slot a slug names, available ' +
        'or not',
      () => {
        config.set('teamEnvironments', ['infradev'])

        expect(environmentCodeFromSlug('development')).toBe('infradev')
        expect(environmentCodeFromSlug('test')).toBe('qa')
        expect(environmentCodeFromSlug('pre-production')).toBe('preprod')
        expect(environmentCodeFromSlug('production')).toBe('prod')

        config.set('teamEnvironments', ['dev', 'qa'])

        expect(environmentCodeFromSlug('development')).toBe('dev')
      }
    )

    test.each([
      'dev',
      'infradev',
      'qa',
      'Development',
      'pre_production',
      '__proto__',
      '',
      undefined
    ])('has no code for the slug %j, so the page is not found', (slug) => {
      expect(environmentCodeFromSlug(slug)).toBeUndefined()
    })

    test('finds an available environment from its slug', () => {
      config.set('teamEnvironments', ['infradev', 'qa'])

      expect(environmentFromSlug('development')).toEqual({
        environment: 'infradev',
        name: 'Development',
        available: true
      })
      expect(environmentFromSlug('test')?.environment).toBe('qa')
    })

    test.each(['pre-production', 'production', 'sandbox', 'infradev', ''])(
      'finds nothing for %j: not available here, or not a slug',
      (slug) => {
        config.set('teamEnvironments', ['infradev', 'qa'])

        expect(environmentFromSlug(slug)).toBeUndefined()
      }
    )
  })

  describe('environment addresses', () => {
    test(
      'the set up address is the team slug and the environment slug, ' +
        'under the team',
      () => {
        expect(environmentSetUpUrl('flood-risk-mapping', 'qa')).toBe(
          '/teams/flood-risk-mapping/environments/test/set-up'
        )
        expect(environmentSetUpUrl('flood-risk-mapping', 'infradev')).toBe(
          '/teams/flood-risk-mapping/environments/development/set-up'
        )
      }
    )

    test('the environment page and the list are built the same way', () => {
      expect(environmentPageUrl('flood-risk-mapping', 'infradev')).toBe(
        '/teams/flood-risk-mapping/environments/development'
      )
      expect(environmentPageUrl('flood-risk-mapping', 'prod')).toBe(
        '/teams/flood-risk-mapping/environments/production'
      )
      expect(teamEnvironmentsUrl('flood-risk-mapping')).toBe(
        '/teams/flood-risk-mapping/environments'
      )
    })

    test(
      'an environment with no slug is left in the address as it is, ' +
        'so its page is not found',
      () => {
        expect(environmentPageUrl('flood-risk-mapping', 'sandbox')).toBe(
          '/teams/flood-risk-mapping/environments/sandbox'
        )
      }
    )

    test('keeps a slug safe in an address', () => {
      expect(environmentSetUpUrl('a/b?c', 'qa')).toBe(
        '/teams/a%2Fb%3Fc/environments/test/set-up'
      )
      expect(environmentPageUrl('a/b?c', 'qa')).toBe(
        '/teams/a%2Fb%3Fc/environments/test'
      )
      expect(environmentPageUrl('a', 'x/y?z')).toBe(
        '/teams/a/environments/x%2Fy%3Fz'
      )
      expect(teamEnvironmentsUrl('a/b?c')).toBe(
        '/teams/a%2Fb%3Fc/environments'
      )
    })

    test(
      'the journeys that have not moved yet keep the registry code ' +
        'in their address',
      () => {
        expect(environmentJourneyUrl('flood-risk-mapping', 'infradev')).toBe(
          '/environments/flood-risk-mapping/infradev'
        )
        expect(environmentJourneyUrl('a/b?c', 'x/y')).toBe(
          '/environments/a%2Fb%3Fc/x%2Fy'
        )
      }
    )

    test.each([
      ['/teams/x/environments', true],
      ['/teams/x/environments/development/limits', true],
      ['/environments/x/infradev/usage', true],
      ['/environments', true],
      ['/teams/x', false],
      ['/teams/x/members', false],
      ['/teams/x/environments-old', false],
      ['/keys', false]
    ])('says whether %s is in the environments section: %s', (path, is) => {
      expect(isEnvironmentsPath(path)).toBe(is)
    })
  })

  describe('the name the registry gives an environment', () => {
    test(
      'names Infradev as the registry ' + 'does, and the others in capitals',
      () => {
        expect(environmentRegistryName('infradev')).toBe('Infradev')
        expect(environmentRegistryName('dev')).toBe('DEV')
        expect(environmentRegistryName('qa')).toBe('QA')
        expect(environmentRegistryName('preprod')).toBe('PREPROD')
        expect(environmentRegistryName('prod')).toBe('PROD')
      }
    )
  })

  describe('finding an environment from an address', () => {
    test('finds an available environment by its code', () => {
      config.set('teamEnvironments', ['infradev'])

      expect(environmentFromAddress('infradev')).toEqual({
        environment: 'infradev',
        name: 'Development',
        available: true
      })
      expect(environmentFromAddress('infradev')).not.toHaveProperty(
        'registryName'
      )
    })

    test.each(['qa', 'prod', 'nowhere', 'Infradev', ''])(
      'is undefined for %j, which is not an available environment',
      (code) => {
        config.set('teamEnvironments', ['infradev'])

        expect(environmentFromAddress(code)).toBeUndefined()
      }
    )
  })

  test(
    'takes a credential to the environment it was issued in, whatever ' +
      'the tier',
    () => {
      expect(
        credentialEnvironmentName({ tier: 'team', environment: 'infradev' })
      ).toBe('Development')
      expect(
        credentialEnvironmentName({ tier: 'research', environment: 'infradev' })
      ).toBe('Development')
      expect(
        credentialEnvironmentName({ tier: 'research', environment: 'sandbox' })
      ).toBe('Sandbox')
    }
  )

  test.each([null, undefined])(
    'takes a credential with environment %s to the Sandbox it ' +
      'predates environments in',
    (environment) => {
      expect(credentialEnvironment({ tier: 'research', environment })).toBe(
        'sandbox'
      )
      expect(credentialEnvironmentName({ tier: 'team', environment })).toBe(
        'Sandbox'
      )
    }
  )

  test('reads the research environment from configuration', () => {
    expect(researchEnvironment()).toBe('infradev')

    config.set('researchEnvironment', 'sandbox')

    expect(researchEnvironment()).toBe('sandbox')
  })
})
