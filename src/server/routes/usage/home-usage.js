import {
  formatCarbon,
  formatMonthLong,
  formatTokens
} from '#/server/common/helpers/usage-format.js'
import {
  attentionOf,
  COST_LABEL,
  FORECAST_NOTE,
  shortMoney
} from './usage-pages.js'

/** How many teams Home shows as boxes, busiest first. */
const HOME_TEAMS = 4

// A team's box on Home: the tokens it used this month, its name linked to its
// usage, and what that cost so far and is forecast to cost.
function homeTeamCardOf(item) {
  const currency = item.costBasis.currency
  const forecast =
    item.forecast.cost === null
      ? ''
      : `, forecast ${shortMoney(item.forecast.cost, currency)}`

  return {
    value: formatTokens(item.totals.tokens),
    label: item.name,
    href: `/usage/${encodeURIComponent(item.slug)}`,
    note: `Estimated cost ${shortMoney(item.totals.cost, currency)}${forecast}`
  }
}

// The figures of the one team a person has: tokens, cost and, once agreed,
// carbon.
function homeSingleTeamCardsOf(item, monthName) {
  const currency = item.costBasis.currency
  const month = monthName.split(' ')[0]

  return [
    {
      value: formatTokens(item.totals.tokens),
      label: 'Tokens used',
      note: `1 to ${item.month.daysElapsed} ${month}`
    },
    {
      value: shortMoney(item.totals.cost, currency),
      label: COST_LABEL,
      note:
        item.forecast.cost === null
          ? null
          : `Forecast ${shortMoney(item.forecast.cost, currency)} for ${month}`
    },
    ...(item.carbonBasis.enabled
      ? [
          {
            value: formatCarbon(item.totals.carbonKg),
            label: 'Carbon (CO\u2082e), estimated',
            note:
              item.forecast.carbonKg === null
                ? null
                : `Forecast ${formatCarbon(item.forecast.carbonKg)} ${FORECAST_NOTE}`
          }
        ]
      : [])
  ]
}

function homeIntroOf(ready, monthName) {
  const month = monthName ?? 'this month'

  if (ready.length === 1) {
    return `A short overview of what ${ready[0].name} has used so far in ${month}.`
  }

  return ready.length > HOME_TEAMS
    ? `A short overview of the four teams that have used the most tokens so far in ${month}.`
    : `A short overview of what your teams have used so far in ${month}.`
}

/**
 * What Home shows of usage: boxes for the four teams that used the most tokens
 * this month (the figures of the team itself when there is one), a link to the
 * Usage pages for more, and each team's attention items.
 * @param {{items: object[]}} summary
 */
export function homeUsageOf(summary) {
  const ready = summary.items.filter((item) => item.available)

  if (summary.items.length === 0) {
    return null
  }

  const first = ready[0]
  const monthName = first ? formatMonthLong(first.month.key) : null
  const busiest = ready
    .toSorted(
      (a, b) =>
        b.totals.tokens - a.totals.tokens || a.name.localeCompare(b.name)
    )
    .slice(0, HOME_TEAMS)
  const single = ready.length === 1

  return {
    monthName,
    link: single
      ? {
          href: `/usage/${encodeURIComponent(first.slug)}`,
          text: `See everything on the Usage page for ${first.name}`
        }
      : {
          href: '/usage',
          text:
            ready.length > HOME_TEAMS
              ? 'See every team and all the detail on the Usage page'
              : 'See all the detail on the Usage page'
        },
    intro: homeIntroOf(ready, monthName),
    isMock: ready.some((item) => item.source === 'mock'),
    cards: single
      ? homeSingleTeamCardsOf(first, monthName)
      : busiest.map(homeTeamCardOf),
    unavailable: summary.items
      .filter((item) => !item.available)
      .map((item) => item.name),
    attention: ready.flatMap((item) =>
      item.attention.map((one) => {
        const words = attentionOf(one, item.slug)

        return { ...words, text: `${item.name}: ${words.text}` }
      })
    )
  }
}
