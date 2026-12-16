import {
  KEY_USAGE_DAYS,
  keySelectOf,
  keyUsageOf,
  selectedKeyOf,
  workingKeysOf
} from '../../../../../src/server/routes/keys/key-usage-view.js'

const row = {
  _id: 'cred-1',
  modelDisplayName: 'GPT-4o',
  modelSlug: 'gpt-4o',
  expiresAt: '2026-10-26T00:00:00.000Z',
  expired: false
}
const limits = { 'gpt-4o': { tokensPerDay: 100_000, requestsPerMinute: 60 } }

function usage (overrides = {}) {
  return {
    source: 'log-analytics',
    totals: { requests: 3, totalTokens: 211_400 },
    byDay: [
      { day: '2026-10-20', totalTokens: 50_000 },
      { day: '2026-10-21', totalTokens: 100_000 },
      { day: '2026-10-22', totalTokens: 61_400 }
    ],
    ...overrides
  }
}

describe('what Your keys shows of a key’s use', () => {
  test('reads 7 days', () => {
    expect(KEY_USAGE_DAYS).toBe(7)
  })

  describe('the section', () => {
    test('is null when no key works, so there is nothing to show', () => {
      expect(keyUsageOf({ selected: null, usage: null, limits })).toBeNull()
    })

    test('says what the model allows, in tokens and calls', () => {
      expect(
        keyUsageOf({ selected: row, usage: usage(), limits }).allowanceText
      ).toBe('You can use 100,000 tokens a day and make 60 calls a minute.')
    })

    test.each([
      ['no default at all', {}],
      ['only tokens', { 'gpt-4o': { tokensPerDay: 5 } }],
      ['only calls', { 'gpt-4o': { requestsPerMinute: 5 } }]
    ])('leaves the allowance line out for a model with %s', (_why, given) => {
      expect(
        keyUsageOf({ selected: row, usage: usage(), limits: given })
          .allowanceText
      ).toBeNull()
    })

    test('has a row a day: the day, tokens and the share of the day', () => {
      const { rows } = keyUsageOf({ selected: row, usage: usage(), limits })

      expect(rows).toEqual([
        { label: '20 Oct', tokens: '50,000', share: '50%' },
        { label: '21 Oct', tokens: '100,000', share: '100%' },
        { label: '22 Oct, today', tokens: '61,400', share: '61%' }
      ])
    })

    test('says "today" only on the last row', () => {
      const { rows } = keyUsageOf({ selected: row, usage: usage(), limits })

      const today = rows.filter(({ label }) => label.endsWith(', today'))

      expect(today).toHaveLength(1)
      expect(rows.at(-1).label).toBe('22 Oct, today')
    })

    test('has no share, and says so, for a model with no allowance', () => {
      const view = keyUsageOf({ selected: row, usage: usage(), limits: {} })

      expect(view.hasShare).toBe(false)
      expect(view.rows.map(({ share }) => share)).toEqual([null, null, null])
    })

    test('says the use could not be read, keeping the allowance', () => {
      const view = keyUsageOf({ selected: row, usage: null, limits })

      expect(view.available).toBe(false)
      expect(view.rows).toEqual([])
      expect(view.allowanceText).toContain('100,000 tokens a day')
    })

    test('says when the figures are examples, from a mock source only', () => {
      expect(
        keyUsageOf({ selected: row, usage: usage({ source: 'mock' }), limits })
          .isMock
      ).toBe(true)
      expect(keyUsageOf({ selected: row, usage: usage(), limits }).isMock).toBe(
        false
      )
    })

    test('names the model', () => {
      expect(
        keyUsageOf({ selected: row, usage: usage(), limits }).modelDisplayName
      ).toBe('GPT-4o')
    })
  })

  describe('the keys that work', () => {
    const rows = [
      row,
      { ...row, _id: 'cred-2', expired: true },
      { ...row, _id: 'cred-3' }
    ]

    test('are those that have not expired', () => {
      expect(workingKeysOf(rows).map(({ _id }) => _id)).toEqual([
        'cred-1',
        'cred-3'
      ])
    })

    test('give the key asked for, else the first, else none', () => {
      const working = workingKeysOf(rows)

      expect(selectedKeyOf(working, 'cred-3')._id).toBe('cred-3')
      expect(selectedKeyOf(working, 'cred-2')._id).toBe('cred-1')
      expect(selectedKeyOf(working, undefined)._id).toBe('cred-1')
      expect(selectedKeyOf([], 'cred-1')).toBeNull()
    })
  })

  describe('the Key select', () => {
    test('is called Key, with the key shown selected', () => {
      const select = keySelectOf(
        [row, { ...row, _id: 'cred-3', modelDisplayName: 'GPT-5 mini' }],
        'cred-3'
      )

      expect(select).toMatchObject({ id: 'key', name: 'key', label: 'Key' })
      expect(select.items).toEqual([
        { value: 'cred-1', text: 'GPT-4o', selected: false },
        { value: 'cred-3', text: 'GPT-5 mini', selected: true }
      ])
    })

    test('tells two keys for one model apart by place and end', () => {
      const select = keySelectOf(
        [
          { ...row, environment: 'infradev', keyHint: 'aaaa' },
          { ...row, _id: 'cred-2', environment: 'sandbox', keyHint: 'bbbb' }
        ],
        'cred-1'
      )

      expect(select.items.map(({ text }) => text)).toEqual([
        'GPT-4o (Development, ending aaaa)',
        'GPT-4o (Sandbox, ending bbbb)'
      ])
    })

    test('names only the environment when a key has no end to show', () => {
      const select = keySelectOf(
        [
          { ...row, environment: 'infradev' },
          { ...row, _id: 'cred-2', environment: 'sandbox' }
        ],
        'cred-1'
      )

      expect(select.items.map(({ text }) => text)).toEqual([
        'GPT-4o (Development)',
        'GPT-4o (Sandbox)'
      ])
    })
  })
})
