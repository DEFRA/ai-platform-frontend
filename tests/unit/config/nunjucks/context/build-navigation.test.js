import { buildNavigation } from
  '../../../../../src/config/nunjucks/context/build-navigation.js'

function mockRequest (
  options,
  { signedIn = false, platformAdmin = false } = {}
) {
  return {
    ...options,
    yar: {
      get: (key) => {
        if (signedIn && key === 'user') return { displayName: 'Dev User' }
        if (platformAdmin && key === 'isPlatformAdmin') return true
        return undefined
      }
    }
  }
}

function currentItems (navigation) {
  return navigation.filter((item) => item.current).map((item) => item.text)
}

describe('building the navigation', () => {
  test('shows Model catalogue and Help only when signed out', () => {
    expect(
      buildNavigation(mockRequest({ path: '/non-existent-path' }))
    ).toEqual([
      { text: 'Model catalogue', href: '/models', current: false },
      { text: 'Help', href: '/help', current: false }
    ])
  })

  test(
    'shows Teams, Usage, Model catalogue, Your keys and Help in order when ' +
      'signed in: no Environments, which is in the team menu',
    () => {
      expect(
        buildNavigation(
          mockRequest({ path: '/non-existent-path' }, { signedIn: true })
        )
      ).toEqual([
        { text: 'Teams', href: '/teams', current: false },
        { text: 'Usage', href: '/usage', current: false },
        { text: 'Model catalogue', href: '/models', current: false },
        { text: 'Your keys', href: '/keys', current: false },
        { text: 'Help', href: '/help', current: false }
      ])
    }
  )

  test('has no Home or Environments item, signed in or out', () => {
    for (const signedIn of [true, false]) {
      const texts = buildNavigation(
        mockRequest({ path: '/' }, { signedIn })
      ).map((item) => item.text)

      expect(texts).not.toContain('Home')
      expect(texts).not.toContain('Environments')
    }
  })

  test(
    'shows Admin after Help when a signed in person is a Platform admin',
    () => {
      expect(
        buildNavigation(
          mockRequest(
            { path: '/non-existent-path' },
            { signedIn: true, platformAdmin: true }
          )
        )
      ).toEqual([
        { text: 'Teams', href: '/teams', current: false },
        { text: 'Usage', href: '/usage', current: false },
        { text: 'Model catalogue', href: '/models', current: false },
        { text: 'Your keys', href: '/keys', current: false },
        { text: 'Help', href: '/help', current: false },
        { text: 'Admin', href: '/admin', current: false }
      ])
    }
  )

  test.each([
    ['/admin'],
    ['/admin/teams'],
    ['/admin/teams/team-1/members/add']
  ])('highlights only Admin for %s', (path) => {
    expect(
      currentItems(
        buildNavigation(
          mockRequest({ path }, { signedIn: true, platformAdmin: true })
        )
      )
    ).toEqual(['Admin'])
  })

  test(
    'does not show Admin to a signed out person, whatever the session ' +
      'holds',
    () => {
      expect(
        buildNavigation(
          mockRequest({ path: '/admin' }, { platformAdmin: true })
        ).map((item) => item.text)
      ).toEqual(['Model catalogue', 'Help'])
    }
  )

  test.each([
    ['/models', 'Model catalogue'],
    ['/models/gpt-4o', 'Model catalogue'],
    ['/keys', 'Your keys'],
    ['/keys/new', 'Your keys'],
    ['/keys/1/revoke', 'Your keys'],
    ['/teams', 'Teams'],
    ['/teams/flood-risk-mapping', 'Teams'],
    ['/teams/flood-risk-mapping/members', 'Teams'],
    ['/teams/flood-risk-mapping/environments', 'Teams'],
    ['/teams/flood-risk-mapping/environments/development', 'Teams'],
    ['/start', 'Teams'],
    ['/start/anything', 'Teams'],
    // The team journeys that have not moved under the team yet.
    ['/environments/flood-risk-mapping/federate', 'Teams'],
    ['/environments/flood-risk-mapping/infradev/client-secrets/add', 'Teams'],
    ['/usage', 'Usage'],
    ['/usage/flood-risk-mapping/costs', 'Usage'],
    ['/help', 'Help']
  ])('highlights only the item for %s when signed in', (path, text) => {
    expect(
      currentItems(buildNavigation(mockRequest({ path }, { signedIn: true })))
    ).toEqual([text])
  })

  test('highlights nothing on the home page', () => {
    const request = mockRequest({ path: '/' }, { signedIn: true })

    expect(currentItems(buildNavigation(request))).toEqual([])
  })

  test(
    'does not show Your keys, Teams or Usage to a signed ' +
      'out person on a teams address',
    () => {
      const navigation = buildNavigation(mockRequest({ path: '/teams' }))

      expect(navigation.map((item) => item.text)).toEqual([
        'Model catalogue',
        'Help'
      ])
      expect(currentItems(navigation)).toEqual([])
    }
  )

  test('copes with a request that has no path', () => {
    expect(
      currentItems(buildNavigation(mockRequest({}, { signedIn: true })))
    ).toEqual([])
  })
})
