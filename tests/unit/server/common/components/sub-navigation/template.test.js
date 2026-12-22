import { renderComponent } from '../../../../../fixtures/component-helpers.js'

const items = [
  { text: 'Models', href: '/teams/flood/models', current: true },
  { text: 'Members', href: '/teams/flood/members' },
  { text: 'Details', href: '/teams/flood/details' }
]

describe('Sub-navigation component', () => {
  test(
    'renders a labelled navigation ' + 'with a link for each item, in order',
    () => {
      const $nav = renderComponent('sub-navigation', { items, label: 'Team' })
      const $links = $nav('a')

      expect($nav('nav').attr('aria-label')).toBe('Team')
      expect($links.map((_, link) => $nav(link).text()).get()).toEqual([
        'Models',
        'Members',
        'Details'
      ])
      expect($links.map((_, link) => $nav(link).attr('href')).get()).toEqual([
        '/teams/flood/models',
        '/teams/flood/members',
        '/teams/flood/details'
      ])
    }
  )

  test('names the navigation "Sub navigation" when no label is given', () => {
    const $nav = renderComponent('sub-navigation', { items })

    expect($nav('nav').attr('aria-label')).toBe('Sub navigation')
  })

  test(
    'marks only the current link with aria-current="page" and the ' +
      'green bar',
    () => {
      const $nav = renderComponent('sub-navigation', { items })
      const $current = $nav('[aria-current="page"]')

      expect($current).toHaveLength(1)
      expect($current.text()).toBe('Models')
      expect($current.hasClass('app-sub-navigation__link--current')).toBe(true)
      expect(
        $current.parent().hasClass('app-sub-navigation__item--current')
      ).toBe(true)
    }
  )

  test('shows the other links as GOV.UK links', () => {
    const $nav = renderComponent('sub-navigation', { items })
    const $others = $nav('a:not([aria-current])')

    expect($others).toHaveLength(2)
    expect($others.first().hasClass('govuk-link')).toBe(true)
  })

  test('marks no link current when none is', () => {
    const $nav = renderComponent('sub-navigation', {
      items: items.map(({ current: _current, ...item }) => item)
    })

    expect($nav('[aria-current]')).toHaveLength(0)
  })

  describe('an active item, the section a page sits in', () => {
    const section = [
      { text: 'Overview', href: '/teams/flood' },
      { text: 'Environments', href: '/teams/flood/environments', active: true },
      { text: 'Members', href: '/teams/flood/members' }
    ]

    test(
      'is marked aria-current="true", not "page", with the same look as ' +
        'the current one',
      () => {
        const $nav = renderComponent('sub-navigation', { items: section })
        const $active = $nav('[aria-current="true"]')

        expect($active).toHaveLength(1)
        expect($active.text()).toBe('Environments')
        expect($active.hasClass('app-sub-navigation__link--current')).toBe(
          true
        )
        expect(
          $active.parent().hasClass('app-sub-navigation__item--current')
        ).toBe(true)
        expect($nav('[aria-current="page"]')).toHaveLength(0)
      }
    )

    test('leaves the page itself the only "page" when both are given', () => {
      const $nav = renderComponent('sub-navigation', {
        items: [
          { text: 'A', href: '/a', active: true },
          { text: 'B', href: '/b', current: true }
        ]
      })

      expect($nav('[aria-current="page"]').text()).toBe('B')
      expect($nav('[aria-current="true"]').text()).toBe('A')
    })

    test('is "page" when an item is both current and active', () => {
      const $nav = renderComponent('sub-navigation', {
        items: [{ text: 'A', href: '/a', current: true, active: true }]
      })

      expect($nav('[aria-current="page"]')).toHaveLength(1)
      expect($nav('[aria-current="true"]')).toHaveLength(0)
    })
  })

  test('escapes link text', () => {
    const $nav = renderComponent('sub-navigation', {
      items: [{ text: '<b>x</b>', href: '/x' }]
    })

    expect($nav('b')).toHaveLength(0)
  })
})
