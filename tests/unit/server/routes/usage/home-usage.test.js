import { homeUsageOf } from
  '../../../../../src/server/routes/usage/home-usage.js'

describe('the usage on the home page', () => {
  function item (overrides = {}) {
    return {
      slug: 'flood-risk-team',
      name: 'Flood Risk Team',
      available: true,
      source: 'log-analytics',
      month: { key: '2026-11', daysElapsed: 10, daysInMonth: 30 },
      costBasis: { currency: 'USD' },
      carbonBasis: { enabled: true },
      totals: { tokens: 10_000_000, cost: 40, carbonKg: 8 },
      forecast: { tokens: 30_000_000, cost: 120, carbonKg: 24 },
      attention: [],
      ...overrides
    }
  }

  test('is null when the person is in no team', () => {
    expect(homeUsageOf({ items: [] })).toBeNull()
  })

  test('has cards for one team, with the carbon card when carbon is on', () => {
    const usage = homeUsageOf({ items: [item()] })

    expect(usage.cards.map(({ label }) => label)).toEqual([
      'Tokens used',
      'Estimated cost',
      'Carbon (CO₂e), estimated'
    ])
    expect(usage.link).toEqual({
      href: '/usage/flood-risk-team',
      text: 'See everything on the Usage page for Flood Risk Team'
    })
  })

  test(
    'has no forecast notes when there is no forecast, and no carbon ' +
      'card when it is off',
    () => {
      const usage = homeUsageOf({
        items: [
          item({
            carbonBasis: { enabled: false },
            forecast: { tokens: 0, cost: null, carbonKg: null }
          })
        ]
      })

      expect(usage.cards).toHaveLength(2)
      expect(usage.cards[1].note).toBeNull()
    }
  )

  test('has no forecast note on the carbon card when there is none', () => {
    const usage = homeUsageOf({
      items: [item({ forecast: { tokens: 0, cost: 0, carbonKg: null } })]
    })

    expect(usage.cards[2].note).toBeNull()
  })

  test(
    'has a box for each team that can be read, busiest first, and none ' +
      'for one it cannot',
    () => {
      const usage = homeUsageOf({
        items: [
          item(),
          item({
            slug: 'b-team',
            name: 'B Team',
            totals: { tokens: 20_000_000, cost: 80, carbonKg: 1 }
          }),
          item({ slug: 'c-team', name: 'C Team', available: false })
        ]
      })

      expect(usage.cards.map(({ label }) => label)).toEqual([
        'B Team',
        'Flood Risk Team'
      ])
      expect(usage.cards[0]).toEqual({
        value: '20.0m',
        label: 'B Team',
        href: '/usage/b-team',
        note: 'Estimated cost $80.00, forecast $120'
      })
      expect(usage.link).toEqual({
        href: '/usage',
        text: 'See the rest of your teams and all the detail on the Usage page'
      })
      expect(usage.unavailable).toEqual(['C Team'])
    }
  )

  test('keeps four boxes, the busiest, and breaks a tie by name', () => {
    const items = ['e', 'd', 'c', 'b', 'a'].map((slug) =>
      item({ slug: `${slug}-team`, name: slug.toUpperCase() })
    )

    const usage = homeUsageOf({ items })

    expect(usage.cards.map(({ label }) => label)).toEqual(['A', 'B', 'C', 'D'])
    expect(usage.intro).toBe(
      'A short overview of your top four teams by tokens used so far ' +
        'in November 2026.'
    )
    expect(usage.link.text).toBe(
      'See the rest of your teams and all the detail on the Usage page'
    )
  })

  test(
    'says the cost is not available, and gives no forecast, for a team ' +
      'with no price',
    () => {
      const usage = homeUsageOf({
        items: [
          item(),
          item({
            slug: 'b-team',
            name: 'B Team',
            totals: { tokens: 1, cost: null, carbonKg: null },
            forecast: { tokens: 1, cost: null, carbonKg: null }
          })
        ]
      })

      expect(usage.cards[1].note).toBe('Estimated cost Not available')
    }
  )

  test('has no month when no team can be read', () => {
    const usage = homeUsageOf({ items: [item({ available: false })] })

    expect(usage.monthName).toBeNull()
    expect(usage.unavailable).toEqual(['Flood Risk Team'])
  })
})
