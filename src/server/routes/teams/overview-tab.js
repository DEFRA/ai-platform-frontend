import { apiClient } from '../../common/helpers/api-client.js'
import { datedListDate } from '../../common/helpers/dated-list-date.js'
import {
  defaultTeamEnvironment,
  environmentName,
  environmentPageUrl,
  teamEnvironmentsUrl
} from '../../common/helpers/environment-names.js'
import { isDeployLocked } from '../../common/helpers/team-lock.js'
import { joinNames } from '../connect/team-model-choices.js'
import { deployUrl } from '../environments/environment-view.js'
import {
  readTeamEnvironments,
  readTeamOperations,
  readTeamStatusChanges
} from '../environments/environments-api.js'
import { buildEnvironmentsTable } from '../environments/environments-table.js'
import { buildOperationItem } from '../environments/operation-view.js'
import {
  RECENT_CHANGES,
  buildStatusChangeRows
} from '../environments/recent-changes.js'
import { failedModelItems } from './attention.js'
import { maskIfAddress } from './team-view.js'

// A change's words (spec 03): "{model} added", "{application} connected".
const NO_LOCK = { teamDisabled: false, disabledEnvironments: [] }
const MODEL_CHANGES = { add: 'added', remove: 'removed' }
const APPLICATION_CHANGES = {
  add: 'connected',
  change: 'changed',
  remove: 'removed'
}

function changePhrase (change) {
  if (change.kind === 'limits') {
    return 'Limits changed'
  }

  const verb = APPLICATION_CHANGES[change.change] ?? 'changed'

  return change.application?.name
    ? `${change.application.name} ${verb}`
    : 'Applications changed'
}

// What an operation did, named: "GPT-4o added", "flood-risk-api connected".
// The models it added or removed are grouped, "GPT-4o and GPT-4.1 nano
// added"; a name is never changed in case, so a phrase after another keeps
// its capital.
function changeTitle (operation, modelNames) {
  const changes = operation.changes ?? []
  const modelsByVerb = new Map()

  for (const change of changes.filter(({ kind }) => kind === 'model')) {
    const verb = MODEL_CHANGES[change.change] ?? 'changed'

    modelsByVerb.set(verb, [
      ...(modelsByVerb.get(verb) ?? []),
      modelNames[change.modelSlug] ?? change.modelSlug
    ])
  }

  const phrases = [
    ...[...modelsByVerb].map(
      ([verb, names]) => `${joinNames(names)} ${verb}`
    ),
    ...changes
      .filter(({ kind }) => kind !== 'model')
      .map((change) => changePhrase(change))
  ]

  return phrases.length > 0 ? joinNames(phrases) : 'Environment changed'
}

function operationItem (team, operation, modelNames, now) {
  const item = buildOperationItem(operation, { modelNames })
  const by = maskIfAddress(operation.requestedBy?.name)
  // Completed-tense wording ("GPT-4o added") only for a change that actually
  // took effect; otherwise say what was requested ("Deploy GPT-4o") and its
  // real status, so a failed, in-progress or never-applied change is never
  // read as done.
  const text = item.completed
    ? changeTitle(operation, modelNames)
    : item.change
  const state = item.completed ? '' : `. ${item.result.text}`
  const environmentLabel = environmentName(operation.environment)
  const byPhrase = by ? `, by ${by}` : ''

  return {
    at: operation.createdAt,
    date: datedListDate(operation.createdAt, now),
    text,
    href: environmentPageUrl(team.slug, operation.environment),
    context: `${environmentLabel}${byPhrase}${state}`
  }
}

function statusChangeItem (row, now) {
  return {
    at: row.createdAt,
    date: datedListDate(row.createdAt, now),
    text: row.change,
    context: row.environmentName ?? undefined
  }
}

/**
 * Recent changes as a dated list (spec 03), newest first: the team's changes
 * to its files, named, with the environment and who asked, and the platform
 * team's disable and enable of it. A status change has no link and no name:
 * the team is never told by whom.
 * @param {object} params
 * @param {{slug: string}} params.team
 * @param {object[]} params.operations - The team's recent operations.
 * @param {object[]} params.statusChanges - The team's status changes.
 * @param {Record<string, string>} params.modelNames
 * @param {Date} [params.now]
 * @returns {Array<{date: string, text: string, href?: string, context?:
 *   string}>}
 */
function buildRecentItems ({
  team,
  operations,
  statusChanges,
  modelNames,
  now = new Date()
}) {
  // Newest first. Array sort is stable, so the same time keeps the order given
  // (operations, then status changes).
  return [
    ...operations.map((operation) =>
      operationItem(team, operation, modelNames, now)
    ),
    ...buildStatusChangeRows(statusChanges).map((row) =>
      statusChangeItem(row, now)
    )
  ]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, RECENT_CHANGES)
    .map(({ at, ...item }) => item)
}

/**
 * What Overview shows of a team (spec 03): the Environments table, what needs
 * attention (models that could not be set up) and the recent changes. A list
 * whose read failed is left out, as an empty one is.
 * @param {object} params
 * @param {{slug: string, name: string}} params.team
 * @param {object[]} params.summaries - The backend's environments.
 * @param {Record<string, string>} params.modelNames
 * @param {object[] | null} params.deployments - The team's deployments.
 * @param {object[] | null} params.operations - Its recent operations.
 * @param {object[] | null} params.statusChanges
 * @param {Date} [params.now]
 * @returns {object}
 */
function buildOverviewTab ({
  team,
  summaries,
  modelNames,
  deployments,
  operations,
  statusChanges,
  lock = NO_LOCK,
  now
}) {
  const environment = defaultTeamEnvironment()

  return {
    ...buildEnvironmentsTable({ team, summaries, modelNames }),
    environmentsUrl: teamEnvironmentsUrl(team.slug),
    deployUrl: deployUrl(team),
    deployLocked: isDeployLocked(
      lock,
      environment,
      summaries.find((summary) => summary.environment === environment)
    ),
    attention: failedModelItems(
      team,
      deployments ?? [],
      modelNames,
      (environmentLabel) => environmentLabel
    ),
    recent: buildRecentItems({
      team,
      operations: operations ?? [],
      statusChanges: statusChanges ?? [],
      modelNames,
      now
    })
  }
}

function fulfilledValue (outcome) {
  return outcome.status === 'fulfilled' ? outcome.value : null
}

/**
 * Overview of a team: what it has in each environment, what needs attention
 * and what changed lately. The environments are what the page is about, so a
 * failure to read them is said on the page rather than shown as a team with
 * nothing; the other reads only add to it, so a failure leaves that part out.
 * @param {import('@hapi/hapi').Request} request
 * @param {{slug: string}} team
 * @returns {Promise<{unavailable: boolean, environmentsUrl: string} &
 *   Partial<ReturnType<typeof buildOverviewTab>>>}
 */
async function loadOverviewTab (request, team, lock) {
  const client = apiClient(request)
  const [environments, catalogue, deployments, operations, statusChanges] =
    await Promise.allSettled([
      readTeamEnvironments(request, team.slug),
      client.get('/v1/models?includeIneligible=true'),
      client.get(`/v1/teams/${encodeURIComponent(team.slug)}/deployments`),
      readTeamOperations(request, team.slug, {
        status: 'recent',
        limit: RECENT_CHANGES
      }),
      readTeamStatusChanges(request, team.slug, { limit: RECENT_CHANGES })
    ])

  for (const failed of [
    environments,
    catalogue,
    deployments,
    operations,
    statusChanges
  ]) {
    if (failed.status === 'rejected') {
      request.logger.warn(
        { err: failed.reason },
        'Could not read part of the team Overview'
      )
    }
  }

  if (environments.status === 'rejected') {
    return {
      unavailable: true,
      environmentsUrl: teamEnvironmentsUrl(team.slug),
      deployUrl: deployUrl(team),
      deployLocked: isDeployLocked(lock ?? NO_LOCK, defaultTeamEnvironment())
    }
  }

  return {
    unavailable: false,
    ...buildOverviewTab({
      team,
      summaries: environments.value.environments,
      modelNames: Object.fromEntries(
        (fulfilledValue(catalogue)?.items ?? []).map((model) => [
          model.slug,
          model.displayName
        ])
      ),
      deployments: fulfilledValue(deployments)?.items ?? null,
      operations: fulfilledValue(operations)?.items ?? null,
      statusChanges: fulfilledValue(statusChanges)?.items ?? null,
      lock
    })
  }
}

export {
  buildOverviewTab,
  buildRecentItems,
  loadOverviewTab
}
