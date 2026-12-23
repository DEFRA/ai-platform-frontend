import {
  donut,
  niceMax,
  progressBar,
  stackedBars,
  valueBars
} from '../../../../../src/server/common/helpers/usage-charts.js'
import { formatCount } from
  '../../../../../src/server/common/helpers/usage-format.js'

const format = (value) => String(value)

describe('the nice maximum', () => {
  test.each([
    [0, 1],
    [-5, 1],
    [0.7, 1],
    [1.2, 2],
    [23, 25],
    [260, 500],
    [4200, 5000],
    [9, 10]
  ])('rounds %d up to %d', (value, expected) => {
    expect(niceMax(value)).toBe(expected)
  })
})

describe('stacked bars', () => {
  const categories = [
    { label: 'Jun', parts: [{ series: 0, value: 10 }] },
    {
      label: 'Nov',
      parts: [
        { series: 0, value: 20 },
        { series: 1, value: 5 }
      ],
      forecast: 8
    }
  ]

  test('draws a rect for each part and a pale cap for a forecast', () => {
    const svg = stackedBars({ label: 'Cost', categories, format })

    expect(svg.match(/<rect /g)).toHaveLength(4)
    expect(svg).toContain('class="app-chart__forecast"')
    expect(svg).toContain('class="app-chart__s0"')
    expect(svg).toContain('class="app-chart__s1"')
  })

  test('says where the same figures are, for a screen reader', () => {
    const svg = stackedBars({ label: 'Cost each month', categories, format })

    expect(svg).toContain('role="img"')
    expect(svg).toContain(
      'aria-label="Cost each month. The same figures are in the table below."'
    )
  })

  test('draws a marker line with its label when it is given one', () => {
    const svg = stackedBars({
      label: 'Cost',
      categories,
      format,
      marker: { value: 30, label: 'Budget £30' }
    })

    expect(svg).toContain('app-chart__marker')
    expect(svg).toContain('Budget £30')
  })

  test('escapes every label so a name cannot add markup', () => {
    const svg = stackedBars({
      label: 'x"><script>',
      categories: [{ label: '<b>', parts: [{ series: 0, value: 1 }] }],
      format
    })

    expect(svg).not.toContain('<script>')
    expect(svg).not.toContain('<b>')
    expect(svg).toContain('&lt;b&gt;')
  })

  test(
    'draws nothing for a part of zero, ' + 'and no NaN for an empty chart',
    () => {
      const empty = stackedBars({
        label: 'Empty',
        categories: [{ label: 'a', parts: [{ series: 0, value: 0 }] }],
        format
      })
      const none = stackedBars({ label: 'None', categories: [], format })

      expect(empty).not.toContain('<rect')
      expect(empty).not.toContain('NaN')
      expect(none).not.toContain('NaN')
    }
  )

  test(
    'labels a long axis every few ' + 'bars, so the labels do not collide',
    () => {
      const days = Array.from({ length: 30 }, (_, index) => ({
        label: String(index + 1),
        parts: [{ series: 0, value: index }]
      }))
      const svg = stackedBars({ label: 'Days', categories: days, format })

      expect(svg.match(/app-chart__label/g).length).toBeLessThan(30)
    }
  )

  test(
    'uses no inline style, which the ' + 'content security policy refuses',
    () => {
      expect(stackedBars({ label: 'x', categories, format })).not.toContain(
        'style='
      )
    }
  )
})

describe('value bars', () => {
  const categories = [
    { label: '1', value: 10 },
    { label: '2', value: 25 }
  ]

  test('draws one bar a category, with its value above it', () => {
    const svg = valueBars({ categories, format })

    expect(svg.match(/<rect /g)).toHaveLength(2)
    expect(svg).toContain('class="app-chart__s0"')
    expect(svg).toMatch(/class="app-chart__value"[^>]*>10<\/text>/)
    expect(svg).toMatch(/class="app-chart__value"[^>]*>25<\/text>/)
  })

  test('labels every bar under it, even a short axis', () => {
    const svg = valueBars({ categories, format })

    expect(svg).toContain('class="app-chart__label"')
    expect(svg.match(/app-chart__label/g)).toHaveLength(2)
  })

  test('draws a baseline without gridlines or axis ticks', () => {
    const svg = valueBars({ categories, format })

    expect(svg.match(/class="app-chart__baseline"/g)).toHaveLength(1)
    expect(svg).not.toContain('app-chart__grid')
    expect(svg).not.toContain('app-chart__tick')
  })

  test(
    'is hidden from assistive technology, as its table says the figures',
    () => {
      const svg = valueBars({ categories, format })

      expect(svg).toContain('aria-hidden="true"')
      expect(svg).not.toContain('role="img"')
    }
  )

  test('still prints a value of 0 above an empty bar', () => {
    const svg = valueBars({
      categories: [{ label: 'a', value: 0 }],
      format
    })

    expect(svg).not.toContain('<rect')
    expect(svg).toMatch(/class="app-chart__value"[^>]*>0<\/text>/)
    expect(svg).not.toContain('NaN')
  })

  test(
    'labels a long axis every few bars, so the labels do not collide',
    () => {
      const days = Array.from({ length: 30 }, (_, index) => ({
        label: String(index + 1),
        value: index
      }))
      const svg = valueBars({ categories: days, format })

      expect(svg.match(/app-chart__label/g).length).toBeLessThan(30)
      expect(svg.match(/app-chart__value/g)).toHaveLength(30)
    }
  )

  test(
    'spaces values enough apart that a realistic 90-day report does not ' +
      'overlap them',
    () => {
      const days = Array.from({ length: 90 }, (_, index) => ({
        label: String(index + 1),
        value: 100_000
      }))
      const svg = valueBars({ categories: days, format: formatCount })
      const xPositions = [
        ...svg.matchAll(/class="app-chart__value"[^>]*x="([\d.]+)"/g)
      ].map((match) => Number(match[1]))

      expect(xPositions).toHaveLength(90)

      const gaps = xPositions.slice(1).map((x, index) => x - xPositions[index])

      // "100,000" is 7 characters; the old fixed-width chart gave every bar
      // about 7.73 units regardless of how many there were, so this would
      // fail without enough width allocated per value.
      expect(Math.min(...gaps)).toBeGreaterThan(40)
    }
  )

  test('escapes every label so a name cannot add markup', () => {
    const svg = valueBars({
      categories: [{ label: '<b>', value: 1 }],
      format
    })

    expect(svg).not.toContain('<b>')
    expect(svg).toContain('&lt;b&gt;')
  })

  test(
    'uses no inline style, which the content security policy refuses',
    () => {
      expect(valueBars({ categories, format })).not.toContain('style=')
    }
  )
})

describe('a progress bar', () => {
  test('fills a share of the track and says it in words', () => {
    const svg = progressBar({ label: '61 of 100 used', share: 0.61, series: 3 })

    expect(svg).toContain('aria-label="61 of 100 used"')
    expect(svg).toContain('class="app-chart__s3" width="61"')
    expect(svg).not.toContain('style=')
  })

  test('never fills past the track or below nothing', () => {
    expect(progressBar({ label: 'x', share: 2 })).toContain(
      'width="100" height="4"/></svg>'
    )
    expect(progressBar({ label: 'x', share: -1 })).toContain(
      'app-chart__s0" width="0"'
    )
  })

  test('takes a class a page styles itself', () => {
    expect(
      progressBar({ label: 'x', share: 0.5, className: 'app-bar__time' })
    ).toContain('class="app-bar__time" width="50"')
  })

  test('escapes the label', () => {
    expect(progressBar({ label: '"<b>', share: 0 })).toContain(
      'aria-label="&quot;&lt;b&gt;"'
    )
  })
})

describe('a donut chart', () => {
  test('splits a ring into one arc for each part that has a value', () => {
    const svg = donut({
      label: 'Share',
      parts: [
        { series: 0, value: 3 },
        { series: 1, value: 1 },
        { series: 2, value: 0 }
      ],
      centre: '£250',
      caption: 'so far'
    })

    expect(svg.match(/stroke-dasharray/g)).toHaveLength(2)
    expect(svg).toContain('£250')
    expect(svg).toContain('so far')
    expect(svg).not.toContain('style=')
  })

  test('is only the track when there is nothing to share', () => {
    const svg = donut({
      label: 'Share',
      parts: [{ series: 0, value: 0 }],
      centre: '0'
    })

    expect(svg).not.toContain('stroke-dasharray')
    expect(svg).not.toContain('NaN')
  })
})
