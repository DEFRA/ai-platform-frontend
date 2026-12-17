// What the pages that follow a team request say about it. GitOps applies one
// change per team file at a time, so a request made while another is in
// flight waits as `queued`, which gets its own wording; the raw GitOps states
// are never shown (B09).
import { formatDate } from '../../../config/nunjucks/filters/format-date.js'

const REFERENCE_PREFIX = 'AIP-'
const REFERENCE_LENGTH = 5

// Only these two links help support on a failure, and only https ones are
// shown.
const PIPELINE_LINK_LABELS = {
  submitRun: 'Submit run',
  applyRun: 'Apply run'
}

/**
 * The reference a person quotes to the AI Platform team (D8): `AIP-` and the
 * last five characters of the deployment's operation id, in upper case.
 * @param {string | null | undefined} operationId
 * @returns {string | null}
 */
function supportReference (operationId) {
  if (typeof operationId !== 'string' || operationId.length === 0) {
    return null
  }

  return (
    `${REFERENCE_PREFIX}` +
    `${operationId.slice(-REFERENCE_LENGTH).toUpperCase()}`
  )
}

function timeOf (at) {
  return at ? formatDate(at, 'HH:mm') : null
}

function stepHint (state, at) {
  const time = timeOf(at)

  if (!time || state === 'waiting') {
    return undefined
  }

  return state === 'current' ? `Started at ${time}` : time
}

// What the person sees is three steps (D20 keeps the markers: a tick, a
// spinning ring, a grey ring). The backend has five: its request recorded and
// change committed are one "Request received", its setting up is "Setting up
// the model", and its resource check and last step (a secret a model does not
// give a team, so not shown, D15) are "Checking it works".
const STEP_LABELS = [
  'Request received',
  'Setting up the model',
  'Checking it works'
]
const STEP_GROUPS = [0, 0, 1, 2, 2]

// A group is done when every step in it is, waiting when none has started, and
// in progress in between.
function groupState (steps) {
  if (steps.every(({ state }) => state === 'done')) {
    return 'done'
  }

  if (steps.some(({ state }) => state === 'failed')) {
    return 'failed'
  }

  return steps.every(({ state }) => state === 'pending') ? 'waiting' : 'current'
}

/**
 * The backend's progress steps as the three step list items of the page: each
 * with its time as its hint ("10:41", or "Started at 10:42" for the one in
 * progress), from the first step in its group that has one.
 * @param {Array<{label: string, state: string, at?: string | null}> | null |
 *   undefined} progressSteps
 * @returns {Array<{text: string, state: string, hint?: string}>}
 */
function buildStepItems (progressSteps) {
  const steps = progressSteps ?? []

  return STEP_LABELS.map((text, group) => ({
    text,
    members: steps.filter(
      (_, index) => (STEP_GROUPS[index] ?? STEP_LABELS.length - 1) === group
    )
  }))
    .filter(({ members }) => members.length > 0)
    .map(({ text, members }) => {
      const state = groupState(members)

      return {
        text,
        state,
        hint: stepHint(state, members.find(({ at }) => at)?.at)
      }
    })
}

/**
 * The GitOps links worth showing for a failure, labelled and https only.
 * @param {Record<string, unknown>} [links]
 * @returns {Array<{href: string, text: string}>}
 */
function buildPipelineLinks (links = {}) {
  return Object.entries(PIPELINE_LINK_LABELS)
    .filter(
      ([key]) =>
        typeof links[key] === 'string' && links[key].startsWith('https://')
    )
    .map(([key, text]) => ({ href: links[key], text }))
}

export {
  DEPLOYMENT_FAILURE_STATUSES as FAILURE_STATUSES,
  DEPLOYMENT_QUEUED_STATUS as QUEUED_STATUS
} from '../../common/helpers/deployment-status.js'

export {
  supportReference,
  buildStepItems,
  buildPipelineLinks
}
