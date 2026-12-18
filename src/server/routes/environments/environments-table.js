import { teamEnvironmentList, environmentPageUrl } from
  '../../common/helpers/environment-names.js'
import { joinNames } from '../connect/team-model-choices.js'
import { summariseModels } from '../teams/team-list.js'

function plural (count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

// "1 client secret, 2 connected applications": a part that is zero is left
// out, and "None yet" says there is nothing to connect with.
function waysToConnect (summary) {
  const secrets = summary.clientSecrets?.used ?? 0
  const applications = summary.applications?.used ?? 0
  const parts = [
    ...(secrets > 0 ? [plural(secrets, 'client secret')] : []),
    ...(applications > 0 ? [plural(applications, 'connected application')] : [])
  ]

  return parts.length > 0 ? parts.join(', ') : 'None yet'
}

// A name after the first reads in lower case: "Test, pre-production and
// production".
function sentenceCase (names) {
  return names.map((name, index) =>
    index === 0 ? name : name.charAt(0).toLowerCase() + name.slice(1)
  )
}

/**
 * The sentence under the table for the environments a team cannot use yet,
 * built from the slots: "Test, pre-production and production are not
 * available yet." Null when every slot is available.
 * @param {Array<{name: string, available: boolean}>} slots
 * @returns {string | null}
 */
function notAvailableSentence (slots) {
  const names = slots
    .filter(({ available }) => !available)
    .map(({ name }) => name)

  if (names.length === 0) {
    return null
  }

  const verb = names.length === 1 ? 'is' : 'are'

  return `${joinNames(sentenceCase(names))} ${verb} not available yet.`
}

function row (slot, summary, { team, modelNames }) {
  const base = {
    code: slot.environment,
    name: slot.name,
    href: environmentPageUrl(team.slug, slot.environment)
  }

  if (!summary) {
    return { ...base, models: null, ways: 'Not available just now' }
  }

  if (!summary.setUp) {
    return { ...base, models: [], ways: 'None yet' }
  }

  return {
    ...base,
    models: summariseModels(summary.models.items, modelNames),
    ways: waysToConnect(summary)
  }
}

/**
 * The Environments table of Overview and of the Environments list (spec 03):
 * a row for each environment the team can use, with its models and the ways
 * to connect to it, and the sentence for those it cannot use yet.
 * @param {object} params
 * @param {{slug: string}} params.team
 * @param {object[]} params.summaries - The backend's environments.
 * @param {Record<string, string>} params.modelNames - Display names by slug.
 * @returns {{rows: object[], notAvailable: string | null, hasModels:
 *   boolean}}
 */
function buildEnvironmentsTable ({ team, summaries, modelNames }) {
  const slots = teamEnvironmentList()
  const rows = slots
    .filter(({ available }) => available)
    .map((slot) =>
      row(
        slot,
        summaries.find(({ environment }) => environment === slot.environment),
        { team, modelNames }
      )
    )

  return {
    rows,
    notAvailable: notAvailableSentence(slots),
    hasModels: rows.some(({ models }) => (models ?? []).length > 0)
  }
}

export {
  buildEnvironmentsTable
}
