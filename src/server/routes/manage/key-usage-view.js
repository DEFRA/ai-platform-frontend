import { differenceInCalendarDays } from 'date-fns'

import { credentialEnvironmentName } from
  '../../common/helpers/environment-names.js'
import { progressBar, stackedBars } from '../../common/helpers/usage-charts.js'
import {
  formatCount,
  formatDay,
  formatDayLong,
  formatPercent,
  formatTokens
} from '../../common/helpers/usage-format.js'

/** How many days of a key's use Personal access shows to start with. */
const KEY_USAGE_DAYS = 7

const NEAR_LIMIT = 0.8
const DAY_OF_MONTH_FROM = 8
// The chart series that colour a day, as the Usage charts number them.
const SERIES_WITHIN = 0
const SERIES_NEAR = 3
const SERIES_FULL = 4

const WITHIN = { text: 'Within limit', colour: 'green', series: SERIES_WITHIN }
const NEAR = { text: 'Near the limit', colour: 'orange', series: SERIES_NEAR }
const FULL = { text: 'Limit reached', colour: 'red', series: SERIES_FULL }

function statusOf (share) {
  if (share >= 1) {
    return FULL
  }

  return share >= NEAR_LIMIT ? NEAR : WITHIN
}

// Today is the last day of the period the backend reads.
function usedTodayOf (usage) {
  return usage.byDay.at(-1)?.totalTokens ?? 0
}

function tokensRowOf (allowance, usage) {
  if (!allowance) {
    return null
  }

  const row = { figure: formatCount(allowance) }

  if (!usage) {
    return { ...row, bar: null, status: null, usedToday: null }
  }

  const used = usedTodayOf(usage)
  const share = used / allowance
  const status = statusOf(share)

  return {
    ...row,
    status,
    usedToday: formatCount(used),
    usedShare: formatPercent(share),
    bar: progressBar({
      label:
        `${formatCount(used)} of ${formatCount(allowance)} tokens used ` +
        'today',
      share,
      series: status.series
    })
  }
}

function requestsRowOf (perMinute) {
  return perMinute ? { figure: formatCount(perMinute) } : null
}

function daysLeftText (days) {
  if (days === 0) {
    return 'Ends today'
  }

  return `${days} ${days === 1 ? 'day' : 'days'} left`
}

// The key's own time, from the backend's reading where there is one and from
// the key row where there is not.
function keyRowOf (row, usage, renewalCap, credentialDays) {
  const key = usage?.key
  const expiresAt = key?.expiresAt ?? row.expiresAt

  if (!expiresAt) {
    return null
  }

  const validDays = key?.validDays ?? credentialDays
  const renewed = key?.renewalsUsed ?? row.renewalCount ?? 0
  const cap = key?.renewalCap ?? renewalCap
  const left = Math.max(
    differenceInCalendarDays(new Date(expiresAt), new Date()),
    0
  )

  return {
    figure: daysLeftText(left),
    bar: progressBar({
      label: `${left} of ${validDays} days left`,
      share: (validDays - left) / validDays,
      className: 'app-bar__time'
    }),
    note:
      `A key works for ${validDays} days. Renewed ${renewed} of ${cap} ` +
      'times.'
  }
}

function chartOf (usage, allowance, days) {
  const total = (day) => day.totalTokens
  const share = (day) => (allowance ? total(day) / allowance : 0)
  const reached = allowance
    ? usage.byDay.findLast((day) => total(day) >= allowance)
    : undefined

  return {
    chart: stackedBars({
      label: `Tokens used each day in the last ${days} days`,
      categories: usage.byDay.map((day) => ({
        label: String(Number(day.day.slice(DAY_OF_MONTH_FROM))),
        parts: [{ series: statusOf(share(day)).series, value: total(day) }]
      })),
      format: formatTokens,
      marker: allowance
        ? {
            value: allowance,
            label: `Your allowance, ${formatCount(allowance)} a day`
          }
        : undefined
    }),
    legend: allowance
      ? [
          { series: SERIES_WITHIN, text: 'Under 80% of your allowance' },
          { series: SERIES_NEAR, text: '80% or more' },
          { series: SERIES_FULL, text: 'All of it' }
        ]
      : [],
    table: usage.byDay.map((day) => ({
      label: formatDay(day.day),
      tokens: formatCount(total(day)),
      share: allowance ? formatPercent(share(day)) : null
    })),
    reachedText: reached
      ? `Your key used all of its allowance on ${formatDayLong(reached.day)}.`
      : null,
    tokensTotal: formatTokens(usage.totals.totalTokens),
    requestsTotal: formatCount(usage.totals.requests)
  }
}

/**
 * What Personal access shows of one key's allowance and use: what the model
 * allows (tokens a day and calls a minute, the catalogue's defaults, which the
 * portal shows and does not enforce), what the key has used today against
 * that, how long the key has left, and the tokens used each day. Without a
 * reading of the use, the limits and the key's time still show and the page
 * says the use could not be checked.
 * @param {{_id: string, modelDisplayName: string, expiresAt?: string,
 *   renewalCount?: number}} row - a key row.
 * @param {object | null} usage - the backend's key usage, or null when it
 *   could not be read.
 * @param {{tokensPerDay?: number, requestsPerMinute?: number}} limits - the
 *   model's default limits.
 * @param {number} days - The period read.
 * @param {number} renewalCap - The backend's renewal cap, for a key whose use
 *   could not be read.
 * @param {number} credentialDays - The backend's key lifetime, for a key
 *   whose use could not be read.
 */
function keyUsageRowOf (row, usage, limits, days, renewalCap, credentialDays) {
  return {
    id: row._id,
    modelDisplayName: row.modelDisplayName,
    available: Boolean(usage),
    isMock: usage?.source === 'mock',
    tokensRow: tokensRowOf(limits.tokensPerDay, usage),
    requestsRow: requestsRowOf(limits.requestsPerMinute),
    keyRow: keyRowOf(row, usage, renewalCap, credentialDays),
    ...(usage ? chartOf(usage, limits.tokensPerDay, days) : {})
  }
}

/**
 * The keys whose use can be shown: those that still work. An expired key has
 * no use to show, and a revoked one is not listed at all.
 * @param {object[]} keyRows - from `buildKeyRows`.
 * @returns {object[]}
 */
function workingKeysOf (keyRows) {
  return keyRows.filter((row) => !row.expired)
}

/**
 * The key whose use is shown: the one asked for if it still works, else the
 * first that does, so a key that has since expired or been revoked is quietly
 * replaced rather than refused.
 * @param {object[]} working - from `workingKeysOf`.
 * @param {string | undefined} requestedId - The key asked for.
 * @returns {object | null}
 */
function selectedKeyOf (working, requestedId) {
  return working.find((row) => row._id === requestedId) ?? working[0] ?? null
}

// Keys for one model can coexist in different environments, so a model that
// appears more than once is told apart by where the key was issued and the end
// of the key.
function optionLabelsOf (working) {
  const counts = new Map()

  working.forEach((row) =>
    counts.set(
      row.modelDisplayName,
      (counts.get(row.modelDisplayName) ?? 0) + 1
    )
  )

  return working.map((row) => {
    if (counts.get(row.modelDisplayName) === 1) {
      return row.modelDisplayName
    }

    const apart = [
      credentialEnvironmentName(row),
      row.keyHint ? `ending ${row.keyHint}` : null
    ]
      .filter(Boolean)
      .join(', ')

    return `${row.modelDisplayName} (${apart})`
  })
}

/**
 * The "Key" drop-down of the usage section, listing the keys that still work.
 * @param {object[]} working - from `workingKeysOf`.
 * @param {string} selectedId - The key shown now.
 * @returns {{id: string, name: string, label: string, items: object[]}}
 */
function keySelectOf (working, selectedId) {
  const labels = optionLabelsOf(working)

  return {
    id: 'key',
    name: 'key',
    label: 'Key',
    items: working.map((row, index) => ({
      value: row._id,
      text: labels[index],
      selected: row._id === selectedId
    }))
  }
}

/**
 * Personal access's "Your allowance and usage" section: the use of the key
 * chosen. With no key that still works, `row` is null and `empty` says why and
 * where to get one, so the section is always on the page.
 * @param {{keyRows: object[], selected: object | null, usage: object | null,
 *   limits: Record<string, {tokensPerDay?: number, requestsPerMinute?:
 *   number}>, renewalCap: number, credentialDays: number, days?: number}}
 *   options - `selected` is the key shown, `usage` its reading or null,
 *   `limits` the default limits by model slug, `renewalCap` the backend's
 *   renewal cap.
 */
function keyUsageOf ({
  keyRows,
  selected,
  usage,
  limits,
  renewalCap,
  credentialDays,
  days = KEY_USAGE_DAYS
}) {
  const row = selected
    ? keyUsageRowOf(
      selected,
      usage,
      limits[selected.modelSlug] ?? {},
      days,
      renewalCap,
      credentialDays
    )
    : null

  return {
    days,
    isMock: Boolean(row?.isMock),
    row,
    empty: row ? null : emptyOf(keyRows)
  }
}

function emptyOf (keyRows) {
  return {
    text:
      keyRows.length === 0
        ? 'You do not have a key yet. Once you have one, its allowance ' +
          'and usage show here.'
        : 'Your key has expired. Once you have a new one, its ' +
          'allowance and usage show here.',
    linkText: 'Try a model on your own',
    href: '/connect/shared/start'
  }
}

export {
  KEY_USAGE_DAYS,
  keyUsageRowOf,
  workingKeysOf,
  selectedKeyOf,
  keySelectOf,
  keyUsageOf
}
