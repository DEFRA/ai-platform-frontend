import { renderComponent } from '../../../../../fixtures/component-helpers.js'

const items = [
  {
    date: 'Today',
    text: 'Flood risk mapping asked for a model',
    href: '/teams/flood-risk-mapping/environments/development',
    context: 'Set up is under way'
  },
  {
    date: '10 Dec',
    text: 'A member was added',
    href: '/teams/flood-risk-mapping/members'
  }
]

const heading = 'Recent changes'

describe('Dated list component', () => {
  test('lists each item as a date, a link and a line of context', () => {
    const $list = renderComponent('dated-list', { heading, items })
    const rows = $list('ul.app-dated-list > li')

    expect(rows).toHaveLength(2)
    expect($list(rows[0]).find('.app-dated-list__date').text()).toBe('Today')
    expect($list(rows[0]).find('a').attr('href')).toBe(
      '/teams/flood-risk-mapping/environments/development'
    )
    expect($list(rows[0]).find('a').text()).toBe(
      'Flood risk mapping asked for a model'
    )
    expect($list(rows[0]).find('.app-dated-list__context').text()).toBe(
      'Set up is under way'
    )
  })

  test('leaves the context out of an item that has none', () => {
    const $list = renderComponent('dated-list', { items })
    const rows = $list('ul.app-dated-list > li')

    expect($list(rows[1]).find('.app-dated-list__context')).toHaveLength(0)
  })

  test(
    'shows an item with no link as plain text, and one with no date ' +
      'without one',
    () => {
      const $list = renderComponent('dated-list', {
        items: [
          { date: '10 Dec', text: 'Team disabled', context: 'Development' },
          { text: 'No date given', href: '/x' }
        ]
      })
      const rows = $list('ul.app-dated-list > li')

      expect($list(rows[0]).find('a')).toHaveLength(0)
      expect($list(rows[0]).find('.app-dated-list__link').text()).toBe(
        'Team disabled'
      )
      expect($list(rows[1]).find('.app-dated-list__date')).toHaveLength(0)
      expect($list(rows[1]).find('a').attr('href')).toBe('/x')
    }
  )

  test('has the heading as an h2, above the list', () => {
    const $list = renderComponent('dated-list', { heading, items })

    expect($list('h2').text()).toBe('Recent changes')
    expect($list('h2').next().is('ul.app-dated-list')).toBe(true)
  })

  test('sits in the two-thirds column', () => {
    const $list = renderComponent('dated-list', { items })

    expect(
      $list('.govuk-grid-column-two-thirds .app-dated-list')
    ).toHaveLength(1)
  })

  test('has no tags and no icons', () => {
    const $list = renderComponent('dated-list', { items })

    expect($list('.govuk-tag, svg, img')).toHaveLength(0)
  })

  test('puts the link and its context together, beside the date', () => {
    const $list = renderComponent('dated-list', { items })
    const first = $list('ul.app-dated-list > li').first()
    const [date, body] = first.children().toArray()

    expect($list(date).hasClass('app-dated-list__date')).toBe(true)
    expect($list(body).hasClass('app-dated-list__body')).toBe(true)
    expect($list(body).find('a').text()).toBe(
      'Flood risk mapping asked for a model'
    )
    expect($list(body).find('.app-dated-list__context').text()).toBe(
      'Set up is under way'
    )
  })

  test('has the body alone, first, in an item with no date', () => {
    const $list = renderComponent('dated-list', {
      items: [{ text: 'No date given', href: '/x' }]
    })
    const item = $list('ul.app-dated-list > li').first()

    expect(item.children()).toHaveLength(1)
    expect(item.children().first().hasClass('app-dated-list__body')).toBe(true)
  })

  test.each([[[]], [undefined]])(
    'leaves the whole section out, heading included, when items is %j',
    (empty) => {
      const $list = renderComponent('dated-list', {
        heading: 'Needs your attention',
        items: empty
      })

      expect($list('h2, ul, [data-testid="dated-list"]')).toHaveLength(0)
      expect($list.root().text().trim()).toBe('')
    }
  )

  test('escapes the text', () => {
    const $list = renderComponent('dated-list', {
      items: [{ date: 'Today', text: '<b>x</b>', href: '/x' }]
    })

    expect($list('a b')).toHaveLength(0)
    expect($list('a').text()).toBe('<b>x</b>')
  })

  test('shows every item, however many there are', () => {
    const manyItems = Array.from({ length: 8 }, (_, index) => ({
      date: '10 Dec',
      text: `Change ${index + 1}`,
      href: `/x/${index + 1}`
    }))
    const $list = renderComponent('dated-list', { items: manyItems })
    const rows = $list('ul.app-dated-list > li')

    expect(rows).toHaveLength(8)
    expect($list(rows[0]).find('a').text()).toBe('Change 1')
    expect($list(rows[7]).find('a').text()).toBe('Change 8')
  })
})
