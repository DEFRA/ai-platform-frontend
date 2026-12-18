import { randomUUID } from 'node:crypto'

import {
  environmentPageUrl,
  teamEnvironmentList,
  teamEnvironmentsUrl
} from '../../common/helpers/environment-names.js'
import {
  clearPendingFederation,
  getPendingFederation,
  getSessionUser,
  setPendingFederation
} from '../../common/helpers/session.js'
import { HOSTS } from './federation-answers.js'
import { connectUrl } from './federation-urls.js'

// Connecting an application, one question to a page: where the application
// runs, which environments should trust it (only asked when the team has more
// than one), then its CDP service or its Azure principal ID and name, then the
// answers to check. The same questions change an existing application (an
// admin's Change), which asks nothing about where it runs or about
// environments. The answers wait in the session with the key that makes
// confirming them the same request however many times it is sent.
const STEP = {
  where: '',
  service: 'service',
  principalId: 'principal-id',
  name: 'name',
  environments: 'environments',
  check: 'check'
}

const KIND = { add: 'add', change: 'change' }

// What makes one request different from another; a changed answer is a new
// request with a new key, the same answers keep theirs.
const ANSWER_FIELDS = [
  'kind',
  'host',
  'service',
  'principalId',
  'name',
  'environments',
  'target'
]

function fingerprint (pending) {
  return JSON.stringify(ANSWER_FIELDS.map((field) => pending?.[field] ?? null))
}

function firstQuestionOf (pending) {
  return pending.host === HOSTS.cdp ? STEP.service : STEP.principalId
}

function lastQuestionOf (pending) {
  return pending.host === HOSTS.cdp ? STEP.service : STEP.name
}

/**
 * Whether the team is asked which environments should trust the application:
 * only when the platform offers teams more than one (TEAM_ENVIRONMENTS, not
 * what this team has set up). With one, that environment is the answer.
 * @returns {boolean}
 */
function asksEnvironments () {
  return teamEnvironmentList().filter(({ available }) => available).length > 1
}

/**
 * The step a person goes to after answering one. Where the application runs
 * goes on to the environments when they are asked, else to the application's
 * own questions. Choosing environments goes on to those, or straight to the
 * check when they were all answered already (the environments were asked
 * again).
 * @param {{kind: string, host: string}} pending
 * @param {string} current - A `STEP` value.
 * @returns {string}
 */
function stepAfter (pending, current) {
  if (current === STEP.where) {
    return asksEnvironments() ? STEP.environments : firstQuestionOf(pending)
  }

  if (current === STEP.environments) {
    return isAnswered(pending) ? STEP.check : firstQuestionOf(pending)
  }

  if (current === STEP.principalId) {
    return STEP.name
  }

  return STEP.check
}

/**
 * The step before another, for its Back link; null when it is the first of
 * the journey, which goes back to the page the person came from.
 * @param {{kind: string, host: string}} pending
 * @param {string} current - A `STEP` value.
 * @returns {string | null}
 */
function stepBefore (pending, current) {
  if (current === STEP.where) {
    return null
  }

  if (current === STEP.environments) {
    return STEP.where
  }

  if (current === STEP.name) {
    return STEP.principalId
  }

  if (current === STEP.check) {
    return lastQuestionOf(pending)
  }

  if (pending.kind === KIND.change) {
    return null
  }

  return asksEnvironments() ? STEP.environments : STEP.where
}

/**
 * The address of the step before another, or of the page the journey came
 * from: the environment of the address (or the one an application is changed
 * in).
 * @param {{slug: string}} team
 * @param {string} environment - The environment code of the address.
 * @param {object} pending
 * @param {string} current
 * @returns {string}
 */
function backUrl (team, environment, pending, current) {
  const before = stepBefore(pending, current)

  if (before !== null) {
    return connectUrl(team.slug, environment, before)
  }

  const from = pending.target?.environment ?? environment

  return from
    ? environmentPageUrl(team.slug, from)
    : teamEnvironmentsUrl(team.slug)
}

/**
 * The journey this person has under way for this team, or undefined. One
 * left by anyone else, or for another team, is not theirs to continue.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamSlug
 * @returns {object | undefined}
 */
function pendingFor (request, teamSlug) {
  const pending = getPendingFederation(request)

  return pending &&
    pending.userId === getSessionUser(request)?.id &&
    pending.teamSlug === teamSlug
    ? pending
    : undefined
}

/**
 * Forgets the journey this person has under way for this team when it is for
 * another environment than the address's: its answers are not these, so the
 * questions start again here. An addition belongs to the environment it was
 * started in, a change to the one its application is in.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamSlug
 * @param {string} environment - The environment code of the address.
 */
function forgetOtherEnvironment (request, teamSlug, environment) {
  const pending = pendingFor(request, teamSlug)
  const held = pending?.target?.environment ?? pending?.start

  if (pending && held !== environment) {
    clearPendingFederation(request)
  }
}

/**
 * Keeps the answers given so far. The same answers keep their key, different
 * ones get a new one.
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamSlug
 * @param {object} changes - Answers to add to those held.
 * @returns {object} What is now held.
 */
function savePending (request, teamSlug, changes) {
  const known = pendingFor(request, teamSlug)
  const next = {
    ...known,
    ...changes,
    userId: getSessionUser(request).id,
    teamSlug
  }
  const same = known?.key && fingerprint(known) === fingerprint(next)
  // A confirmation that was tried belongs to its answers: other answers have
  // not been tried.
  const saved = {
    ...next,
    key: same ? known.key : randomUUID(),
    attempted: same ? Boolean(next.attempted) : false
  }

  setPendingFederation(request, saved)

  return saved
}

/**
 * Starts a journey afresh (nothing from an earlier one carries over).
 * @param {import('@hapi/hapi').Request} request
 * @param {string} teamSlug
 * @param {object} answers - What it starts with: `kind` and what is known.
 * @returns {object}
 */
function startPending (request, teamSlug, answers) {
  const saved = {
    ...answers,
    userId: getSessionUser(request).id,
    teamSlug,
    key: randomUUID()
  }

  setPendingFederation(request, saved)

  return saved
}

/**
 * Whether the journey holds the answers to its questions, so it can be checked.
 * @param {object | undefined} pending
 * @returns {boolean}
 */
function isAnswered (pending) {
  if (!pending?.host) {
    return false
  }

  if (pending.host === HOSTS.cdp) {
    return Boolean(pending.service) && hasEnvironments(pending)
  }

  return (
    Boolean(pending.principalId && pending.name) && hasEnvironments(pending)
  )
}

function hasEnvironments (pending) {
  return Array.isArray(pending.environments) && pending.environments.length > 0
}

export {
  STEP,
  KIND,
  asksEnvironments,
  forgetOtherEnvironment,
  stepAfter,
  stepBefore,
  backUrl,
  pendingFor,
  savePending,
  startPending,
  isAnswered
}
