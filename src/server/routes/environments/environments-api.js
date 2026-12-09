import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'

// The backend's team routes for the Environments and deployments section. Each
// call carries the team (its slug or id) in its path, and the backend answers
// for that team's members only: a person who is not a member gets 404, with
// nothing about the team.

function teamPath (teamRef) {
  return `/v1/teams/${encodeURIComponent(teamRef)}`
}

/**
 * Every environment this instance offers, for one team, with its models,
 * limits, applications and latest change.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef - The team's slug or id.
 * @returns {Promise<{team: {id: string, slug: string, name: string},
 *   environments: object[]}>}
 */
function readTeamEnvironments (request, teamRef) {
  return apiClient(request).get(`${teamPath(teamRef)}/environments`)
}

/**
 * One environment of a team in full, with the bounds its limits may be
 * changed within and the limits a change in progress will set.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef
 * @param {string} environment - The environment's registry code.
 * @returns {Promise<object>}
 */
function readTeamEnvironment (request, teamRef, environment) {
  return apiClient(request).get(
    `${teamPath(teamRef)}/environments/${encodeURIComponent(environment)}`
  )
}

/**
 * A team's changes to its files, newest first.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef
 * @param {{environment?: string, status?: 'open' | 'recent', limit?: number}}
 *   filters
 * @returns {Promise<{items: object[]}>}
 */
function readTeamOperations (request, teamRef, filters) {
  const query = new URLSearchParams(filters).toString()

  return apiClient(request).get(`${teamPath(teamRef)}/operations?${query}`)
}

/**
 * Asks for one environment's limits to be changed: one operation on the
 * team's file. The key makes asking again with the same answers the same
 * request.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef
 * @param {string} environment
 * @param {{tokensPerMinute: number, requestsPerMinute: number}} limits
 * @param {string} idempotencyKey
 * @returns {Promise<{operation: object}>}
 */
function putTeamLimits (request, teamRef, environment, limits, idempotencyKey) {
  return apiClient(request).put(
    `${teamPath(teamRef)}/environments/` +
      `${encodeURIComponent(environment)}/limits`,
    limits,
    { idempotencyKey }
  )
}

/**
 * A team's usage in one environment over the last `days` days: counts and an
 * estimated cost, in total, for each day and for each model. Any member reads
 * it; the backend answers for the person's own team only.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef
 * @param {string} environment - The environment's registry code.
 * @param {number} days - 7, 30 or 90.
 * @returns {Promise<{teamId: string, environment: string, source:
 *   'log-analytics'|'mock', period: {from: string, to: string, days: number},
 *   costBasis: {estimate: boolean, currency: string, priceVersion: string},
 *   totals: object, byDay: object[], byModel: object[], unpricedModels:
 *   string[]}>}
 */
function readTeamUsage (request, teamRef, environment, days) {
  return apiClient(request).get(
    `${teamPath(teamRef)}/environments/` +
      `${encodeURIComponent(environment)}/usage?days=${days}`
  )
}

/**
 * When the platform team disabled or enabled a team, newest first: what
 * changed and when, never why or by whom.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef
 * @param {{environment?: string, limit?: number}} filters
 * @returns {Promise<{items: Array<{change: 'disabled' | 'enabled',
 *   environments: string[], at: string}>}>}
 */
function readTeamStatusChanges (request, teamRef, filters) {
  const query = new URLSearchParams(filters).toString()

  return apiClient(request).get(`${teamPath(teamRef)}/status-changes?${query}`)
}

/**
 * Adds a client secret to the team's registration in one environment (an
 * admin): 201 with the credential and the secret, shown once, or 200 with the
 * credential alone when the key was used for this request already. The key
 * makes asking again the same request. A `name` (already validated, 1 to 30
 * characters) is sent as the body; without one there is no body.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef
 * @param {string} environment
 * @param {string} idempotencyKey
 * @param {string} [name] - A short name to tell the secret apart.
 * @returns {Promise<{credential: {id: string, keyHint: string, expiresAt:
 *   string | null, environment: string, name: string | null}, secret?:
 *   string}>}
 */
function postTeamClientSecret (
  request,
  teamRef,
  environment,
  idempotencyKey,
  name
) {
  return apiClient(request).post(
    `${teamPath(teamRef)}/environments/` +
      `${encodeURIComponent(environment)}/client-secrets`,
    name ? { name } : undefined,
    { idempotencyKey }
  )
}

/**
 * One change to a team's files, as the backend gives it.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef
 * @param {string} operationId
 * @returns {Promise<object>}
 */
function readTeamOperation (request, teamRef, operationId) {
  return apiClient(request).get(
    `${teamPath(teamRef)}/operations/${encodeURIComponent(operationId)}`
  )
}

/**
 * A dry run of federating an application: for each environment asked for, null
 * or the code it would be refused with. Changes nothing.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef
 * @param {object} application - `{host, service | principalId, name,
 *   environments}`.
 * @returns {Promise<{environments: Array<{environment: string, code: string |
 *   null}>}>}
 */
function checkTeamFederation (request, teamRef, application) {
  return apiClient(request).post(
    `${teamPath(teamRef)}/federations/check`,
    application
  )
}

/**
 * Federates an application in each environment asked for: one operation per
 * environment. The key makes asking again with the same answers the same
 * request. Nothing is queued when any environment is refused.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef
 * @param {object} application
 * @param {string} idempotencyKey
 * @returns {Promise<{federations: Array<{environment: string, id: string,
 *   status: string, operationId: string}>}>}
 */
function postTeamFederations (request, teamRef, application, idempotencyKey) {
  return apiClient(request).post(
    `${teamPath(teamRef)}/federations`,
    application,
    { idempotencyKey }
  )
}

function applicationPath (teamRef, environment, federationId) {
  return (
    `${teamPath(teamRef)}/environments/` +
    `${encodeURIComponent(environment)}/federations/` +
    `${encodeURIComponent(federationId)}`
  )
}

/**
 * Changes one environment's application (an admin): a CDP application's
 * service, or an Azure one's principal ID and name.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef
 * @param {{environment: string, federationId: string}} target
 * @param {{service?: string, principalId?: string, name?: string}} change
 * @param {string} idempotencyKey
 * @returns {Promise<{federation: object, operationId: string}>}
 */
function patchTeamFederation (
  request,
  teamRef,
  { environment, federationId },
  change,
  idempotencyKey
) {
  return apiClient(request).patch(
    applicationPath(teamRef, environment, federationId),
    change,
    { idempotencyKey }
  )
}

/**
 * Removes one environment's application (an admin).
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamRef
 * @param {{environment: string, federationId: string}} target
 * @returns {Promise<{federation: object}>}
 */
function deleteTeamFederation (
  request,
  teamRef,
  { environment, federationId }
) {
  return apiClient(request).del(
    applicationPath(teamRef, environment, federationId)
  )
}

/**
 * Whether the backend could not be reached or failed, so a page says it is
 * unavailable just now and the person can try again.
 * @param {unknown} error
 * @returns {boolean}
 */
function isUnavailable (error) {
  return (
    error instanceof ApiError &&
    error.statusCode >= statusCodes.internalServerError
  )
}

export {
  readTeamEnvironments,
  readTeamEnvironment,
  readTeamOperations,
  putTeamLimits,
  readTeamUsage,
  readTeamStatusChanges,
  postTeamClientSecret,
  readTeamOperation,
  checkTeamFederation,
  postTeamFederations,
  patchTeamFederation,
  deleteTeamFederation,
  isUnavailable
}
