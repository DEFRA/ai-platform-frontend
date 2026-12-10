import { randomUUID } from 'node:crypto'

import { derivedIdempotencyKey } from '../../common/helpers/idempotency-key.js'

// A disable is one call for each environment, each with an
// `Idempotency-Key` the backend takes as a version 4 UUID. The reason page
// carries a key it was issued with; the key sent for an environment is made
// from the session, the team, the action, the environment, the page's key and
// the reason (an HMAC, in the shared `idempotency-key` helper), so a retry of
// the same form with the same reason sends the same key and the backend does
// it once, another reason from the same page has a key of its own (the
// backend refuses the same key for a different request), and nothing is kept
// in the session.

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * A new key for a page that is shown.
 * @returns {string}
 */
function issueFormKey () {
  return randomUUID()
}

/**
 * The key a form came back with, when it is a UUID, and otherwise a new one.
 * @param {unknown} offered
 * @returns {string}
 */
function carryFormKey (offered) {
  return typeof offered === 'string' && UUID_PATTERN.test(offered)
    ? offered.toLowerCase()
    : issueFormKey()
}

/**
 * The `Idempotency-Key` for a Disable team: one call for the whole team, so
 * the key is made from the session, the team, the page's key and the reason.
 * @param {import('@hapi/hapi').Request} request
 * @param {object} operation
 * @param {string} operation.teamId
 * @param {string} operation.formKey - The key the reason page was issued with.
 * @param {string} operation.reason - The reason, as sent.
 * @returns {string}
 */
function teamDisableKey (request, { teamId, formKey, reason }) {
  return derivedIdempotencyKey([
    'admin-team-disable',
    request.yar.id,
    teamId,
    formKey,
    reason
  ])
}

/**
 * The `Idempotency-Key` for revoking one secret: made from the session, the
 * team, the environment, the secret, the page's key and the reason, so a retry
 * of the same form sends the same key and another secret or reason has a key
 * of its own.
 * @param {import('@hapi/hapi').Request} request
 * @param {object} operation
 * @param {string} operation.teamId
 * @param {string} operation.environment
 * @param {string} operation.credentialId
 * @param {string} operation.formKey - The key the page was issued with.
 * @param {string} operation.reason - The reason, as sent.
 * @returns {string}
 */
function secretRevokeKey (
  request,
  { teamId, environment, credentialId, formKey, reason }
) {
  return derivedIdempotencyKey([
    'admin-secret-revoke',
    request.yar.id,
    teamId,
    environment,
    credentialId,
    formKey,
    reason
  ])
}

/**
 * The `Idempotency-Key` for removing one federated application: made from the
 * session, the team, the environment, the application, the page's key and the
 * reason, so a retry of the same form sends the same key and another
 * application or reason has a key of its own.
 * @param {import('@hapi/hapi').Request} request
 * @param {object} operation
 * @param {string} operation.teamId
 * @param {string} operation.environment
 * @param {string} operation.federationId
 * @param {string} operation.formKey - The key the page was issued with.
 * @param {string} operation.reason - The reason, as sent.
 * @returns {string}
 */
function federationRemoveKey (
  request,
  { teamId, environment, federationId, formKey, reason }
) {
  return derivedIdempotencyKey([
    'admin-federation-remove',
    request.yar.id,
    teamId,
    environment,
    federationId,
    formKey,
    reason
  ])
}

/**
 * The `Idempotency-Key` for one environment of a disable.
 * @param {import('@hapi/hapi').Request} request
 * @param {object} operation
 * @param {string} operation.action - disable.
 * @param {string} operation.teamId
 * @param {string} operation.environment
 * @param {string} operation.formKey - The key the page was issued with.
 * @param {string} operation.reason - The reason, as sent.
 * @returns {string}
 */
function credentialKey (
  request,
  { action, teamId, environment, formKey, reason }
) {
  return derivedIdempotencyKey([
    'admin-credentials',
    request.yar.id,
    action,
    teamId,
    environment,
    formKey,
    reason
  ])
}

export {
  issueFormKey,
  carryFormKey,
  teamDisableKey,
  secretRevokeKey,
  federationRemoveKey,
  credentialKey
}
