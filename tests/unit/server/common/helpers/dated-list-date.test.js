import { datedListDate } from
  '../../../../../src/server/common/helpers/dated-list-date.js'

// 15 December 2026 at noon: a Tuesday.
const NOW = new Date('2026-12-15T12:00:00.000Z')

describe('datedListDate', () => {
  test('says Today for any time on the same day', () => {
    expect(datedListDate('2026-12-15T00:05:00.000Z', NOW)).toBe('Today')
    expect(datedListDate('2026-12-15T23:59:00.000Z', NOW)).toBe('Today')
  })

  test('says This week for the six days before today', () => {
    expect(datedListDate('2026-12-14T09:00:00.000Z', NOW)).toBe('This week')
    expect(datedListDate('2026-12-09T09:00:00.000Z', NOW)).toBe('This week')
  })

  test('gives the day and month from a week ago, without the year', () => {
    expect(datedListDate('2026-12-08T09:00:00.000Z', NOW)).toBe('8 Dec')
    expect(datedListDate('2026-03-09T09:00:00.000Z', NOW)).toBe('9 Mar')
  })

  test('gives the day and month for a day still to come', () => {
    expect(datedListDate('2026-12-18T09:00:00.000Z', NOW)).toBe('18 Dec')
    expect(datedListDate('2026-12-16T09:00:00.000Z', NOW)).toBe('16 Dec')
  })

  test('is empty for no date or one that is not a date', () => {
    expect(datedListDate(null, NOW)).toBe('')
    expect(datedListDate(undefined, NOW)).toBe('')
    expect(datedListDate('not a date', NOW)).toBe('')
  })
})
