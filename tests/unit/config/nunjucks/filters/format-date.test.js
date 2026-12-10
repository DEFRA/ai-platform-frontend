import { vi } from 'vitest'

import { formatDate } from
  '../../../../../src/config/nunjucks/filters/format-date.js'

describe('formatting a date', () => {
  beforeAll(() => {
    vi.useFakeTimers({
      now: new Date('2023-02-01')
    })
  })

  afterAll(() => {
    vi.useRealTimers()
  })

  describe('with defaults', () => {
    test('formats an ISO date string in the default format', () => {
      expect(formatDate('2023-02-01T11:40:02.242Z')).toBe('1 February 2023')
    })
  })

  describe('with a Date object', () => {
    test('formats a Date object in the default format', () => {
      expect(formatDate(new Date())).toBe('1 February 2023')
    })
  })

  describe('with a format attribute', () => {
    test('formats the date in the provided format', () => {
      expect(
        formatDate(
          '2023-02-01T11:40:02.242Z',
          "h:mm aaa 'on' EEEE do MMMM yyyy"
        )
      ).toBe('11:40 am on Wednesday 1st February 2023')
    })
  })

  describe(
    'With a null or undefined value ' + '(team credentials have no expiry)',
    () => {
      test('returns null rather than throwing', () => {
        expect(formatDate(null)).toBe(null)
        expect(formatDate(undefined)).toBe(null)
      })
    }
  )
})
