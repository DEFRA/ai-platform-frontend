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

  if (state === 'failed') {
    return `Failed at ${time}`
  }

  return state === 'current' ? `Started at ${time}` : time
}

// A model's progress is the backend's own steps, every one of them and in its
// words ("Request recorded", "Change committed", "Setting up {model}",
// "Checking your resources", "Preparing your client secret"): the page's
// original steps (G-chunk-1d, Gx.6). An application's five operation steps
// are what a person sees as three (D20 keeps the markers: a tick, a spinning
// ring, a grey ring): its request recorded and change committed are the
// first, its deploying is the second, and its resource check and last step
// are the third.
const APPLICATION_STEP_LABELS = [
  'Request received',
  'Setting up the application',
  'Checking it works'
]
const STEP_GROUPS = [0, 0, 1, 2, 2]

// The step list's states for the backend's operation step statuses; one it
// does not know has not started.
const OPERATION_STATES = { done: 'done', current: 'current', failed: 'failed' }

// A group is done when every step in it is, failed when one is, waiting when
// none has started, and in progress in between.
function groupState (steps) {
  if (steps.every(({ state }) => state === 'done')) {
    return 'done'
  }

  if (steps.some(({ state }) => state === 'failed')) {
    return 'failed'
  }

  return steps.every(({ state }) => state === 'pending' || state === 'waiting')
    ? 'waiting'
    : 'current'
}

// The steps, as `{state, at}`, folded into the labels: each with its time as
// its hint ("10:41", "Started at 10:42" for the one in progress), from the
// first step in its group that has one.
function foldSteps (steps, labels) {
  return labels
    .map((text, group) => ({
      text,
      members: steps.filter(
        (_, index) => (STEP_GROUPS[index] ?? labels.length - 1) === group
      )
    }))
    .filter(({ members }) => members.length > 0)
    .map(({ text, members }) => {
      const state = groupState(members)

      return {
        text,
        state,
        hint: stepHint(state, timeOfGroup(state, members))
      }
    })
}

// The timestamp a group's hint is of: a failed group's is its failed step's
// own, never an earlier step in the same group that happened to finish first.
function timeOfGroup (state, members) {
  if (state === 'failed') {
    return members.find(({ state: memberState }) => memberState === 'failed')
      ?.at
  }

  return members.find(({ at }) => at)?.at
}

/**
 * The backend's progress steps of a model as the step list items of the page,
 * every step in the backend's words: a step the backend calls `pending` is
 * waiting, and each one with a time carries it as its hint ("10:41", "Started
 * at 10:42" for the one in progress).
 * @param {Array<{label: string, state: string, at?: string | null}> | null |
 *   undefined} progressSteps
 * @returns {Array<{text: string, state: string, hint?: string}>}
 */
function buildStepItems (progressSteps) {
  return (progressSteps ?? []).map(({ label, state, at }) => {
    const itemState = state === 'pending' ? 'waiting' : state

    return { text: label, state: itemState, hint: stepHint(itemState, at) }
  })
}

/**
 * The steps of an operation (connecting an application) as the three step
 * list items of the page, folded the same way.
 * @param {Array<{label: string, status: string, at?: string | null}> |
 *   null | undefined} operationSteps
 * @returns {Array<{text: string, state: string, hint?: string}>}
 */
function buildApplicationStepItems (operationSteps) {
  return foldSteps(
    (operationSteps ?? []).map(({ status, at }) => ({
      state: OPERATION_STATES[status] ?? 'pending',
      at
    })),
    APPLICATION_STEP_LABELS
  )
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
  buildApplicationStepItems,
  buildPipelineLinks
}
