import {
  environmentName,
  environmentPlaces,
  environmentRegistryName
} from '../../common/helpers/environment-names.js'
import { formatWhen } from '../environments/environment-view.js'
import {
  askedByText,
  buildOperationSteps,
  stepPosition,
  timeOf
} from '../environments/operation-view.js'
import { platformDeployUrl, platformOperationUrl } from './platform-page.js'
import {
  onlySettingsChanged,
  settingsName,
  whatChanged
} from './platform-settings-view.js'

// What the Platform tab shows, built from `GET /v1/admin/platform`: a card for
// each environment, the deployments in progress and the recent ones. Nothing
// here reads the backend or the request.

const TAG_AVAILABLE = { text: 'Available', tagClass: 'govuk-tag--green' }
const TAG_DEPLOYING = { text: 'Deploying', tagClass: 'govuk-tag--yellow' }
const TAG_NOT_AVAILABLE = {
  text: 'Not available yet',
  tagClass: 'govuk-tag--grey'
}

const RESULT_DONE = { text: 'Done', tagClass: 'govuk-tag--green' }
const RESULT_FAILED = { text: 'Failed', tagClass: 'govuk-tag--red' }
const RESULT_IN_PROGRESS = {
  text: 'In progress',
  tagClass: 'govuk-tag--yellow'
}

const RESULT_COMMITTED = { text: 'Committed', tagClass: 'govuk-tag--grey' }

const DONE_STATES = new Set(['deployed', 'verified', 'active'])
const FAILED_STATES = new Set(['checks-failed', 'deploy-failed', 'timed-out'])

const ORDER_NOTES = { rollback: 'rollback', 'out-of-order': 'out of order' }

// Design F Words (page 01): the notes of a recent change.
const SOURCE_NOTES = {
  release: 'pinned by a release',
  'break-glass': 'break-glass'
}

// From P7b a pin a settings merge wrote is a release's `autoPin` to the
// backend (`source` `release`), told apart by its pin: the release as it was,
// the settings changed (design F, Changes outside the portal).
const SETTINGS_MERGE_NOTE = 'pinned by a settings change'

// A change the portal did not start has no person who asked and no portal
// page (`GET /v1/admin/operations/{id}` is for the portal's own), so one in
// progress is named by where it came from, in the words of Recent changes
// (design F, Changes outside the portal and Words), as "Pinned by a release at
// 10:00": capitalised, as it starts the line.

/**
 * Whether the portal started a change, and so has a page for it.
 * @param {{source?: string}} change
 * @returns {boolean}
 */
function startedInPortal (change) {
  return !SOURCE_NOTES[change.source]
}

function sourceNoteOf (change) {
  const note = SOURCE_NOTES[change.source]

  return change.source === 'release' && onlySettingsChanged(change)
    ? SETTINGS_MERGE_NOTE
    : note
}

function cardBase (code) {
  return {
    code,
    name: environmentRegistryName(code),
    displayName: environmentName(code)
  }
}

function unavailableCard (base) {
  return {
    ...base,
    available: false,
    tag: TAG_NOT_AVAILABLE,
    message:
      `You cannot deploy to ${base.name} yet. It is added here when ` +
      'the environment is ready.'
  }
}

// "19 November", or "today at 10:30", for a time: the value of the Deployed
// row,
// whose key already says "Deployed".
function deployedWhen (at, now) {
  return formatWhen(at, now).replace(/^Today/, 'today')
}

function releaseRow (runs) {
  return { key: 'Release', value: runs?.release ?? 'Not known yet' }
}

// The tag of the settings release the environment last applied. `runs.settings`
// is `{tag, sha}`.
function settingsRow (runs) {
  const tag = settingsName(runs?.settings?.tag)

  return { key: 'Settings', value: tag ?? 'Not known yet' }
}

// When the environment last applied: the platform apply applies the release and
// the settings together, so one Deployed row after both says it once (design F,
// Each pin's version and date). No row when the backend gives no time.
// `testId` keeps the hook the journey tests read.
function deployedRows (runs, now) {
  return runs?.deployedAt
    ? [
        {
          key: 'Deployed',
          value: deployedWhen(runs.deployedAt, now),
          testId: 'deployed-when'
        }
      ]
    : []
}

// What the card says is deploying: "{release} is deploying" as P7a, and
// "Deploying {what}" where the settings change too, which is no plural clause.
// The open operation carries what its pin changes (`release`,
// `previousRelease`,
// `settings`, `previousSettings`), so the note reads that one object.
function deployingNote (open) {
  const what = whatChanged(open)
  const deploying =
    what === open.release ? `${what} is deploying.` : `Deploying ${what}.`

  return `${deploying} You can deploy again when it finishes.`
}

function availableCard (base, entry, { now }) {
  const open = entry.openOperation

  // While a deployment is open the card keeps its Release, Settings and
  // Deployed rows as they were and the note names what is deploying (design F8,
  // screen 09).
  return {
    ...base,
    available: true,
    tag: open ? TAG_DEPLOYING : TAG_AVAILABLE,
    rows: [
      releaseRow(entry.runs),
      settingsRow(entry.runs),
      ...deployedRows(entry.runs, now)
    ],
    deployLocked: Boolean(open),
    deployUrl: open ? null : platformDeployUrl(entry.name),
    note: open ? deployingNote(open) : null
  }
}

/**
 * A card for each environment a release moves through, in order. An
 * environment the backend lists can be deployed to, whichever code the teams
 * use for its place (`dev` and `infradev` are one place: a backend that lists
 * both has a card for each); a place it lists nothing for keeps its card and
 * says it is not available yet.
 * @param {Array<{name: string, runs: object | null, openOperation: object |
 *   null}>} environments
 * @param {{now?: Date}} [context]
 * @returns {object[]}
 */
function buildCards (environments, { now = new Date() } = {}) {
  return environmentPlaces().flatMap((place) => {
    const listed = environments.filter(({ name }) => place.codes.includes(name))

    return listed.length > 0
      ? listed.map((entry) =>
        availableCard(cardBase(entry.name), entry, { now })
      )
      : [unavailableCard(cardBase(place.environment))]
  })
}

function sourceText (change) {
  const note = sourceNoteOf(change)
  const label = `${note[0].toUpperCase()}${note.slice(1)}`
  const time = timeOf(change.createdAt)

  return time ? `${label} at ${time}` : label
}

/**
 * The deployments in progress, each with its steps where they could be read.
 * A change the portal did not start has no steps and no page to follow it on.
 * @param {object[]} changes - `inProgress` of the backend's answer.
 * @param {Map<string, object[]>} stepsById - The backend's steps by operation.
 * @returns {object[]}
 */
function buildChangesInProgress (changes, stepsById) {
  return changes.map((change) => {
    const steps = stepsById.get(change.id) ?? []
    const own = startedInPortal(change)

    return {
      id: change.id,
      heading:
        `Deploying ${whatChanged(change)} in ` +
        `${environmentRegistryName(change.environment)}`,
      askedBy: own
        ? askedByText(change.requestedByName, change.createdAt)
        : sourceText(change),
      stepText: stepPosition(steps),
      steps: buildOperationSteps(steps),
      href: own ? platformOperationUrl(change.id) : null
    }
  })
}

// A break-glass change is recorded once, at the commit, and never moves: the
// portal does not follow its apply, so it is shown as committed, not as in
// progress for ever (P2-F10, design F Words).
function resultOf ({ source, state }) {
  if (source === 'break-glass') {
    return RESULT_COMMITTED
  }

  if (DONE_STATES.has(state)) {
    return RESULT_DONE
  }

  return FAILED_STATES.has(state) ? RESULT_FAILED : RESULT_IN_PROGRESS
}

function changeText (change) {
  const notes = [
    ORDER_NOTES[change.order],
    change.settingsOrder === 'rollback' ? 'settings rollback' : null,
    sourceNoteOf(change)
  ].filter(Boolean)
  const text = `Deploy ${whatChanged(change)}`

  return notes.length > 0 ? `${text} (${notes.join(', ')})` : text
}

/**
 * The recent deployments as the rows of Recent changes.
 * @param {object[]} changes - `recent` of the backend's answer.
 * @param {{now?: Date}} [context]
 * @returns {object[]}
 */
function buildRecentRows (changes, { now = new Date() } = {}) {
  return changes.map((change) => ({
    id: change.id,
    createdAt: change.createdAt,
    when: formatWhen(change.createdAt, now),
    change: changeText(change),
    environmentName: environmentRegistryName(change.environment),
    result: resultOf(change),
    failure: null
  }))
}

export {
  startedInPortal,
  buildCards,
  buildChangesInProgress,
  buildRecentRows
}
