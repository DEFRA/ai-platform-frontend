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
 * @typedef {object} TeamUsage
 * @property {string} source - "mock" when the figures are examples.
 * @property {{from: string, to: string, days: number}} period
 * @property {{currency: string}} costBasis
 * @property {UsageTotals} totals
 * @property {Array<{day: string, totalTokens: number}>} byDay
 * @property {Array<UsageTotals & {modelSlug: string}>} byModel
 * @property {string[]} unpricedModels - The slugs of models with no price.
 */

/**
 * @typedef {object} UsageTotals
 * @property {number} requests
 * @property {number} totalTokens
 * @property {number | null} estimatedCost - `null` when a model has no price.
 */

/**
 * @typedef {object} UsageViewContext
 * @property {string} teamSlug
 * @property {Record<string, string>} modelNames - Display names by slug.
 */

/**
 * The view model for a team's Usage page. There is no forecast, as the period
 * is a rolling window, and no carbon, as the backend endpoint does not return
 * it.
 * @param {TeamUsage} usage
 * @param {UsageViewContext} context
 * @returns {object}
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
