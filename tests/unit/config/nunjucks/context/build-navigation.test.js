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

// What the navigation marks: `current` is the page itself
// (aria-current="page"), `active` the section a page is inside ("true").
function currentItems (navigation) {
  return navigation.filter((item) => item.current).map((item) => item.text)
}

function activeItems (navigation) {
  return navigation.filter((item) => item.active).map((item) => item.text)
}

function item (text, href, marks = {}) {
  return { text, href, current: false, active: false, ...marks }
}

describe('building the navigation', () => {
  test('shows Model catalogue and Help only when signed out', () => {
    expect(
      buildNavigation(mockRequest({ path: '/non-existent-path' }))
    ).toEqual([item('Model catalogue', '/models'), item('Help', '/help')])
  })

  test(
    'shows Teams, Model catalogue, Your keys and Help in order when signed ' +
      'in: no Environments or Usage, which are in the team menu',
    () => {
      expect(
        buildNavigation(
          mockRequest({ path: '/non-existent-path' }, { signedIn: true })
        )
      ).toEqual([
        item('Teams', '/teams'),
        item('Model catalogue', '/models'),
        item('Your keys', '/keys'),
        item('Help', '/help')
      ])
    }
  )

  test('has no Home, Environments or Usage item, signed in or out', () => {
    for (const signedIn of [true, false]) {
      const texts = buildNavigation(
        mockRequest({ path: '/' }, { signedIn })
      ).map((navigationItem) => navigationItem.text)

      expect(texts).not.toContain('Home')
      expect(texts).not.toContain('Environments')
      expect(texts).not.toContain('Usage')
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
        item('Teams', '/teams'),
        item('Model catalogue', '/models'),
        item('Your keys', '/keys'),
        item('Help', '/help'),
        item('Admin', '/admin')
      ])
    }
  )

  test.each([
    ['/admin', [['Admin'], []]],
    ['/admin/teams', [[], ['Admin']]],
    ['/admin/teams/team-1/members/add', [[], ['Admin']]]
  ])('marks only Admin for %s', (path, [current, active]) => {
    const navigation = buildNavigation(
      mockRequest({ path }, { signedIn: true, platformAdmin: true })
    )

    expect(currentItems(navigation)).toEqual(current)
    expect(activeItems(navigation)).toEqual(active)
  })

  test(
    'does not show Admin to a signed out person, whatever the session ' +
      'holds',
    () => {
      expect(
        buildNavigation(
          mockRequest({ path: '/admin' }, { platformAdmin: true })
        ).map((navigationItem) => navigationItem.text)
      ).toEqual(['Model catalogue', 'Help'])
    }
  )

  // The page itself is "page"; a page inside the item's section is "true".
  test.each([
    ['/models', 'Model catalogue', 'page'],
    ['/models/gpt-4o', 'Model catalogue', 'section'],
    ['/keys', 'Your keys', 'page'],
    ['/keys/new', 'Your keys', 'section'],
    ['/keys/1/revoke', 'Your keys', 'section'],
    ['/teams', 'Teams', 'page'],
    ['/teams/flood-risk-mapping', 'Teams', 'section'],
    ['/teams/flood-risk-mapping/members', 'Teams', 'section'],
    ['/teams/flood-risk-mapping/environments', 'Teams', 'section'],
    [
      '/teams/flood-risk-mapping/environments/development',
      'Teams',
      'section'
    ],
    ['/start', 'Teams', 'section'],
    ['/start/anything', 'Teams', 'section'],
    [
      '/teams/flood-risk-mapping/environments/development/client-secrets/new',
      'Teams',
      'section'
    ],
    // The team journeys that have not moved under the team yet.
    ['/environments/flood-risk-mapping/federate', 'Teams', 'section'],
    ['/help', 'Help', 'page']
  ])('marks only the item for %s when signed in', (path, text, kind) => {
    const navigation = buildNavigation(
      mockRequest({ path }, { signedIn: true })
    )

    expect(currentItems(navigation)).toEqual(kind === 'page' ? [text] : [])
    expect(activeItems(navigation)).toEqual(kind === 'section' ? [text] : [])
  })

  test(
    'marks nothing for the old Usage addresses, which are redirects now, ' +
      'not a menu item',
    () => {
      for (const path of ['/usage', '/usage/flood-risk-mapping/costs']) {
        const navigation = buildNavigation(
          mockRequest({ path }, { signedIn: true })
        )

        expect(currentItems(navigation)).toEqual([])
        expect(activeItems(navigation)).toEqual([])
      }
    }
  )

  test('marks nothing on the home page', () => {
    const navigation = buildNavigation(
      mockRequest({ path: '/' }, { signedIn: true })
    )

    expect(currentItems(navigation)).toEqual([])
    expect(activeItems(navigation)).toEqual([])
  })

  test(
    'does not show Your keys or Teams to a signed out person on a teams ' +
      'address',
    () => {
      const navigation = buildNavigation(mockRequest({ path: '/teams' }))

      expect(navigation.map((navigationItem) => navigationItem.text)).toEqual([
        'Model catalogue',
        'Help'
      ])
      expect(currentItems(navigation)).toEqual([])
      expect(activeItems(navigation)).toEqual([])
    }
  )

  test('copes with a request that has no path', () => {
    const navigation = buildNavigation(mockRequest({}, { signedIn: true }))

    expect(currentItems(navigation)).toEqual([])
    expect(activeItems(navigation)).toEqual([])
  })
})
