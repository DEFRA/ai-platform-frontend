import { periodSelectOf } from '../../common/helpers/filter-bar.js'
import { valueBars } from '../../common/helpers/usage-charts.js'
import {
  formatCost,
  formatCount,
  formatDay,
  periodText
} from '../../common/helpers/usage-format.js'
import { teamUsageUrl } from './team-view.js'

/**
 * What the team Usage page shows (sheet 06), from what the backend answered
 * for the team's one environment over the chosen period: the period in
 * words, a bar chart of the tokens of each day with the same numbers in a
 * table, a table of each model, and the cost. There is no "so far"/forecast
 * split and no month name: the period is a complete, already-elapsed window
 * (the last 7, 30 or 90 days), not a calendar month, so a projection forward
 * would not mean anything. Carbon is left out: the figures this page reads
 * from (`GET .../environments/{environment}/usage`) do not compute it, only
 * the team-wide overview does (which this page does not use, see the C2
 * build notes). The period select posts to its own form (6.9): no
 * auto-submit, a grey "Show" button always shown, not the shared
 * `filterBar` partial, which still auto-submits.
 * @param {{source: string, period: {from: string, to: string, days: number},
 *   costBasis: {currency: string}, totals: object, byDay: object[], byModel:
 *   object[], unpricedModels: string[]}} usage
 * @param {{teamSlug: string, modelNames: Record<string, string>}} context
 */
function usageViewOf (usage, { teamSlug, modelNames }) {
  const { currency } = usage.costBasis
  const hasUsage = usage.totals.requests > 0

  return {
    isMock: usage.source === 'mock',
    hasUsage,
    formAction: teamUsageUrl(teamSlug),
    periodSelect: periodSelectOf(usage.period.days),
    tokensSentence:
      `${formatCount(usage.totals.totalTokens)} tokens from ` +
      `${periodText(usage.period)}.`,
    costSentence:
      typeof usage.totals.estimatedCost === 'number'
        ? `About ${formatCost(usage.totals.estimatedCost, currency)} in the ` +
          `last ${usage.period.days} days.`
        : `The estimated cost for the last ${usage.period.days} days is not ` +
          'available.',
    noUsageText: `No usage in the last ${usage.period.days} days.`,
    unpricedModels: usage.unpricedModels.map(
      (slug) => modelNames[slug] ?? slug
    ),
    dayChart: hasUsage
      ? valueBars({
        categories: usage.byDay.map((day) => ({
          label: formatDay(day.day),
          value: day.totalTokens
        })),
        format: formatCount
      })
      : null,
    dayTable: usage.byDay.map((day) => ({
      label: formatDay(day.day),
      tokens: formatCount(day.totalTokens)
    })),
    byModel: usage.byModel.map((model) => ({
      model: modelNames[model.modelSlug] ?? model.modelSlug,
      tokens: formatCount(model.totalTokens),
      calls: formatCount(model.requests),
      cost: formatCost(model.estimatedCost, currency)
    }))
  }
}

export {
  usageViewOf
}
