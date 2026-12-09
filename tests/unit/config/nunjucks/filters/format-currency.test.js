import { formatCurrency } from
  '../../../../../src/config/nunjucks/filters/format-currency.js'

describe('formatting a currency amount', () => {
  describe('with defaults', () => {
    test('formats the currency in the default locale', () => {
      expect(formatCurrency('20000000')).toBe('£20,000,000.00')
    })
  })

  describe('with currency attributes', () => {
    test('formats the currency in the provided locale and currency', () => {
      expect(formatCurrency('5500000', 'en-US', 'USD')).toBe('$5,500,000.00')
    })
  })
})
