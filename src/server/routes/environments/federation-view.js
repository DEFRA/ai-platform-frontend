// What an environment's page shows of the team's applications and of how they
// connect, built from the backend's environment read: each application with
// its state and what an admin can do about it, and the connection details with
// the calls an application makes. Nothing here reads the backend or the
// request.
import { applicationUrl, connectUrl } from './federation-urls.js'

const READY = 'ready'
const FAILED = 'failed'
const CHAT_COMPLETIONS = '/openai/v1/chat/completions'
const RESPONSES = '/openai/v1/responses'
const ACTIVE_STATUS = 'active'
const MODEL_PLACEHOLDER = '<model name>'
const BEARER = 'Authorization: Bearer <access token>'
const JSON_TYPE = 'Content-Type: application/json'
const JSON_INDENT = 2

const HOSTS = { cdp: 'CDP service', azure: 'Azure managed identity' }
// What a team's environment page calls where an application runs (spec 04).
const TEAM_HOSTS = { cdp: 'CDP service', azure: 'Azure service' }

// What an application that is not ready says: failed gets a red tag (a
// failure is an exception), the rest is plain text.
const STATES = {
  'setting-up': { text: 'Setting up', failed: false },
  removing: { text: 'Removing', failed: false },
  [FAILED]: { text: 'Failed', failed: true }
}

const STATUS_TAGS = {
  'setting-up': { text: 'Setting up', tagClass: 'govuk-tag--yellow' },
  [READY]: { text: 'Ready to use', tagClass: 'govuk-tag--green' },
  removing: { text: 'Removing', tagClass: 'govuk-tag--yellow' },
  [FAILED]: { text: 'Failed', tagClass: 'govuk-tag--red' }
}

/**
 * The words for where an application runs.
 * @param {string} host
 * @returns {string}
 */
function federationKind (host) {
  return HOSTS[host] ?? host
}

/**
 * The tag for an application's state.
 * @param {string} status
 * @returns {{text: string, tagClass: string}}
 */
function federationTag (status) {
  return STATUS_TAGS[status] ?? { text: status, tagClass: 'govuk-tag--grey' }
}

// Only an admin changes or removes an application, because that can cut off a
// running service. An application being set up or removed is left alone until
// it settles; one that failed can only be cleared away. In a disabled
// environment the actions are still shown, as plain text; with the team's
// credentials disabled only Change is, since Remove stays open.
function actionsFor (
  application,
  { team, environment, isAdmin, locked, credentialsDisabled }
) {
  const { id, status } = application
  const url = (action) => applicationUrl(team.slug, environment, id, action)
  const changeable = canChange(isAdmin, status)
  const removable = canRemove(isAdmin, status)
  const changeBlocked = locked || credentialsDisabled

  return {
    changeUrl: changeable && !changeBlocked ? url('change') : null,
    removeUrl: removable && !locked ? url('remove') : null,
    lockedActions: lockedActionsFor({
      changeable,
      removable,
      changeBlocked,
      locked
    })
  }
}

function lockedActionsFor ({ changeable, removable, changeBlocked, locked }) {
  const actions = []

  if (changeable && changeBlocked) {
    actions.push('Change')
  }

  if (removable && locked) {
    actions.push('Remove')
  }

  return actions
}

function canChange (isAdmin, status) {
  return isAdmin && status === READY
}

function canRemove (isAdmin, status) {
  return isAdmin && (status === READY || status === FAILED)
}

function applicationState (status) {
  if (status === READY) {
    return null
  }

  return STATES[status] ?? { text: status, failed: false }
}

function applicationRow (application, context) {
  return {
    id: application.id,
    name: application.name,
    kind: TEAM_HOSTS[application.host] ?? application.host,
    state: applicationState(application.status),
    reason:
      application.status === FAILED
        ? (application.failureReason ?? null)
        : null,
    ...actionsFor(application, context)
  }
}

/**
 * Whether an environment can take another application: it is set up and holds
 * fewer than its limit.
 * @param {{setUp?: boolean, applications?: {used: number, limit: number}} |
 *   undefined} summary
 * @returns {boolean}
 */
function environmentHasRoom (summary) {
  const applications = summary?.applications

  return Boolean(
    summary?.setUp && applications && applications.used < applications.limit
  )
}

/**
 * The Applications section of an environment's page, or null where it has
 * none to show (the environment is not set up, or the backend gave no count).
 * @param {object} params
 * @param {{slug: string}} params.team
 * @param {string} params.environment - The environment code.
 * @param {string} params.environmentLabel - The environment's display name.
 * @param {object} params.detail - The backend's environment read.
 * @param {boolean} params.isAdmin
 * @param {boolean} [params.locked] - The environment is disabled: nothing can
 *   be created, changed or removed.
 * @returns {object | null}
 */
function buildApplications ({
  team,
  environment,
  environmentLabel,
  detail,
  isAdmin,
  locked = false
}) {
  if (!detail.setUp || !detail.applications) {
    return null
  }

  const { used, limit, items = [] } = detail.applications
  const full = used >= limit
  const credentialsDisabled = Boolean(detail.credentialsDisabled)
  const context = { team, environment, isAdmin, locked, credentialsDisabled }
  const federateBlocked = locked || credentialsDisabled

  return {
    used,
    limit,
    full,
    fullMessage: full
      ? `${environmentLabel} holds ${limit} applications, the most one ` +
        'environment can. Remove one to create another connected ' +
        'application here.'
      : null,
    connectUrl:
      full || federateBlocked ? null : connectUrl(team.slug, environment),
    connectLocked: federateBlocked && !full,
    items: items.map((application) => applicationRow(application, context))
  }
}

function pretty (value) {
  return JSON.stringify(value, null, JSON_INDENT)
}

// The first model the team can call: ready in this environment.
function firstReadyModel (detail) {
  return detail.models.find(({ status }) => status === ACTIVE_STATUS)?.modelSlug
}

// One form of call for each of the model's API profiles; no key and no
// api-version, because the team's API takes the access token alone.
function modelCall ({ gatewayUrl }, model, apiProfile) {
  const name = model ?? MODEL_PLACEHOLDER
  const responses = apiProfile === 'responses'
  const body = responses
    ? { model: name, input: 'Hello' }
    : { model: name, messages: [{ role: 'user', content: 'Hello' }] }

  return [
    `POST ${gatewayUrl}${responses ? RESPONSES : CHAT_COMPLETIONS}`,
    BEARER,
    JSON_TYPE,
    '',
    pretty(body)
  ].join('\n')
}

function tokenRequest (connection) {
  return [
    `POST ${connection.tokenEndpoint}`,
    'Content-Type: application/x-www-form-urlencoded',
    '',
    'grant_type=client_credentials',
    `&client_id=${connection.clientId}`,
    `&scope=${connection.scope}`,
    '&client_assertion_type=' +
      'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    '&client_assertion=<token from your CDP service>'
  ].join('\n')
}

// The same token request for a client secret: the secret stands in for the
// token from the CDP service.
function secretTokenRequest (connection) {
  return [
    `POST ${connection.tokenEndpoint}`,
    'Content-Type: application/x-www-form-urlencoded',
    '',
    'grant_type=client_credentials',
    `&client_id=${connection.clientId}`,
    `&scope=${connection.scope}`,
    '&client_secret=<client secret>'
  ].join('\n')
}

const ROWS = [
  {
    id: 'gateway',
    key: 'Gateway address',
    label: 'gateway address',
    field: 'gatewayUrl',
    featured: true
  },
  {
    id: 'token-endpoint',
    key: 'Token endpoint',
    label: 'token endpoint',
    field: 'tokenEndpoint'
  },
  {
    id: 'client-id',
    key: 'Client ID',
    label: 'client ID',
    field: 'clientId',
    featured: true
  },
  { id: 'tenant-id', key: 'Tenant ID', label: 'tenant ID', field: 'tenantId' },
  { id: 'scope', key: 'Scope', label: 'scope', field: 'scope' },
  {
    id: 'audience',
    key: 'Audience',
    label: 'audience',
    hint: 'For a CDP token',
    field: 'cdpAudience'
  }
]

/**
 * The Connection details section: each value with its Copy, the first call
 * and how to get a token, for every member of the team. Where client secrets
 * are allowed it also has the token request that uses one. Null when the
 * backend has none for the environment.
 * @param {object} params
 * @param {object} params.detail - The backend's environment read.
 * @param {Record<string, {apiProfile?: string}>} params.catalogue - The
 *   catalogue's models by slug.
 * @returns {object | null}
 */
function buildConnection ({ detail, catalogue }) {
  const { connection } = detail

  if (!connection) {
    return null
  }

  const model = firstReadyModel(detail)
  const whoami = `GET ${connection.gatewayUrl}/whoami`

  return {
    placeholder: Boolean(connection.placeholder),
    rows: [
      ...ROWS.map(({ id, key, label, hint, field, featured }) => ({
        id: `connection-${id}`,
        key,
        label,
        hint,
        // The two values every application needs sit on the page; the rest
        // are under "See all connection details".
        featured: Boolean(featured),
        value: connection[field]
      })),
      {
        id: 'connection-whoami',
        key: 'First test call',
        label: 'first test call',
        featured: false,
        value: whoami
      }
    ],
    token: {
      audience: connection.cdpAudience,
      request: tokenRequest(connection),
      // Only where the environment allows client secrets.
      secretRequest: detail.clientSecrets?.allowed
        ? secretTokenRequest(connection)
        : null,
      whoami: `${whoami}\n${BEARER}`,
      model: modelCall(connection, model, catalogue[model]?.apiProfile)
    }
  }
}

export {
  federationKind,
  federationTag,
  environmentHasRoom,
  buildApplications,
  buildConnection
}
