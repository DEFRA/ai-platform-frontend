const SESSION_USER_KEY = 'user'
const PLATFORM_ADMIN_KEY = 'isPlatformAdmin'
const PENDING_ACCESS_KEY = 'pendingAccess'
const REQUESTED_DEPLOYMENTS_KEY = 'requestedDeployments'
const PENDING_TEAM_KEY = 'pendingTeam'
const ISSUED_CREDENTIAL_KEY = 'issuedCredential'
const ISSUED_CLIENT_SECRETS_KEY = 'issuedClientSecrets'
const MAX_ISSUED_CLIENT_SECRETS = 5
const OIDC_LOGIN_KEY = 'oidcLogin'
const ACCOUNT_NOTIFICATION_KEY = 'accountNotification'
const SESSION_CLOCK_KEY = 'sessionClock'
const TOKENS_KEY = 'tokens'
const ADD_MEMBER_KEYS = 'addMemberKeys'
const ADD_MEMBER_GENERATION = 'addMemberGeneration'
const PENDING_LIMITS_KEY = 'pendingLimits'
const ENVIRONMENTS_TEAM_KEY = 'environmentsTeam'
const PENDING_CLIENT_SECRET_KEY = 'pendingClientSecret'
const PENDING_FEDERATION_KEY = 'pendingFederation'
const REQUESTED_FEDERATIONS_KEY = 'requestedFederations'
const PENDING_PLATFORM_DEPLOY_KEY = 'pendingPlatformDeploy'
const MAX_REQUESTED_FEDERATIONS = 5

// When the person signed in and when they last made a request: the two
// times the idle and overall session limits are measured from.
function getSessionClock (request) {
  return request.yar.get(SESSION_CLOCK_KEY)
}

function setSessionClock (request, value) {
  request.yar.set(SESSION_CLOCK_KEY, value)
}

// The person's access and refresh tokens, and when the access token ends.
// They live in the server-side session and nowhere else: never in a cookie,
// a page or a log. Reading is safe on a request with no session store (a
// 404), as for the signed-in user.
function getSessionTokens (request) {
  try {
    return request.yar?.get(TOKENS_KEY)
  } catch {
    return undefined
  }
}

function setSessionTokens (request, tokens) {
  request.yar.set(TOKENS_KEY, tokens)
}

function getSessionUser (request) {
  // yar's session store is only initialised for matched routes (onPreAuth
  // never runs for 404s), so reading it for e.g. the error page must not throw.
  try {
    return request.yar?.get(SESSION_USER_KEY)
  } catch {
    return undefined
  }
}

function setSessionUser (request, user) {
  request.yar.set(SESSION_USER_KEY, user)
}

// Whether the backend said, when the person signed in, that they are a
// Platform Admin. It only decides whether the Admin link is shown: every
// `/admin` page asks the backend again, and the backend is the control. Reading
// is safe on a request with no session store, as for the signed-in user.
function isSessionPlatformAdmin (request) {
  try {
    return request.yar?.get(PLATFORM_ADMIN_KEY) === true
  } catch {
    return false
  }
}

function setSessionPlatformAdmin (request, value) {
  request.yar.set(PLATFORM_ADMIN_KEY, value === true)
}

// The backend refused an admin page, so the link is no longer true.
function clearSessionPlatformAdmin (request) {
  request.yar.clear(PLATFORM_ADMIN_KEY)
}

function getPendingAccess (request) {
  return request.yar.get(PENDING_ACCESS_KEY)
}

function setPendingAccess (request, value) {
  request.yar.set(PENDING_ACCESS_KEY, value)
}

// A finished or abandoned connect journey must not seed the next one.
function clearPendingAccess (request) {
  request.yar.clear(PENDING_ACCESS_KEY)
}

// The deployments one team request made, so its wait page can follow them
// all (`{ teamSlug, ids }`); the page falls back to the one in its address
// when this is gone.
function getRequestedDeployments (request) {
  return request.yar.get(REQUESTED_DEPLOYMENTS_KEY)
}

function setRequestedDeployments (request, value) {
  request.yar.set(REQUESTED_DEPLOYMENTS_KEY, value)
}

// Ends the whole session, and with it everything a person left in it
// (journey state, a credential not yet shown, notifications), so the next
// person on this browser starts clean.
function resetSession (request) {
  request.yar.reset()
}

function getPendingTeam (request) {
  return request.yar.get(PENDING_TEAM_KEY)
}

function setPendingTeam (request, value) {
  request.yar.set(PENDING_TEAM_KEY, value)
}

function clearPendingTeam (request) {
  request.yar.clear(PENDING_TEAM_KEY)
}

function setIssuedCredential (request, value) {
  request.yar.set(ISSUED_CREDENTIAL_KEY, value)
}

// One-render only: reading it also clears it from the session.
function takeIssuedCredential (request) {
  const credential = request.yar.get(ISSUED_CREDENTIAL_KEY)
  request.yar.clear(ISSUED_CREDENTIAL_KEY)
  return credential
}

// One-render only, and only for the page it is for: a result that `matches`
// is returned and cleared; any other is left in the session for its own page.
function takeIssuedCredentialIf (request, matches) {
  const credential = request.yar.get(ISSUED_CREDENTIAL_KEY)

  if (!credential || !matches(credential)) {
    return undefined
  }

  request.yar.clear(ISSUED_CREDENTIAL_KEY)
  return credential
}

// A team's client secret that has been made and not yet shown, each under the
// id of its credential and apart from a personal key's result, so finishing
// one journey never replaces what another has not shown. Only the latest few
// are kept: they are for the page that follows, not a history.
function setIssuedClientSecret (request, credentialId, value) {
  const held = Object.entries(request.yar.get(ISSUED_CLIENT_SECRETS_KEY) ?? {})
    .filter(([key]) => key !== credentialId)
    .slice(1 - MAX_ISSUED_CLIENT_SECRETS)

  request.yar.set(
    ISSUED_CLIENT_SECRETS_KEY,
    Object.fromEntries([...held, [credentialId, value]])
  )
}

// One-render only, and only for the credential asked for: reading it also
// clears it from the session, and any other is left for its own page.
function takeIssuedClientSecret (request, credentialId) {
  const { [credentialId]: secret, ...rest } =
    request.yar.get(ISSUED_CLIENT_SECRETS_KEY) ?? {}

  if (secret === undefined) {
    return undefined
  }

  request.yar.set(ISSUED_CLIENT_SECRETS_KEY, rest)
  return secret
}

function setOidcLoginState (request, value) {
  request.yar.set(OIDC_LOGIN_KEY, value)
}

// One-use only: the PKCE/state/nonce values are redeemed by the /auth/callback
// handler.
function takeOidcLoginState (request) {
  const value = request.yar.get(OIDC_LOGIN_KEY)
  request.yar.clear(OIDC_LOGIN_KEY)
  return value
}

// The idempotency keys the add form has issued, each for its own add
// (`[{ key, team, choice, issuedAt }]`, a few at most): see add-member-keys.js.
function getAddMemberKeys (request) {
  return request.yar.get(ADD_MEMBER_KEYS)
}

function setAddMemberKeys (request, value) {
  request.yar.set(ADD_MEMBER_KEYS, value)
}

// A number that moves on after an add has succeeded or its key was refused as
// reused, so the key made for a person and role without a form key is a new
// one for the next add of them: see add-member-keys.js.
function getAddMemberGeneration (request) {
  return request.yar.get(ADD_MEMBER_GENERATION) ?? 0
}

function setAddMemberGeneration (request, value) {
  request.yar.set(ADD_MEMBER_GENERATION, value)
}

// The limits a person has asked for and not yet confirmed, with the key that
// makes confirming them the same request however many times it is sent
// (`{ userId, teamSlug, environment, tokensPerMinute, requestsPerMinute, key
// }`).
function getPendingLimits (request) {
  return request.yar.get(PENDING_LIMITS_KEY)
}

function setPendingLimits (request, value) {
  request.yar.set(PENDING_LIMITS_KEY, value)
}

function clearPendingLimits (request) {
  request.yar.clear(PENDING_LIMITS_KEY)
}

// The add of a client secret that was asked for and has not been answered (the
// backend timed out or could not be read again), with the key and name it was
// asked with, so adding again is the same request even if the first one was
// made. Holds no secret value.
function getPendingClientSecret (request) {
  return request.yar.get(PENDING_CLIENT_SECRET_KEY)
}

function setPendingClientSecret (request, value) {
  request.yar.set(PENDING_CLIENT_SECRET_KEY, value)
}

function clearPendingClientSecret (request) {
  request.yar.clear(PENDING_CLIENT_SECRET_KEY)
}

// The team slug whose environments the person last looked at, so the
// Environments link returns to it.
function getEnvironmentsTeam (request) {
  return request.yar.get(ENVIRONMENTS_TEAM_KEY)
}

function setEnvironmentsTeam (request, slug) {
  request.yar.set(ENVIRONMENTS_TEAM_KEY, slug)
}

// The application a person is federating (or changing) and has not yet
// confirmed, with the key that makes confirming it the same request however
// many times it is sent (see routes/environments/federation-journey.js).
function getPendingFederation (request) {
  return request.yar.get(PENDING_FEDERATION_KEY)
}

function setPendingFederation (request, value) {
  request.yar.set(PENDING_FEDERATION_KEY, value)
}

function clearPendingFederation (request) {
  request.yar.clear(PENDING_FEDERATION_KEY)
}

// The applications just federated, each by an id of its own, with the operation
// each environment made for it (`{ userId, teamSlug, name, items: [{
// environment, operationId }] }`), so the page that follows one shows its
// progress and not another's. Only the latest few are kept: they are for the
// page that follows, not a history.
function getRequestedFederation (request, id) {
  return request.yar.get(REQUESTED_FEDERATIONS_KEY)?.[id]
}

function addRequestedFederation (request, id, value) {
  const held = Object.entries(request.yar.get(REQUESTED_FEDERATIONS_KEY) ?? {})
    .filter(([key]) => key !== id)
    .slice(1 - MAX_REQUESTED_FEDERATIONS)

  request.yar.set(
    REQUESTED_FEDERATIONS_KEY,
    Object.fromEntries([...held, [id, value]])
  )
}

// The platform release and settings a Platform Admin has chosen for an
// environment and not yet confirmed, with the key that makes confirming them
// the same request however many times it is sent (`{ userId, environment,
// release, settings, key, limit, settingsLimit }`, the limits being how many
// releases and settings the person had asked to see, so Change comes back to
// lists that still hold the choice). The key belongs to that release and those
// settings together: other settings, even with the same release, are another
// request with another key. Holds no reason until a request is made whose
// answer is lost: then `attempt` is the exact body asked under the key, asked
// again unchanged until the outcome is known. Otherwise the reason is typed on
// the check page and sent with the confirmation.
function getPendingPlatformDeploy (request) {
  return request.yar.get(PENDING_PLATFORM_DEPLOY_KEY)
}

function setPendingPlatformDeploy (request, value) {
  request.yar.set(PENDING_PLATFORM_DEPLOY_KEY, value)
}

function clearPendingPlatformDeploy (request) {
  request.yar.clear(PENDING_PLATFORM_DEPLOY_KEY)
}

function setAccountNotification (request, value) {
  request.yar.set(ACCOUNT_NOTIFICATION_KEY, value)
}

// One-render only: reading it also clears it from the session.
function takeAccountNotification (request) {
  const notification = request.yar.get(ACCOUNT_NOTIFICATION_KEY)
  request.yar.clear(ACCOUNT_NOTIFICATION_KEY)
  return notification
}

export {
  getSessionClock,
  setSessionClock,
  getSessionTokens,
  setSessionTokens,
  getSessionUser,
  setSessionUser,
  isSessionPlatformAdmin,
  setSessionPlatformAdmin,
  clearSessionPlatformAdmin,
  getPendingAccess,
  setPendingAccess,
  clearPendingAccess,
  getRequestedDeployments,
  setRequestedDeployments,
  resetSession,
  getPendingTeam,
  setPendingTeam,
  clearPendingTeam,
  setIssuedCredential,
  takeIssuedCredential,
  takeIssuedCredentialIf,
  setIssuedClientSecret,
  takeIssuedClientSecret,
  setOidcLoginState,
  takeOidcLoginState,
  getAddMemberKeys,
  setAddMemberKeys,
  getAddMemberGeneration,
  setAddMemberGeneration,
  getPendingLimits,
  setPendingLimits,
  clearPendingLimits,
  getPendingClientSecret,
  setPendingClientSecret,
  clearPendingClientSecret,
  getEnvironmentsTeam,
  setEnvironmentsTeam,
  getPendingFederation,
  setPendingFederation,
  clearPendingFederation,
  getRequestedFederation,
  addRequestedFederation,
  getPendingPlatformDeploy,
  setPendingPlatformDeploy,
  clearPendingPlatformDeploy,
  setAccountNotification,
  takeAccountNotification
}
