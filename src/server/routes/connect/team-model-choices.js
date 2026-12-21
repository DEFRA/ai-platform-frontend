import { apiClient } from '../../common/helpers/api-client.js'
import {
  DEPLOYMENT_FAILURE_STATUSES,
  DEPLOYMENT_REMOVED_STATUS
} from '../../common/helpers/deployment-status.js'
import {
  TEAM_AVAILABILITY,
  isCapacityDuplicate,
  isEligible,
  teamAvailability,
  useCasesList
} from '../models/model-availability.js'

const ACTIVE_STATUS = 'active'

function listedModels (models) {
  return models.filter((model) => !isCapacityDuplicate(model))
}

/**
 * What the model step offers a team: the models that run in the UK or EU and
 * that the target environment can deploy, the models the team already has there
 * (any not removed, which cannot be requested again), those it has (not the
 * ones that failed) with their names, and the
 * names of the models that are not in the UK or EU yet, so the page can say
 * so.
 * @param {import('@hapi/hapi').Request} request
 * @param {{teamSlug: string, environment?: string, readyIn?: string}} journey
 *   - `readyIn` is the environment a model must be ready in for the team to be
 *   offered it (setting up another environment from the first).
 * @returns {Promise<{models: object[], held: Set<string>, has: Set<string>,
 *   heldNames: string[], failedNames: string[], notInRegionsNames:
 *   string[]}>}
 */
async function loadModelChoices (request, { teamSlug, environment, readyIn }) {
  const client = apiClient(request)
  const teamModels = environment
    ? `/v1/models?tier=team&environment=${encodeURIComponent(environment)}`
    : '/v1/models?tier=team'
  const [{ items: offered }, { items: catalogue }, { items: deployments }] =
    await Promise.all([
      client.get(teamModels),
      client.get('/v1/models'),
      client.get(`/v1/teams/${encodeURIComponent(teamSlug)}/deployments`)
    ])
  const ready = new Set(
    deployments
      .filter(
        ({ status, environment: deployed }) =>
          deployed === readyIn && status === ACTIVE_STATUS
      )
      .map(({ modelSlug }) => modelSlug)
  )

  const heldDeployments = deployments.filter(
    ({ status, environment: deployed }) =>
      status !== DEPLOYMENT_REMOVED_STATUS &&
      (!environment || deployed === environment)
  )
  // What the environment already has: not what could not be set up, which it
  // does not have, though the model still cannot be asked for again here.
  const has = new Set(
    heldDeployments
      .filter(({ status }) => !DEPLOYMENT_FAILURE_STATUSES.includes(status))
      .map(({ modelSlug }) => modelSlug)
  )
  const held = new Set(heldDeployments.map(({ modelSlug }) => modelSlug))
  const names = new Map(
    [...catalogue, ...offered].map(({ slug, displayName }) => [
      slug,
      displayName
    ])
  )
  // What the environment could not set up: said on the page, because the
  // model cannot be asked for again while the failed entry is there.
  const failed = new Set(
    heldDeployments
      .filter(({ status }) => DEPLOYMENT_FAILURE_STATUSES.includes(status))
      .map(({ modelSlug }) => modelSlug)
  )

  return {
    models: listedModels(offered).filter(
      (model) =>
        isEligible(model) &&
        teamAvailability(model) === TEAM_AVAILABILITY.inRegions &&
        (!readyIn || ready.has(model.slug))
    ),
    held,
    has,
    heldNames: [...has].map((slug) => names.get(slug) ?? slug),
    failedNames: [...failed].map((slug) => names.get(slug) ?? slug),
    notInRegionsNames: listedModels(catalogue)
      .filter(
        (model) =>
          isEligible(model) &&
          teamAvailability(model) === TEAM_AVAILABILITY.notInRegions
      )
      .map(({ displayName }) => displayName)
  }
}

/**
 * GOV.UK checkbox items: one for each model the environment does not have yet,
 * with its use cases as a hint. A model it already has is not a checkbox (the
 * page names it in a line of its own).
 * @param {{models: object[], held: Set<string>}} choices
 * @param {string[]} selected - Slugs to tick.
 * @returns {object[]}
 */
function buildModelCheckboxes ({ models, held }, selected) {
  return models
    .filter(({ slug }) => !held.has(slug))
    .map((model) => {
      const useCases = useCasesList(model.useCases)

      return {
        value: model.slug,
        text: model.displayName,
        hint: useCases ? { text: useCases } : undefined,
        checked: selected.includes(model.slug)
      }
    })
}

/**
 * The slugs a person can pick: on offer and not already the team's.
 * @param {{models: object[], held: Set<string>}} choices
 * @returns {string[]}
 */
function pickableSlugs ({ models, held }) {
  return models.map(({ slug }) => slug).filter((slug) => !held.has(slug))
}

/**
 * The chosen slugs that are not on offer: not in the catalogue, or already
 * the team's. The form only ever posts offered ones.
 * @param {{models: object[], held: Set<string>}} choices
 * @param {string[]} chosen
 * @returns {string[]}
 */
function unavailableSlugs (choices, chosen) {
  const pickable = new Set(pickableSlugs(choices))

  return chosen.filter((slug) => !pickable.has(slug))
}

/**
 * The names of the models not in the UK or EU yet, as the model step's inset
 * says it, or null when there are none.
 * @param {string[]} names
 * @returns {string | null}
 */
function notInRegionsSentence (names) {
  if (names.length === 0) {
    return null
  }

  return (
    `${joinNames(names)} ${names.length === 1 ? 'is' : 'are'} not ` +
    'available to teams in the UK or EU yet.'
  )
}

/**
 * Names as one phrase: "A", "A and B", "A, B and C".
 * @param {string[]} names
 * @returns {string}
 */
function joinNames (names) {
  if (names.length < 2) {
    return names.join('')
  }

  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/**
 * The line that names what the environment already has, or null when it has
 * none.
 * @param {string} environmentName
 * @param {string[]} names
 * @returns {string | null}
 */
function alreadyHasSentence (environmentName, names) {
  return names.length > 0
    ? `${environmentName} already has ${joinNames(names)}.`
    : null
}

/**
 * The line that says which models could not be set up, or null when none
 * failed.
 * @param {string[]} names
 * @returns {string | null}
 */
function couldNotBeSetUpSentence (names) {
  return names.length > 0
    ? `${joinNames(names)} could not be set up.`
    : null
}

/**
 * Why the page offers nothing when no model has failed and the environment
 * has not got every model: nothing else is on offer for it.
 * @param {string} environmentName
 * @param {boolean} hasSome - Whether the environment already has a model.
 * @returns {string}
 */
function nothingOnOfferSentence (environmentName, hasSome) {
  return `No ${hasSome ? 'other ' : ''}models can be added in ` +
    `${environmentName} yet.`
}

export {
  loadModelChoices,
  buildModelCheckboxes,
  pickableSlugs,
  unavailableSlugs,
  notInRegionsSentence,
  alreadyHasSentence,
  couldNotBeSetUpSentence,
  nothingOnOfferSentence,
  joinNames
}
