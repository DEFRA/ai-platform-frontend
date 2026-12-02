import {
  keyPanelId,
  keyPanelsOf,
  keyUsageRowOf,
  periodsOf
} from './key-usage-view.js'

const row = {
  _id: 'cred-1',
  modelDisplayName: 'GPT-4o',
  modelSlug: 'gpt-4o',
  expiresAt: '2026-10-26T00:00:00.000Z',
  renewalCount: 1
}
const limits = { tokensPerDay: 100_000, requestsPerMinute: 60 }

function usage(overrides = {}) {
  return {
    source: 'log-analytics',
    totals: { requests: 3, totalTokens: 211_400 },
    byDay: [
      { day: '2026-10-20', totalTokens: 50_000 },
      { day: '2026-10-21', totalTokens: 100_000 },
      { day: '2026-10-22', totalTokens: 61_400 }
    ],
    key: {
      expiresAt: '2026-10-26T00:00:00.000Z',
      renewalsUsed: 1,
      renewalCap: 3,
      validDays: 7
    },
    ...overrides
  }
}

describe('#keyUsageRowOf', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-10-22T12:00:00Z')
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('sets today against the tokens a day, with the share and a status', () => {
    const { tokensRow } = keyUsageRowOf(row, usage(), limits, 7)

    expect(tokensRow).toMatchObject({
      figure: '100,000',
      usedToday: '61,400',
      usedShare: '61%',
      status: { text: 'Within limit', colour: 'green' }
    })
    expect(tokensRow.bar).toContain('<svg')
  })

  test.each([
    [80_000, 'Near the limit', 'orange'],
    [99_999, 'Near the limit', 'orange'],
    [100_000, 'Limit reached', 'red'],
    [150_000, 'Limit reached', 'red']
  ])('calls %i tokens today %s', (tokens, text, colour) => {
    const reading = usage({
      byDay: [{ day: '2026-10-22', totalTokens: tokens }]
    })

    expect(
      keyUsageRowOf(row, reading, limits, 7).tokensRow.status
    ).toMatchObject({ text, colour })
  })

  test('shows the calls a minute the model allows, and says it is not measured', () => {
    expect(keyUsageRowOf(row, usage(), limits, 7).requestsRow).toEqual({
      figure: '60'
    })
    expect(
      keyUsageRowOf(row, usage(), { tokensPerDay: 5 }, 7).requestsRow
    ).toBeNull()
  })

  test('says how many days the key has left, and how often it was renewed', () => {
    expect(keyUsageRowOf(row, usage(), limits, 7).keyRow).toMatchObject({
      figure: '4 days left',
      note: 'A key works for 7 days. Renewed 1 of 3 times.'
    })
  })

  test.each([
    ['2026-10-23T00:00:00.000Z', '1 day left'],
    ['2026-10-22T20:00:00.000Z', 'Ends today'],
    ['2026-10-01T00:00:00.000Z', 'Ends today']
  ])('says a key that ends %s has %s', (expiresAt, figure) => {
    const reading = usage({ key: { ...usage().key, expiresAt } })

    expect(keyUsageRowOf(row, reading, limits, 7).keyRow.figure).toBe(figure)
  })

  test('draws the tokens each day against the allowance, with a legend and a table', () => {
    const view = keyUsageRowOf(row, usage(), limits, 7)

    expect(view.chart).toContain('app-chart__marker')
    expect(view.chart).toContain('Your allowance, 100,000 a day')
    expect(view.legend.map(({ text }) => text)).toEqual([
      'Under 80% of your allowance',
      '80% or more',
      'All of it'
    ])
    expect(view.table).toEqual([
      { label: '20 Oct', tokens: '50,000', share: '50%' },
      { label: '21 Oct', tokens: '100,000', share: '100%' },
      { label: '22 Oct', tokens: '61,400', share: '61%' }
    ])
  })

  test('says the day the allowance was used up, and what the period used', () => {
    const view = keyUsageRowOf(row, usage(), limits, 7)

    expect(view.reachedText).toBe(
      'Your key used all of its allowance on 21 October.'
    )
    expect(view.tokensTotal).toBe('211k')
    expect(view.requestsTotal).toBe('3')
  })

  test('says nothing of reaching the allowance when no day did', () => {
    const reading = usage({ byDay: [{ day: '2026-10-22', totalTokens: 10 }] })

    expect(keyUsageRowOf(row, reading, limits, 7).reachedText).toBeNull()
  })

  test('has no allowance row, marker or legend when the model has no default', () => {
    const view = keyUsageRowOf(row, usage(), {}, 7)

    expect(view.tokensRow).toBeNull()
    expect(view.chart).not.toContain('app-chart__marker')
    expect(view.legend).toEqual([])
    expect(view.table[0].share).toBeNull()
  })

  test('is a zero today, not an error, when there was no use', () => {
    const reading = usage({ byDay: [] })

    expect(keyUsageRowOf(row, reading, limits, 7).tokensRow).toMatchObject({
      usedToday: '0',
      usedShare: '0%'
    })
  })

  test('still shows the limits and the key’s time when there is no reading', () => {
    const view = keyUsageRowOf(row, null, limits, 7)

    expect(view.available).toBe(false)
    expect(view.tokensRow).toMatchObject({
      figure: '100,000',
      bar: null,
      status: null
    })
    expect(view.requestsRow).toEqual({ figure: '60' })
    expect(view.keyRow.figure).toBe('4 days left')
    expect(view.chart).toBeUndefined()
  })

  test('has no key row for a key with no end', () => {
    expect(
      keyUsageRowOf({ ...row, expiresAt: undefined }, null, limits, 7).keyRow
    ).toBeNull()
  })

  test('flags example figures', () => {
    expect(
      keyUsageRowOf(row, usage({ source: 'mock' }), limits, 7).isMock
    ).toBe(true)
  })
})

describe('#periodsOf', () => {
  test('links each period back to the same key, and marks the one shown', () => {
    expect(periodsOf(30, 'key-cred-1')).toEqual([
      {
        days: 7,
        text: '7 days',
        href: '/manage?days=7#key-cred-1',
        current: false
      },
      {
        days: 30,
        text: '30 days',
        href: '/manage?days=30#key-cred-1',
        current: true
      },
      {
        days: 90,
        text: '90 days',
        href: '/manage?days=90#key-cred-1',
        current: false
      }
    ])
  })
})

describe('#keyPanelsOf', () => {
  test('has no panels when there is no key', () => {
    expect(keyPanelsOf([], [], {})).toMatchObject({ panels: [], isMock: false })
  })

  test('is a panel for each key, expired ones included, in order, with the limits of its model', () => {
    const result = keyPanelsOf(
      [
        row,
        { ...row, _id: 'cred-2', expired: true },
        { ...row, _id: 'cred-3', modelSlug: 'other' }
      ],
      [usage({ source: 'mock' }), null, usage()],
      { 'gpt-4o': limits }
    )

    expect(result.days).toBe(7)
    expect(result.isMock).toBe(true)
    expect(result.panels.map(({ id }) => id)).toEqual([
      'key-cred-1',
      'key-cred-2',
      'key-cred-3'
    ])
    expect(result.panels[0].usage.tokensRow.figure).toBe('100,000')
    expect(result.panels[2].usage.tokensRow).toBeNull()
  })

  test('has no usage for an expired key, and says so in its tab', () => {
    const [panel] = keyPanelsOf([{ ...row, expired: true }], [null], {}).panels

    expect(panel.usage).toBeNull()
    expect(panel.label).toBe('GPT-4o – expired')
    expect(panel.row.modelDisplayName).toBe('GPT-4o')
  })

  test('labels a working key with its model, and offers the periods for that key', () => {
    const [panel] = keyPanelsOf(
      [row],
      [usage()],
      { 'gpt-4o': limits },
      30
    ).panels

    expect(panel.label).toBe('GPT-4o')
    expect(panel.periods.find(({ current }) => current).days).toBe(30)
    expect(panel.periods[0].href).toBe('/manage?days=7#key-cred-1')
  })

  test('is not mock when no reading is an example', () => {
    expect(keyPanelsOf([row], [usage()], {}).isMock).toBe(false)
  })

  test('tells keys for the same model apart by environment and key ending, and keeps "expired"', () => {
    const labels = keyPanelsOf(
      [
        { ...row, environment: 'infradev', keyHint: 'aaaa' },
        { ...row, _id: 'cred-2', environment: 'sandbox', keyHint: 'bbbb' },
        { ...row, _id: 'cred-3', environment: 'sandbox', expired: true },
        { ...row, _id: 'cred-4', modelDisplayName: 'GPT-5 mini' }
      ],
      [usage(), usage(), null, usage()],
      {}
    ).panels.map(({ label }) => label)

    expect(labels).toEqual([
      'GPT-4o (Development, ending aaaa)',
      'GPT-4o (Sandbox, ending bbbb)',
      'GPT-4o (Sandbox) – expired',
      'GPT-5 mini'
    ])
  })
})

describe('#keyPanelId', () => {
  test('is the address fragment that selects the key’s tab', () => {
    expect(keyPanelId('cred-1')).toBe('key-cred-1')
  })
})
