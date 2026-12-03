import { createHash } from 'node:crypto'

import {
  environmentName,
  environmentRegistryName
} from '#/server/common/helpers/environment-names.js'
import { formatUkDate } from '#/server/common/helpers/uk-time.js'
import {
  platformBreadcrumbs,
  platformCheckUrl,
  platformDeployUrl,
  RELEASES_STEP
} from './platform-page.js'

// What the two pages of a platform deploy show and say, built from the
// backend's list of releases: choosing the release, and checking before it is
// deployed. Nothing here reads the backend, the session or the request.

export const MAX_REASON_LENGTH = 500

/** The most releases the question will ask the backend for (a multiple of 6). */
export const MAX_RELEASES = 600

export const WORDS = {
  chooseRelease: 'Choose a release to deploy',
  chooseDifferent: 'Choose a different release',
  releaseNotListed: 'Choose a release from the list',
  reasonTooLong: `Reason must be ${MAX_REASON_LENGTH} characters or fewer`,
  answersChanged:
    'Your answers changed in another window. Check the answers shown now, then deploy.',
  answersUnreadable:
    'We could not read your answers. Check the answers shown, then deploy.',
  notStarted:
    'We could not tell whether the deployment started. Check Platform deployments before you try again.',
  checkChanged:
    'The release details changed since you checked. Check the answers shown now, then deploy.',
  keyReusedHeading: 'Check your answers again',
  keyReusedMessage:
    'Something changed since you checked this deployment. Check your answers again.',
  keyReusedAction: 'Choose a release'
}

/**
 * An environment as the pages name it: Infradev, QA, then its portal name.
 * @param {string} code
 * @returns {{code: string, name: string, displayName: string}}
 */
export function environmentOf(code) {
  return {
    code,
    name: environmentRegistryName(code),
    displayName: environmentName(code)
  }
}

/**
 * Whether the release changes the environment in a way that needs a reason:
 * a rollback, or a release the environment before it has not run.
 * @param {{order: string}} entry
 * @returns {boolean}
 */
export function reasonNeeded(entry) {
  return entry.order !== 'in-order'
}

function earlierName(releases) {
  return releases.promotesFrom
    ? environmentRegistryName(releases.promotesFrom)
    : 'the environment before it'
}

// The same name where a sentence starts with it (design F Words: "The
// environment before it" at the start, "the environment before it" within).
function earlierNameStarting(releases) {
  const name = earlierName(releases)

  return `${name[0].toUpperCase()}${name.slice(1)}`
}

/**
 * The release an environment is on now, the one the select starts on.
 * @param {{releases: Array<{tag: string, current?: boolean}>, pinned?: {release: string}}} releases
 * @returns {string | null}
 */
export function currentRelease(releases) {
  return (
    releases.releases.find(({ current }) => current)?.tag ??
    releases.pinned?.release ??
    null
  )
}

/**
 * The words for a release the backend will not take for an environment, whose
 * pin has settings this release's pin schema does not carry (D14).
 * @param {{name: string}} env
 * @param {string} release
 * @returns {string}
 */
export function releaseTooOldText(env, release) {
  return `${release} is too old to deploy to ${env.name}: it does not support the settings ${env.name} now uses. Choose a newer release`
}

/**
 * What to say is missing when a reason is needed and not given.
 * @param {{name: string}} env
 * @param {{order: string}} entry
 * @param {{promotesFrom: string | null}} releases
 * @returns {string}
 */
export function reasonRequiredText(env, entry, releases) {
  return entry.order === 'rollback'
    ? `Enter why you are rolling ${env.name} back`
    : `Enter why you are deploying a release ${earlierName(releases)} has not run`
}

/**
 * What is wrong with the reason, or null: needed and empty, or too long.
 * @param {{name: string}} env
 * @param {{order: string}} entry
 * @param {{promotesFrom: string | null}} releases
 * @param {string} reason - Already trimmed.
 * @returns {string | null}
 */
export function reasonProblem(env, entry, releases, reason) {
  if (reason === '') {
    return reasonRequiredText(env, entry, releases)
  }

  return reason.length > MAX_REASON_LENGTH ? WORDS.reasonTooLong : null
}

function selectIntro(env, releases, promotesRunning) {
  const runs = releases.runs?.release

  if (!runs) {
    return `We do not know which release ${env.name} runs yet.`
  }

  if (!releases.promotesFrom) {
    return `${env.name} runs ${runs}. Choose a newer release to upgrade it, or an earlier one to roll it back.`
  }

  const earlier = earlierName(releases)
  const earlierRuns = promotesRunning
    ? `; ${earlier} runs ${promotesRunning}`
    : ''

  return `${env.name} runs ${runs}. Releases usually reach ${env.name} after ${earlier} has run them${earlierRuns}.`
}

// The select starts on the release the environment is on, marked "(current)";
// where none is listed it starts on a first option that is not a release.
function releaseItems(releases, selected) {
  const chosen = selected ?? currentRelease(releases)
  const items = releases.releases.map(({ tag, publishedAt, current }) => ({
    value: tag,
    text: `${tag}, released ${formatUkDate(publishedAt)}${current ? ' (current)' : ''}`,
    selected: tag === chosen
  }))

  return items.some(({ selected: isSelected }) => isSelected)
    ? items
    : [{ value: '', text: 'Choose a release', selected: true }, ...items]
}

/**
 * The context of the page that asks which release to deploy.
 * @param {object} page
 * @param {{code: string, name: string, displayName: string}} page.env
 * @param {object} page.releases - The backend's answer.
 * @param {number} [page.limit] - How many releases were asked for; posted back so Show more adds to it.
 * @param {string | null} [page.promotesRunning] - What the earlier environment runs.
 * @param {string} [page.selected] - The release to show chosen; the current one when not given.
 * @param {string} [page.problem] - What is wrong with the choice.
 * @returns {object}
 */
export function selectContext({
  env,
  releases,
  limit = RELEASES_STEP,
  promotesRunning = null,
  selected,
  problem
}) {
  const heading = `Deploy to ${env.name}`

  return {
    pageTitle: `${problem ? 'Error: ' : ''}${heading} - Admin`,
    heading,
    caption: 'Platform deployments',
    breadcrumbs: platformBreadcrumbs(heading),
    env,
    formAction: platformDeployUrl(env.code),
    intro: selectIntro(env, releases, promotesRunning),
    hint: `Newest first, ${RELEASES_STEP} at a time. Only published releases of the platform are listed.`,
    releaseItems: releaseItems(releases, selected),
    limit,
    showMore: Boolean(releases.hasMore) && limit < MAX_RELEASES,
    errorSummary: problem ? [{ text: problem, href: '#release' }] : null,
    fieldError: problem ? { text: problem } : null
  }
}

// Where what the environment runs is not known, the warning names the pin as
// the current release and never as what runs now (P2-F9, design F Words).
function rollbackWarning(env, entry, releases) {
  const runs = releases.runs?.release

  if (!runs) {
    return `${entry.tag} is earlier than ${releases.pinned.release}, the current release for ${env.name}, so this deployment is recorded as a rollback.`
  }

  return `${entry.tag} is earlier than ${runs}, the release ${env.name} runs now. Deploying it rolls ${env.name} back.`
}

// What to warn of, and the one reason box's label. A rollback wins the label
// (D7); when the backend also marks it `outOfOrder` (the earlier environment
// has not applied it), that is a second warning above the same box (design
// F12b). The frontend does not work this out.
function warningsFor(env, entry, releases) {
  const earlier = earlierName(releases)
  const starting = earlierNameStarting(releases)

  if (entry.order === 'rollback') {
    return {
      warnings: [
        rollbackWarning(env, entry, releases),
        ...(entry.outOfOrder
          ? [
              `${starting} has not run ${entry.tag}. Releases usually reach ${env.name} after ${earlier}.`
            ]
          : [])
      ],
      reasonLabel: `Why are you rolling ${env.name} back?`
    }
  }

  if (entry.order === 'out-of-order') {
    return {
      warnings: [
        `${starting} has not run ${entry.tag}. Releases usually reach ${env.name} after ${earlier}, so this deployment is recorded as out of order.`
      ],
      reasonLabel: `Why are you deploying a release ${earlier} has not run?`
    }
  }

  return { warnings: [] }
}

/**
 * What the check page showed, as one short value the form posts back: the
 * release and the one it replaces, the warnings and the reason's label. The
 * confirmation is compared with what is shown at that moment, so a pin that
 * moved, or a release that is now a rollback, is checked again.
 * @param {string} release
 * @param {string[]} warnings
 * @param {string} [reasonLabel]
 * @returns {string}
 */
function shownDigest(release, warnings, reasonLabel) {
  return createHash('sha256')
    .update(JSON.stringify([release, warnings, reasonLabel ?? null]))
    .digest('hex')
}

/**
 * The context of the page that checks the choice before it is deployed.
 * @param {object} page
 * @param {{code: string, name: string, displayName: string}} page.env
 * @param {object} page.releases - The backend's answer.
 * @param {{tag: string, order: string, outOfOrder?: boolean}} page.entry - The chosen release.
 * @param {string} page.key - The key of this check, posted with the confirmation.
 * @param {string} [page.reason] - What was typed.
 * @param {string} [page.reasonError] - What is wrong with the reason.
 * @param {string} [page.errorMessage] - What went wrong that is not the reason.
 * @returns {object}
 */
export function checkContext({
  env,
  releases,
  entry,
  key,
  reason = '',
  reasonError,
  errorMessage
}) {
  const failed = Boolean(reasonError ?? errorMessage)
  const summary = reasonError
    ? { text: reasonError, href: '#reason' }
    : { text: errorMessage, href: '#change-release' }
  const current = currentRelease(releases)
  const release = current
    ? `${entry.tag}, replacing ${current} (current)`
    : entry.tag
  const { warnings, reasonLabel } = warningsFor(env, entry, releases)

  return {
    pageTitle: `${failed ? 'Error: ' : ''}Check before you deploy - Admin`,
    heading: 'Check before you deploy',
    breadcrumbs: platformBreadcrumbs(`Deploy to ${env.name}`),
    env,
    release,
    key,
    shown: shownDigest(release, warnings, reasonLabel),
    changeUrl: platformDeployUrl(env.code),
    formAction: platformCheckUrl(env.code),
    warnings,
    reasonLabel,
    reasonValue: reason,
    reasonError: reasonError ? { text: reasonError } : null,
    errorSummary: failed ? [summary] : null
  }
}
