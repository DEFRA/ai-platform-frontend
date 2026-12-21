// What an environment's page and the pages that add a client secret show of
// the team's client secrets (B18), built from the backend's environment read:
// how many of the places are taken, each secret with its state and what a
// person can do about it. Nothing here reads the backend or the request. The
// backend never returns a value: a secret is shown once, when it is added.
import { formatDate } from '../../../config/nunjucks/filters/format-date.js'
import { environmentPageUrl } from '../../common/helpers/environment-names.js'

const ACTIVE = 'active'
const EXPIRED = 'expired'
const DATE_FORMAT = 'd MMMM yyyy'

const SECRET_STATE = {
  allowed: 'allowed',
  notAllowed: 'not-allowed',
  notSetUp: 'not-set-up'
}

function clientSecretsUrl (teamSlug, environment) {
  return `${environmentPageUrl(teamSlug, environment)}/client-secrets`
}

/**
 * Where an admin names and creates a client secret in an environment.
 * @param {string} teamSlug
 * @param {string} environment - The environment code.
 * @returns {string}
 */
function clientSecretNewUrl (teamSlug, environment) {
  return `${clientSecretsUrl(teamSlug, environment)}/new`
}

/**
 * A page of one client secret: its `view`, `revealed`, `rotate` or `revoke`.
 * @param {string} teamSlug
 * @param {string} environment - The environment code.
 * @param {string} credentialId
 * @param {'view' | 'revealed' | 'rotate' | 'revoke'} step
 * @returns {string}
 */
function clientSecretUrl (teamSlug, environment, credentialId, step) {
  return (
    `${clientSecretsUrl(teamSlug, environment)}/` +
    `${encodeURIComponent(credentialId)}/${step}`
  )
}

function expiryText (secret) {
  // No expiry: the row is left out, never "Does not expire" or "Never" (D11).
  if (!secret.expiresAt) {
    return null
  }

  const date = formatDate(secret.expiresAt, DATE_FORMAT)

  return secret.status === EXPIRED ? `Expired on ${date}` : `Expires ${date}`
}

// Only a secret still working can be viewed, rotated or revoked, and only by
// an admin; the pages behind the links decide it again. In a disabled
// environment viewing and rotating are plain text (no link): revoking stays.
function actionsFor (secret, { team, environment, isAdmin, locked }) {
  if (!isAdmin || secret.status !== ACTIVE) {
    return []
  }

  const url = (step) => clientSecretUrl(team.slug, environment, secret.id, step)

  return [
    { text: 'View', href: locked ? null : url('view') },
    { text: 'Rotate', href: locked ? null : url('rotate') },
    { text: 'Revoke', href: url('revoke') }
  ]
}

function secretRow (secret, context) {
  const actions = actionsFor(secret, context)

  return {
    id: secret.id,
    // The row's title: the name an admin gave it with the end of the secret to
    // tell it from another of the same name, or the end alone.
    name: secret.name
      ? `${secret.name}, secret ending ${secret.keyHint}`
      : `Secret ending ${secret.keyHint}`,
    keyHint: secret.keyHint,
    expiryText: expiryText(secret),
    actions,
    askAnAdmin: !context.isAdmin && secret.status === ACTIVE
  }
}

/**
 * How full an environment's places for client secrets are: the secrets not
 * expired against the most it holds.
 * @param {{used: number, limit: number}} summary
 * @returns {{used: number, limit: number, countText: string, full: boolean}}
 */
function secretCount ({ used, limit }) {
  return {
    used,
    limit,
    countText: `${used} of ${limit} client secrets in use`,
    full: used >= limit
  }
}

function notAllowedSecrets (environmentLabel, detail) {
  return {
    state: SECRET_STATE.notAllowed,
    message:
      `Client secrets are not available in ${environmentLabel}. ` +
      'Applications there use a passwordless credential.',
    applicationsHref:
      detail.setUp && detail.applications ? '#applications' : null,
    addUrl: null,
    items: []
  }
}

function notSetUpSecrets (environmentLabel) {
  return {
    state: SECRET_STATE.notSetUp,
    message:
      `Add a model in ${environmentLabel} first. You can add a client ` +
      'secret once it is set up.',
    addUrl: null,
    items: []
  }
}

function allowedSecrets ({
  team,
  environment,
  environmentLabel,
  summary,
  isAdmin,
  locked
}) {
  const count = secretCount(summary)
  const context = { team, environment, isAdmin, locked }
  const addable = isAdmin && !count.full

  return {
    state: SECRET_STATE.allowed,
    ...count,
    intro:
      'For code on your own computer. Each lasts up to 3 months.' +
      (summary.used > 0 ? ` ${summary.used} of ${summary.limit} in use.` : ''),
    fullMessage: count.full
      ? `${environmentLabel} holds ${summary.limit} client secrets, the ` +
        'most one environment can. Revoke one, or wait for one to ' +
        'expire, to create another.'
      : null,
    addUrl:
      addable && !locked ? clientSecretNewUrl(team.slug, environment) : null,
    addLocked: addable && locked,
    items: (summary.items ?? []).map((secret) => secretRow(secret, context))
  }
}

/**
 * The Client secrets section of an environment's page, or null when the
 * backend gave no read of them. Where they are not allowed the section says
 * where applications get a credential instead; where the environment is not
 * set up, that a model comes first.
 * @param {object} params
 * @param {{slug: string}} params.team
 * @param {string} params.environment - The environment code.
 * @param {string} params.environmentLabel - The environment's display name.
 * @param {object} params.detail - The backend's environment read.
 * @param {boolean} params.isAdmin
 * @param {boolean} [params.locked] - The environment is disabled: nothing can
 *   be added, viewed or rotated.
 * @returns {object | null}
 */
function buildClientSecrets ({
  team,
  environment,
  environmentLabel,
  detail,
  isAdmin,
  locked = false
}) {
  const summary = detail.clientSecrets

  if (!summary) {
    return null
  }

  if (!summary.allowed) {
    return notAllowedSecrets(environmentLabel, detail)
  }

  if (!detail.setUp) {
    return notSetUpSecrets(environmentLabel)
  }

  return allowedSecrets({
    team,
    environment,
    environmentLabel,
    summary,
    isAdmin,
    // Adding, viewing and rotating stop with the environment or its
    // credentials.
    locked: locked || Boolean(detail.credentialsDisabled)
  })
}

/**
 * The reason a client secret cannot be added in an environment (the backend's
 * code for it), or none when one can.
 * @param {object} detail - The backend's environment read.
 * @returns {{code: string | null}}
 */
function addableSecret (detail) {
  const summary = detail.clientSecrets

  if (!summary?.allowed) {
    return { code: 'client-secrets-not-allowed' }
  }

  if (!detail.setUp) {
    return { code: 'environment-not-set-up' }
  }

  if (detail.credentialsDisabled) {
    return { code: 'credentials-disabled' }
  }

  return { code: secretCount(summary).full ? 'credential-limit-reached' : null }
}

export {
  SECRET_STATE,
  clientSecretNewUrl,
  clientSecretUrl,
  buildClientSecrets,
  addableSecret
}
