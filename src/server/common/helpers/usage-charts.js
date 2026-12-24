// Charts as server-rendered SVG, so they need no script and no inline style
// (the
// content security policy allows neither): colours come from classes, sizes
// from
// attributes. Every chart is paired with a table in the page, which is what a
// screen reader gets.

import { escapeHtml } from './escape-html.js'

const WIDTH = 760
const HEIGHT = 300
const LEFT = 56
const RIGHT = 8
const TOP = 16
const BOTTOM = 34
const GAP_RATIO = 0.25
const SERIES_CLASSES = 6
const MAX_LABELS = 15
const GRID_INTERVALS = 4
const TICK_GAP = 6
const TICK_DROP = 4
const LABEL_RISE = 12
const MARKER_GAP = 6
const HUNDRED = 100
const TEN = 10
// Tidy multiples of a power of ten, as a fraction of it.
const NICE_STEPS = '1 2 2.5 5 10'.split(' ').map(Number)
// The width of a value bar's slot, so the figures above the bars do not
// overlap: SVG units per character, clear space around it, and the minimum.
const VALUE_CHAR_WIDTH = 7
const VALUE_PADDING = 16
const MIN_VALUE_SLOT = 48

function seriesClass (index) {
  return `app-chart__s${index % SERIES_CLASSES}`
}

function round (value) {
  return Math.round(value * HUNDRED) / HUNDRED
}

/**
 * A round upper bound for an axis, so the gridlines fall on tidy numbers.
 * @param {number} value
 * @returns {number}
 */
function niceMax (value) {
  if (!Number.isFinite(value) || value <= 0) {
    return 1
  }

  const magnitude = TEN ** Math.floor(Math.log10(value))
  const fraction = value / magnitude
  const step = NICE_STEPS.find((candidate) => fraction <= candidate)

  return step * magnitude
}

function gridOf ({ top, y, format, width = WIDTH }) {
  return Array.from(
    { length: GRID_INTERVALS + 1 },
    (_, index) => index / GRID_INTERVALS
  )
    .map((share) => {
      const value = top * share
      const lineY = round(y(value))

      return (
        `<line class="app-chart__grid" x1="${LEFT}" x2="${width - RIGHT}" ` +
        `y1="${lineY}" y2="${lineY}"/><text class="app-chart__tick" ` +
        `x="${LEFT - TICK_GAP}" y="${lineY + TICK_DROP}" ` +
        `text-anchor="end">${escapeHtml(format(value))}</text>`
      )
    })
    .join('')
}

function markerOf (marker, y) {
  if (!marker) {
    return ''
  }

  const markerY = round(y(marker.value))

  return (
    `<line class="app-chart__marker" x1="${LEFT}" x2="${WIDTH - RIGHT}" ` +
    `y1="${markerY}" y2="${markerY}"/><text ` +
    `class="app-chart__marker-label" x="${LEFT + MARKER_GAP}" ` +
    `y="${markerY - MARKER_GAP}">${escapeHtml(marker.label)}</text>`
  )
}

/**
 * Bars for a few categories, each stacked from its parts, with an optional
 * pale cap on top for a forecast.
 * @param {{label: string, categories: Array<{label: string, parts:
 *   Array<{series: number, value: number}>, forecast?: number}>, format:
 *   (value: number) => string, marker?: {value: number, label: string}}}
 *   options
 * @returns {string} Markup, safe to put in a page.
 */
function stackedBars ({ label, categories, format, marker }) {
  const totals = categories.map(
    (category) =>
      category.parts.reduce((sum, part) => sum + part.value, 0) +
      (category.forecast ?? 0)
  )
  const top = niceMax(Math.max(0, ...totals, marker?.value ?? 0))
  const plotWidth = WIDTH - LEFT - RIGHT
  const plotHeight = HEIGHT - TOP - BOTTOM
  const slot = plotWidth / Math.max(categories.length, 1)
  const barWidth = slot * (1 - GAP_RATIO)
  const y = (value) => TOP + plotHeight - (value / top) * plotHeight
  const labelEvery = Math.max(1, Math.ceil(categories.length / MAX_LABELS))
  const bars = categories
    .map((category, index) => {
      const x = LEFT + slot * index + (slot - barWidth) / 2
      let stacked = 0
      const rects = category.parts
        .filter((part) => part.value > 0)
        .map((part) => {
          const rect =
            `<rect class="${seriesClass(part.series)}" x="${round(x)}" ` +
            `y="${round(y(stacked + part.value))}" ` +
            (`width="${round(barWidth)}" height="` +
              `${round(y(stacked) - y(stacked + part.value))}"/>`)

          stacked += part.value

          return rect
        })

      if (category.forecast > 0) {
        rects.push(
          `<rect class="app-chart__forecast" x="${round(x)}" ` +
            `y="${round(y(stacked + category.forecast))}" ` +
            (`width="${round(barWidth)}" height="` +
              `${round(y(stacked) - y(stacked + category.forecast))}"/>`)
        )
      }

      const text =
        index % labelEvery === 0
          ? `<text class="app-chart__label" x="${round(x + barWidth / 2)}" ` +
            `y="${HEIGHT - LABEL_RISE}" ` +
            `text-anchor="middle">${escapeHtml(category.label)}</text>`
          : ''

      return rects.join('') + text
    })
    .join('')

  return (
    `<svg class="app-chart" viewBox="0 0 ${WIDTH} ${HEIGHT}" ` +
    `role="img" aria-label="${escapeHtml(label)}. The same figures are ` +
    (`in the table below.">${gridOf({ top, y, format })}${bars}` +
      `${markerOf(marker, y)}</svg>`)
  )
}

const VALUE_RISE = 4

/**
 * @typedef {object} ValueBar
 * @property {string} label - The text under the bar.
 * @property {number} value
 */

/**
 * @typedef {object} ValueBarsOptions
 * @property {ValueBar[]} categories
 * @property {(value: number) => string} format
 */

/**
 * @typedef {object} ValueBarLayout
 * @property {number} x - The left edge of the bar.
 * @property {number} barWidth
 * @property {number} top - The value at the top of the chart.
 * @property {(value: number) => string} format
 */

/**
 * The width of each bar's slot: an even share of the chart, or wider when the
 * longest value needs it.
 * @param {ValueBar[]} categories
 * @param {(value: number) => string} format
 * @returns {number}
 */
function valueSlotOf (categories, format) {
  const longestValue = Math.max(
    0,
    ...categories.map(({ value }) => escapeHtml(format(value)).length)
  )
  const evenSlot = (WIDTH - LEFT - RIGHT) / Math.max(categories.length, 1)

  return Math.max(
    evenSlot,
    MIN_VALUE_SLOT,
    longestValue * VALUE_CHAR_WIDTH + VALUE_PADDING
  )
}

/**
 * Text centred on a point of the chart.
 * @param {string} className
 * @param {number} x
 * @param {number} y
 * @param {string} text
 * @returns {string} Markup, with the text escaped.
 */
function chartText (className, x, y, text) {
  return (
    `<text class="${className}" x="${x}" y="${y}" text-anchor="middle">` +
    `${escapeHtml(text)}</text>`
  )
}

/**
 * One bar, with its value above it and its label under it.
 * @param {ValueBar} category
 * @param {ValueBarLayout} layout
 * @returns {string} Markup, safe to put in a page.
 */
function valueBarOf ({ label, value }, { x, barWidth, top, format }) {
  const baseline = HEIGHT - BOTTOM
  const barY = round(baseline - (value / top) * (baseline - TOP))
  const centre = round(x + barWidth / 2)

  const bar =
    value > 0
      ? `<rect class="${seriesClass(0)}" x="${round(x)}" y="${barY}" ` +
        `width="${round(barWidth)}" height="${round(baseline - barY)}"/>`
      : ''

  const valueText = chartText(
    'app-chart__value',
    centre,
    round(barY - VALUE_RISE),
    format(value)
  )

  const labelText =
    chartText('app-chart__label', centre, HEIGHT - LABEL_RISE, label)

  return bar + valueText + labelText
}

/**
 * Single-colour bars, each with its value above it and a label under it.
 * Hidden from assistive technology, so show the same numbers in a table.
 * @param {ValueBarsOptions} options
 * @returns {string} Markup, safe to put in a page.
 */
function valueBars ({ categories, format }) {
  const top = niceMax(Math.max(0, ...categories.map(({ value }) => value)))
  const slot = valueSlotOf(categories, format)
  const barWidth = slot * (1 - GAP_RATIO)
  const width = round(LEFT + RIGHT + slot * Math.max(categories.length, 1))
  const baseline = HEIGHT - BOTTOM

  const bars = categories.map((category, index) =>
    valueBarOf(category, {
      x: LEFT + slot * index + (slot - barWidth) / 2,
      barWidth,
      top,
      format
    })
  )

  return [
    '<svg class="app-chart app-chart--scroll" ',
    `viewBox="0 0 ${width} ${HEIGHT}" width="${width}" height="${HEIGHT}" `,
    'aria-hidden="true">',
    `<line class="app-chart__baseline" x1="${LEFT}" x2="${width - RIGHT}" `,
    `y1="${baseline}" y2="${baseline}"/>`,
    ...bars,
    '</svg>'
  ].join('')
}

const RADIUS = 40
const CIRCUMFERENCE = 2 * Math.PI * RADIUS
const CENTRE = 50
const RING_WIDTH = 14
const FIGURE_Y = 54
const CAPTION_Y = 63
const BAR_HEIGHT = 4

/**
 * A horizontal bar filled to a share of its length, for a figure against its
 * limit. The fill takes the colour of a chart series, or of a class a page
 * styles itself.
 * @param {{label: string, share: number, series?: number, className?:
 *   string}} options - `share` is 0 to 1; `label` says it in words.
 * @returns {string} Markup, safe to put in a page.
 */
function progressBar ({ label, share, series = 0, className }) {
  const filled = round(Math.min(Math.max(share, 0), 1) * HUNDRED)

  return (
    `<svg class="app-bar" viewBox="0 0 ${HUNDRED} ${BAR_HEIGHT}" ` +
    'preserveAspectRatio="none" role="img" ' +
    `aria-label="${escapeHtml(label)}"><rect class="app-bar__track" ` +
    `width="${HUNDRED}" height="${BAR_HEIGHT}"/><rect ` +
    `class="${className ?? seriesClass(series)}" width="${filled}" ` +
    `height="${BAR_HEIGHT}"/></svg>`
  )
}

/**
 * A ring split into parts, with a figure in the middle.
 * @param {{label: string, parts: Array<{series: number, value: number}>,
 *   centre: string, caption?: string}} options
 * @returns {string} Markup, safe to put in a page.
 */
function donut ({ label, parts, centre, caption = '' }) {
  const total = parts.reduce((sum, part) => sum + part.value, 0)
  let offset = 0
  const arcs =
    total > 0
      ? parts
        .filter((part) => part.value > 0)
        .map((part) => {
          const length = (part.value / total) * CIRCUMFERENCE
          const arc =
              `<circle class="${seriesClass(part.series)}" ` +
              `cx="${CENTRE}" cy="${CENTRE}" r="${RADIUS}" fill="none" ` +
              `stroke-width="${RING_WIDTH}" ` +
              (`stroke-dasharray="${round(length)} ` +
                `${round(CIRCUMFERENCE - length)}" `) +
              `stroke-dashoffset="${round(-offset)}" ` +
              `transform="rotate(-90 ${CENTRE} ${CENTRE})"/>`

          offset += length

          return arc
        })
        .join('')
      : ''
  const figureY = caption ? CENTRE : FIGURE_Y
  const captionText = caption
    ? `<text class="app-donut__caption" x="${CENTRE}" y="${CAPTION_Y}" ` +
      `text-anchor="middle">${escapeHtml(caption)}</text>`
    : ''

  return (
    `<svg class="app-donut" viewBox="0 0 ${HUNDRED} ${HUNDRED}" ` +
    `role="img" aria-label="${escapeHtml(label)}. The same figures are ` +
    'in the table beside it."><circle class="app-donut__track" ' +
    `cx="${CENTRE}" cy="${CENTRE}" r="${RADIUS}" fill="none" ` +
    `stroke-width="${RING_WIDTH}"/>${arcs}<text ` +
    `class="app-donut__centre" x="${CENTRE}" y="${figureY}" ` +
    `text-anchor="middle">${escapeHtml(centre)}</text>${captionText}</svg>`
  )
}

export {
  niceMax,
  stackedBars,
  valueBars,
  progressBar,
  donut
}
