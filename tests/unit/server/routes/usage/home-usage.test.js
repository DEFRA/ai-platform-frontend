import { homeUsageOf } from
  '../../../../../src/server/routes/usage/home-usage.js'

describe('what Home takes from usage', () => {
  function item (overrides = {}) {
    return {
      slug: 'flood-risk-team',
      name: 'Flood Risk Team',
      available: true,
      totals: { tokens: 515_000, cost: 40, carbonKg: 8 },
      attention: [],
      ...overrides
    }
  }

  const refused = (count) => ({
    kind: 'calls-refused',
    environment: 'infradev',
    count,
    days: 7
  })

  test('has nothing for a person in no team', () => {
    const usage = homeUsageOf({ items: [] })

    expect(usage.attention).toEqual([])
    expect(usage.tokensBySlug.size).toBe(0)
  })

  test('gives each team’s tokens this month, with commas', () => {
    const { tokensBySlug } = homeUsageOf({
      items: [item(), item({ slug: 'b-team', totals: { tokens: 12 } })]
    })

    expect(tokensBySlug.get('flood-risk-team')).toEqual({
      value: '515,000',
      isMock: false
    })
    expect(tokensBySlug.get('b-team')).toEqual({ value: '12', isMock: false })
  })

  test('marks a team’s tokens as an example when its usage is mock', () => {
    const { tokensBySlug } = homeUsageOf({
      items: [item({ source: 'mock' })]
    })

    expect(tokensBySlug.get('flood-risk-team')).toEqual({
      value: '515,000',
      isMock: true
    })
  })

  test('gives no tokens for a team that could not be read', () => {
    const { tokensBySlug, attention } = homeUsageOf({
      items: [item({ available: false, attention: [refused(3)] })]
    })

    expect(tokensBySlug.has('flood-risk-team')).toBe(false)
    expect(attention).toEqual([])
  })

  test('has an item for refused calls: this week, linked to Usage', () => {
    const { attention } = homeUsageOf({
      items: [item({ attention: [refused(1200)] })]
    })

    expect(attention).toEqual([
      {
        date: 'This week',
        text: '1,200 calls refused for going over the limit',
        href: '/teams/flood-risk-team/usage',
        context: 'Flood Risk Team, Development'
      }
    ])
  })

  test('says one call, not one calls', () => {
    const { attention } = homeUsageOf({
      items: [item({ attention: [refused(1)] })]
    })

    expect(attention[0].text).toBe('1 call refused for going over the limit')
  })

  test('ignores an attention item of a kind it has no words for', () => {
    const { attention } = homeUsageOf({
      items: [
        item({
          attention: [{ kind: 'something-new', environment: 'infradev' }]
        })
      ]
    })

    expect(attention).toEqual([])
  })

  test('excludes a refusal from a team whose usage is mock', () => {
    const { attention } = homeUsageOf({
      items: [item({ source: 'mock', attention: [refused(50)] })]
    })

    expect(attention).toEqual([])
  })

  test('keeps a real refusal alongside one excluded for being mock', () => {
    const { attention } = homeUsageOf({
      items: [
        item({ source: 'mock', attention: [refused(50)] }),
        item({
          slug: 'b-team',
          name: 'B Team',
          attention: [refused(7)]
        })
      ]
    })

    expect(attention).toEqual([
      {
        date: 'This week',
        text: '7 calls refused for going over the limit',
        href: '/teams/b-team/usage',
        context: 'B Team, Development'
      }
    ])
  })

  test('encodes the team in the link', () => {
    const { attention } = homeUsageOf({
      items: [item({ slug: 'a/b?c', attention: [refused(2)] })]
    })

    expect(attention[0].href).toBe('/teams/a%2Fb%3Fc/usage')
  })
})
