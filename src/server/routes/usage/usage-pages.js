// What is left of the old Overview/Costs/Carbon tabs (usage/controller.js):
// their pages moved to the team's one Usage page (sheet 06,
// src/server/routes/teams/usage-view.js). The costs CSV export is not yet
// part of it (an open item: see the C2 build notes), so it still reads the
// team-wide overview this file's shape was built for.

/**
 * The costs as a CSV, one row for each environment and model, for the month so
 * far.
 * @param {object} overview - The backend's answer.
 * @returns {string}
 */
function costsCsvOf (overview) {
  const header = [
    'Month',
    'Model',
    'Requests',
    'Input tokens',
    'Output tokens',
    `Estimated cost (${overview.costBasis.currency})`
  ]
  const rows = overview.current.byModel.map((model) => [
    overview.month.key,
    model.modelSlug,
    model.requests,
    model.promptTokens,
    model.completionTokens,
    model.cost === null ? '' : model.cost.toFixed(2)
  ])

  return [header, ...rows]
    .map((row) => row.map((cell) => csvCell(cell)).join(','))
    .join('\r\n')
    .concat('\r\n')
}

// A cell that starts with = + - or @ is read by a spreadsheet as a formula, so
// it is quoted and given a leading apostrophe.
function csvCell (value) {
  const text = String(value)
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text

  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export {
  costsCsvOf
}
