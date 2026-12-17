import { credentialEnvironmentName } from
  '../../common/helpers/environment-names.js'
import {
  formatCount,
  formatDay,
  formatPercent
} from '../../common/helpers/usage-format.js'

/** How many days of a key's use Your keys shows. */
const KEY_USAGE_DAYS = 7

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
 * The "Key" select of the usage section, listing the keys that still work.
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

function allowanceTextOf ({ tokensPerDay, requestsPerMinute }) {
  return tokensPerDay && requestsPerMinute
    ? `You can use ${formatCount(tokensPerDay)} tokens a day and make ` +
        `${formatCount(requestsPerMinute)} calls a minute.`
    : null
}

// The last day the backend reads is today, and the table says so.
function dayRowsOf (usage, allowance) {
  return usage.byDay.map((day, index) => ({
    label:
      index === usage.byDay.length - 1
        ? `${formatDay(day.day)}, today`
        : formatDay(day.day),
    tokens: formatCount(day.totalTokens),
    share: allowance ? formatPercent(day.totalTokens / allowance) : null
  }))
}

/**
 * What Your keys shows of the use of the key chosen: what the model allows (the
 * catalogue's defaults, which the portal shows and does not enforce) and a
 * table of the tokens used each day against the daily allowance. Without a
 * reading of the use, the allowance still shows and the page says the use could
 * not be checked. With no key that still works there is nothing to show.
 * @param {{selected: object | null, usage: object | null, limits:
 *   Record<string, {tokensPerDay?: number, requestsPerMinute?: number}>}}
 *   options - `selected` is the key shown, `usage` its reading or null,
 *   `limits` the default limits by model slug.
 * @returns {object | null}
 */
function keyUsageOf ({ selected, usage, limits }) {
  if (!selected) {
    return null
  }

  const allowance = limits[selected.modelSlug] ?? {}

  return {
    modelDisplayName: selected.modelDisplayName,
    allowanceText: allowanceTextOf(allowance),
    isMock: usage?.source === 'mock',
    hasShare: Boolean(allowance.tokensPerDay),
    available: Boolean(usage),
    rows: usage ? dayRowsOf(usage, allowance.tokensPerDay) : []
  }
}

export {
  KEY_USAGE_DAYS,
  workingKeysOf,
  selectedKeyOf,
  keySelectOf,
  keyUsageOf
}
