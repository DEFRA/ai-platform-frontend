import { environmentName } from '../../common/helpers/environment-names.js'
import { formatCount } from '../../common/helpers/usage-format.js'

const CALLS_REFUSED = 'calls-refused'
// The backend counts refused calls over the last 7 days (its attention
// window), which a dated list calls "This week".
const THIS_WEEK = 'This week'

function usageUrl (slug) {
  return `/teams/${encodeURIComponent(slug)}/usage`
}

function refusedItem (item, attention) {
  const count = attention.count

  return {
    date: THIS_WEEK,
    text:
      `${formatCount(count)} ${count === 1 ? 'call' : 'calls'} refused ` +
      'for going over the limit',
    href: usageUrl(item.slug),
    context: `${item.name}, ${environmentName(attention.environment)}`
  }
}

/**
 * What Home takes from the person's usage this month (spec 01): for each team
 * that can be read the tokens it used, and an item for the calls it refused
 * for going over the limit, linked to its Usage page. A team that could not be
 * read has no tokens here, so its row says so.
 * @param {{items: object[]}} summary - `/v1/users/me/usage`.
 * @returns {{attention: Array<{date: string, text: string, href: string,
 *   context: string}>, tokensBySlug: Map<string, string>}}
 */
function homeUsageOf (summary) {
  const ready = summary.items.filter((item) => item.available)

  return {
    attention: ready.flatMap((item) =>
      item.attention
        .filter(({ kind }) => kind === CALLS_REFUSED)
        .map((attention) => refusedItem(item, attention))
    ),
    tokensBySlug: new Map(
      ready.map((item) => [item.slug, formatCount(item.totals.tokens)])
    )
  }
}

export {
  homeUsageOf
}
