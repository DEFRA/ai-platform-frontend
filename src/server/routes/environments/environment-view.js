// What an environment's page shows (spec 04), built from what the backend's
// team routes return: its models, client secrets, connected applications,
// limits and connection details, and the change in progress. Nothing here
// reads the backend or the request.
import { isSameDay, parseISO } from 'date-fns'

import { formatDate } from '../../../config/nunjucks/filters/format-date.js'
import {
  DEPLOYMENT_FAILURE_STATUSES,
  deploymentStatusText
} from '../../common/helpers/deployment-status.js'
import {
  defaultTeamEnvironment,
  environmentPageUrl,
  environmentSetUpUrl
} from '../../common/helpers/environment-names.js'
import {
  credentialsBanner,
  isDeployLocked,
  isEnvironmentLocked,
  lockContext,
  withDisabledEnvironment
} from '../../common/helpers/team-lock.js'
import {
  addModelProgressUrl,
  addModelUrl
} from '../connect/add-model-urls.js'
import { teamUrl } from '../teams/team-view.js'
import { buildClientSecrets } from './client-secrets-view.js'
import { buildApplications, buildConnection } from './federation-view.js'
import { buildOperationItem } from './operation-view.js'

const ACTIVE_STATUS = 'active'

const numberFormat = new Intl.NumberFormat('en-GB')

const TAG_DISABLED = { text: 'Disabled', tagClass: 'govuk-tag--grey' }

const NO_LOCK = { teamDisabled: false, disabledEnvironments: [] }

/**
 * Whether an environment is disabled: the backend says so on the environment
 * itself and in the team's list; either is enough to grey its actions.
 * @param {{disabledEnvironments: string[]}} lock
 * @param {string} environment - The environment code.
 * @param {{disabled?: boolean} | null | undefined} summary - The environment
 *   as read.
 * @returns {boolean}
 */
function isDisabled (lock, environment, summary) {
  return Boolean(summary?.disabled) || isEnvironmentLocked(lock, environment)
}

/**
 * Where a model's set-up is followed: its progress, or what went wrong. The
 * page sends the person to how it went when it has finished.
 * @param {{slug: string}} team
 * @param {{_id: string, environment: string}} deployment
 * @returns {string}
 */
function requestUrl (team, deployment) {
  return addModelProgressUrl(team.slug, deployment.environment, deployment._id)
}

/**
 * Where "Add a model" starts the journey, with the team and the environment
 * (the first one a team has, when none is given) in its address.
 * @param {{slug: string}} team
 * @param {string} [environment] - The environment code.
 * @returns {string}
 */
function deployUrl (team, environment = defaultTeamEnvironment()) {
  return addModelUrl(team.slug, environment)
}

/**
 * When a change happened: "Today at 10:20" or the date.
 * @param {string | null | undefined} at
 * @param {Date} [now]
 * @returns {string}
 */
function formatWhen (at, now = new Date()) {
  if (!at) {
    return ''
  }

  return isSameDay(parseISO(at), now)
    ? `Today at ${formatDate(at, 'HH:mm')}`
    : formatDate(at, 'd MMMM')
}

// What a model says it is: "Ready" or "Setting up" in plain words, and a
// failure as a red tag (spec 6.8). Other states keep the words they have
// everywhere.
function modelStatus (status) {
  if (DEPLOYMENT_FAILURE_STATUSES.includes(status)) {
    return { text: 'Could not be set up', failed: true }
  }

  return {
    text: status === ACTIVE_STATUS ? 'Ready' : deploymentStatusText(status),
    failed: false
  }
}

// A removal that failed returns the model as ready, with the reason.
function modelReason (status, deployment) {
  return status === ACTIVE_STATUS ? (deployment.failureReason ?? null) : null
}

// Where a ready model is removed from: an admin only, and not in a disabled
// environment, where removing is plain text instead.
function modelRemoveUrl (removable, locked, team, deployment) {
  if (!removable || locked) {
    return null
  }

  return `${teamUrl(team)}/models/${encodeURIComponent(deployment._id)}/remove`
}

// One model in the environment: its state, the way to see what happened to
// one that failed, the way to follow one still being set up when the banner
// above does not already link to it, and, for an admin, the way to remove it,
// which only a ready model has. In a disabled environment the way to remove
// it is plain text.
function modelRow (
  deployment,
  { team, isAdmin, modelNames, locked, linkedRequestUrls }
) {
  const { status } = deployment
  const state = modelStatus(status)
  const removable = isAdmin && status === ACTIVE_STATUS
  const settingUp = !state.failed && status !== ACTIVE_STATUS
  const ownRequestUrl = requestUrl(team, deployment)
  const alreadyLinked = linkedRequestUrls.has(ownRequestUrl)

  return {
    name: modelNames[deployment.modelSlug] ?? deployment.modelSlug,
    statusText: state.text,
    failed: state.failed,
    reason: modelReason(status, deployment),
    whatHappenedUrl: state.failed ? ownRequestUrl : null,
    progressUrl: settingUp && !alreadyLinked ? ownRequestUrl : null,
    removeUrl: modelRemoveUrl(removable, locked, team, deployment),
    removeLocked: removable && locked
  }
}

// A limit the team file does not hold is null, which is not a number.
function limitText (value) {
  return typeof value === 'number' ? numberFormat.format(value) : null
}

// "1,200 requests and 200,000 tokens", the limit a team has each minute; one
// the file does not hold reads "Not set", not 0.
function eachMinuteText ({ requestsPerMinute, tokensPerMinute }) {
  const requests = limitText(requestsPerMinute)
  const tokens = limitText(tokensPerMinute)

  if (requests && tokens) {
    return `${requests} requests and ${tokens} tokens`
  }

  if (requests) {
    return `${requests} requests; token limit not set`
  }

  return tokens ? `${tokens} tokens; request limit not set` : 'Not set'
}

function limitsView ({ team, environment, detail, isAdmin, locked }) {
  if (!detail.setUp || !detail.limits) {
    return null
  }

  const { pendingLimits } = detail
  const changeable = isAdmin && Boolean(detail.limitBounds)

  return {
    eachMinute: eachMinuteText(detail.limits),
    pending: pendingLimits
      ? 'Changing to ' +
        `${numberFormat.format(pendingLimits.tokensPerMinute)} tokens ` +
        `and ${numberFormat.format(pendingLimits.requestsPerMinute)} ` +
        'requests a minute'
      : null,
    changeUrl:
      changeable && !locked
        ? `${environmentPageUrl(team.slug, environment)}/limits`
        : null,
    changeLocked: changeable && locked
  }
}

// A change in progress, as the banner names it: what it does, where it has
// got to and, for a model being added, the page that follows it. The set-up
// page of a model reads the backend, so anyone in the team can open it; an
// application's progress page is the session of the person who asked, so a
// change to one has no link.
function progressItem (operation, { team, detail, modelNames }) {
  const item = buildOperationItem(operation, { modelNames })
  const deployment = detail.models.find(
    ({ operationId, modelSlug }) =>
      operationId === operation.id &&
      operation.changes?.some(
        (change) =>
          change.kind === 'model' &&
          change.change === 'add' &&
          change.modelSlug === modelSlug
      )
  )

  return {
    id: item.id,
    heading: item.heading,
    stepText: item.stepText,
    href: deployment ? requestUrl(team, deployment) : null
  }
}

/**
 * An environment's own page: what is changing here, its models, client
 * secrets, connected applications, limits and connection details.
 * @param {object} params
 * @param {{_id: string, slug: string, name: string}} params.team
 * @param {boolean} params.isAdmin
 * @param {{environment: string, name: string}}
 *   params.environment - The environment from `environmentFromAddress`.
 * @param {object} params.detail - The backend's environment read.
 * @param {{open: object[]}} params.operations - This environment's changes in
 *   progress.
 * @param {Record<string, string>} params.modelNames
 * @param {Record<string, object>} [params.catalogue] - The catalogue's models
 *   by slug, for the call a model takes.
 * @param {{teamDisabled: boolean, disabledEnvironments: string[]}}
 *   [params.lock] - What is locked for the team.
 * @returns {object}
 */
function buildEnvironmentPage ({
  team,
  isAdmin,
  environment: { environment, name },
  detail,
  operations,
  modelNames,
  catalogue = {},
  lock = NO_LOCK
}) {
  const locked = isDisabled(lock, environment, detail)
  // The page's lock, with this environment in it when the backend says so on
  // the environment itself.
  const pageLock = locked ? withDisabledEnvironment(lock, environment) : lock
  const progress = operations.open.map((operation) =>
    progressItem(operation, { team, detail, modelNames })
  )
  // A model row only offers its own "See progress" link when the banner above
  // does not already link to that request (no matching open operation yet, or
  // the operations read failed).
  const linkedRequestUrls = new Set(
    progress.map(({ href }) => href).filter(Boolean)
  )
  const models = detail.models.map((deployment) =>
    modelRow(deployment, {
      team,
      isAdmin,
      modelNames,
      locked,
      linkedRequestUrls
    })
  )

  const credentials = credentialsBanner(detail.credentialsDisabled, { locked })
  const lockState = lockContext(pageLock, environment)

  return {
    heading: name,
    // Only a disabled environment is tagged: the tag is for exceptions.
    tag: locked ? TAG_DISABLED : null,
    ...lockState,
    // Disabled credentials are what disable an environment, so one banner says
    // it, the more specific one, rather than two saying the same thing.
    lockBanner: credentials ? null : lockState.lockBanner,
    credentialsBanner: credentials,
    pausedNote: detail.paused
      ? `Changes wait here until the platform team resumes ${name}.`
      : null,
    deployUrl: deployUrl(team, environment),
    deployLocked: isDeployLocked(pageLock, environment, detail),
    setUp: Boolean(detail.setUp),
    setUpUrl:
      !detail.setUp && environment !== defaultTeamEnvironment()
        ? environmentSetUpUrl(team.slug, environment)
        : null,
    progress,
    models,
    limits: limitsView({ team, environment, detail, isAdmin, locked }),
    clientSecrets: buildClientSecrets({
      team,
      environment,
      environmentLabel: name,
      detail,
      isAdmin,
      locked
    }),
    applications: buildApplications({
      team,
      environment,
      environmentLabel: name,
      detail,
      isAdmin,
      locked
    }),
    connection: buildConnection({ detail, catalogue })
  }
}

export {
  isDisabled,
  requestUrl,
  deployUrl,
  formatWhen,
  buildEnvironmentPage
}
