import {
  costsCsvOf
} from '../../../../../src/server/routes/usage/usage-pages.js'

function overview (overrides = {}) {
  return {
    costBasis: { currency: 'USD' },
    month: { key: '2026-11' },
    current: { byModel: [] },
    ...overrides
  }
}

describe('the costs CSV', () => {
  test(
    'quotes a cell a spreadsheet would ' + 'read as a formula, and a comma',
    () => {
      const csv = costsCsvOf(
        overview({
          current: {
            byModel: [
              {
                modelSlug: '=SUM(A1)',
                requests: 1,
                promptTokens: 2,
                completionTokens: 3,
                cost: null
              },
              {
                modelSlug: 'a,b',
                requests: 1,
                promptTokens: 2,
                completionTokens: 3,
                cost: 1.5
              }
            ]
          }
        })
      )

      expect(csv.split('\r\n')).toEqual([
        'Month,Model,Requests,Input tokens,Output tokens,Estimated cost (USD)',
        "2026-11,'=SUM(A1),1,2,3,",
        '2026-11,"a,b",1,2,3,1.50',
        ''
      ])
    }
  )

  test('has a header row even with no models', () => {
    const csv = costsCsvOf(overview())

    expect(csv).toBe(
      'Month,Model,Requests,Input tokens,Output tokens,Estimated cost (USD)\r\n'
    )
  })
})
