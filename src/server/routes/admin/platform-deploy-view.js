import { createHash } from 'node:crypto'

import {
  environmentName,
  environmentRegistryName
} from '../../common/helpers/environment-names.js'
import { formatUkDate } from '../../common/helpers/uk-time.js'
import {
  platformBreadcrumbs,
  platformCheckUrl,
  platformDeployUrl,
  RELEASES_STEP
} from './platform-page.js'
import { compareReleaseTags, settingsName } from './platform-settings-view.js'

// What the two pages of a platform deploy show and say, built from the
// backend's lists of releases and settings: choosing them, and checking before
// they are deployed. Nothing here reads the backend, the session or the
// request.

// The orders the backend gives a release or settings (`order`), and the
// reasons the check page asks for because of them.
const ROLLBACK = 'rollback'
const OUT_OF_ORDER = 'out-of-order'
const SETTINGS_ROLLBACK = 'settings-rollback'

/**
 * The most releases or settings the question will ask the backend for (a
 * multiple of 6).
 */
const MAX_RELEASES = 600

const ENVIRONMENTS_REPO_URL =
  'https://github.com/DEFRA/ai-platform-environments'

const WORDS = {
  chooseRelease: 'Choose a release to deploy',
  chooseSettings: 'Choose settings to deploy',
  chooseDifferent: 'Choose a different release or different settings',
  releaseNotListed: 'Choose a release from the list',
  settingsNotListed: 'Choose settings from the list',
  answersChanged:
    'Your answers changed in another window. Check the answers shown ' +
    'now, then deploy.',
  answersUnreadable:
    'We could not read your answers. Check the answers shown, then deploy.',
  notStarted:
    'We could not tell whether the deployment started. Check ' +
    'Platform deployments before you try again.',
  checkChanged:
    'The deployment details changed since you checked. Check the ' +
    'answers shown now, then deploy.',
  keyReusedHeading: 'Check your answers again',
  keyReusedMessage:
    'Something changed since you checked this deployment. Check your ' +
    'answers again.',
  keyReusedAction: 'Choose a release'
}

// The heading and note above Deploy (design F Words, 04, 05, 12, 13): what the
// deployment changes, and, as P7a, that the teams are applied again after it.
function deployWords (env, { releaseChanged, settingsChanged }) {
  const after = (same) =>
    `Checks and a plan run first, and nothing changes in ${env.name} ` +
    `if they fail. The teams in ${env.name} are then applied again ` +
    `at the same ${same}. You can leave the page while it happens.`

  if (!settingsChanged) {
    return {
      deployHeading: 'Now deploy the release',
      deployNote:
        `This changes the release ${env.name}’s platform runs. ` +
        `${after('release')}`
    }
  }

  return releaseChanged
    ? {
        deployHeading: 'Now deploy the release and settings',
        deployNote:
          `This changes the release and settings ${env.name}’s ` +
          `platform runs. ${after('release and settings')}`
      }
    : {
        deployHeading: 'Now deploy the settings',
        deployNote:
          `This changes the settings ${env.name}’s platform runs with. ` +
          `${after('release and settings')}`
      }
}

/**
 * An environment as the pages name it: Infradev, QA, then its portal name.
 * @param {string} code
 * @returns {{code: string, name: string, displayName: string}}
 */
function environmentOf (code) {
  return {
    code,
    name: environmentRegistryName(code),
    displayName: environmentName(code)
  }
}

/**
 * Why the check page asks for a reason, or null when it asks for none. A
 * rollback of either wins over out of order for the one box's label, and a
 * release rollback wins over a settings rollback (design F Words). A release
 * that is not changing never asks for one, whatever the backend says of its
 * order: settings alone ask only when they are earlier than the pin's, which
 * the backend says in the settings entry's `order`.
 * @param {{tag: string, order: string}} entry - The chosen release.
 * @param {{releases: Array<{tag: string, current?: boolean}>, pinned?:
 *   {release: string}}} releases
 * @param {{order?: string}} [settingsEntry] - The chosen settings.
 * @returns {'rollback' | 'settings-rollback' | 'out-of-order' | null}
 */
function reasonKind (entry, releases, settingsEntry) {
  const changing = entry.tag !== currentRelease(releases)

  if (changing && entry.order === ROLLBACK) {
    return ROLLBACK
  }

  if (settingsEntry?.order === ROLLBACK) {
    return SETTINGS_ROLLBACK
  }

  return changing && entry.order === OUT_OF_ORDER ? OUT_OF_ORDER : null
}

/**
 * Whether the deployment needs a reason: a rollback, a release the
 * environment before it has not run, or settings earlier than the pin's.
 * @param {{tag: string, order: string}} entry
 * @param {{releases: Array<{tag: string, current?: boolean}>, pinned?:
 *   {release: string}}} releases
 * @param {{order?: string}} [settingsEntry]
 * @returns {boolean}
 */
function reasonNeeded (entry, releases, settingsEntry) {
  return reasonKind(entry, releases, settingsEntry) !== null
}

function earlierName (releases) {
  return releases.promotesFrom
    ? environmentRegistryName(releases.promotesFrom)
    : 'the environment before it'
}

// The same name where a sentence starts with it (design F Words: "The
// environment before it" at the start, "the environment before it" within).
function earlierNameStarting (releases) {
  const name = earlierName(releases)

  return `${name[0].toUpperCase()}${name.slice(1)}`
}

/**
 * The release an environment is on now, the one the select starts on.
 * @param {{releases: Array<{tag: string, current?: boolean}>, pinned?:
 *   {release: string}}} releases
 * @returns {string | null}
 */
function currentRelease (releases) {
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
function releaseTooOldText (env, release) {
  return (
    `${release} is too old to deploy to ${env.name}: it does not ` +
    `support the settings ${env.name} now uses. Choose a newer release`
  )
}

/**
 * What to say is missing when a reason is needed and not given.
 * @param {{name: string}} env
 * @param {{tag: string, order: string}} entry
 * @param {{promotesFrom: string | null, releases: Array<{tag: string,
 *   current?: boolean}>, pinned?: {release: string}}} releases
 * @param {{order?: string}} [settingsEntry]
 * @returns {string}
 */
function reasonRequiredText (env, entry, releases, settingsEntry) {
  switch (reasonKind(entry, releases, settingsEntry)) {
    case ROLLBACK:
      return `Enter why you are rolling ${env.name} back`
    case SETTINGS_ROLLBACK:
      return `Enter why you are rolling ${env.name}’s settings back`
    default:
      return (
        'Enter why you are deploying a release ' +
        `${earlierName(releases)} has not run`
      )
  }
}

/**
 * What the page says of a reason that is too long.
 * @param {number} reasonMax
 * @returns {string}
 */
function reasonTooLongText (reasonMax) {
  return `Reason must be ${reasonMax} characters or fewer`
}

/**
 * What is wrong with the reason, or null: needed and empty, or too long.
 * @param {{name: string}} env
 * @param {{tag: string, order: string}} entry
 * @param {{promotesFrom: string | null}} releases
 * @param {string} reason - Already trimmed.
 * @param {number} reasonMax - The most characters the backend takes.
 * @param {{order?: string}} [settingsEntry]
 * @returns {string | null}
 */
function reasonProblem (
  env,
  entry,
  releases,
  reason,
  reasonMax,
  settingsEntry
) {
  if (reason === '') {
    return reasonRequiredText(env, entry, releases, settingsEntry)
  }

  return reason.length > reasonMax ? reasonTooLongText(reasonMax) : null
}

/**
 * The words for settings the backend finds are not a published settings
 * release (or whose commit is not on `main`).
 * @param {string} settings - The settings release asked for.
 * @returns {string}
 */
function settingsNotFoundText (settings) {
  return (
    `${settings} is not a published settings release. Choose settings ` +
    'from the list'
  )
}

/**
 * The settings the environment's pin names, the one the select starts on.
 * @param {{settings: Array<{tag: string, current?: boolean}>, pinned?:
 *   {settings?: string | null}}} list
 * @returns {string | null}
 */
function currentSettings (list) {
  return (
    list.settings.find(({ current }) => current)?.tag ??
    list.pinned?.settings ??
    null
  )
}

function selectIntro (env, releases, settings, promotesRunning) {
  const runs = releases.runs?.release

  if (!runs) {
    return `We do not know which release ${env.name} runs yet.`
  }

  const settingsRun = settingsName(settings.runs?.settings)
  const running = settingsRun
    ? `${env.name} runs ${runs} with settings ${settingsRun}.`
    : `${env.name} runs ${runs}.`

  if (!releases.promotesFrom) {
    return `${running} Choose a release, settings or both.`
  }

  const earlier = earlierName(releases)
  const earlierRuns = promotesRunning
    ? `; ${earlier} runs ${promotesRunning}`
    : ''

  return (
    `${running} Releases usually reach ${env.name} after ${earlier} ` +
    `has run them${earlierRuns}.`
  )
}

// The select starts on the release the environment is on, marked "(current)";
// where none is listed it starts on a first option that is not a release.
function releaseItems (releases, selected) {
  const chosen = selected ?? currentRelease(releases)
  const items = releases.releases.map(({ tag, publishedAt, current }) => ({
    value: tag,
    text:
      `${tag}, released ${formatUkDate(publishedAt)}` +
      `${current ? ' (current)' : ''}`,
    selected: tag === chosen
  }))

  return items.some(({ selected: isSelected }) => isSelected)
    ? items
    : [{ value: '', text: 'Choose a release', selected: true }, ...items]
}

// "{tag}, released {date}", as the releases are (design F, Settings offered);
// "{tag}" alone where the backend gives no date, which it does for a pinned or
// running release no longer published (never the epoch). The select starts on
// the settings the pin names, marked "(current)"; where it names none it
// starts on a first option that is not settings. The list is in version order,
// newest first, whatever order the backend gave.
function settingsText (tag, publishedAt) {
  return publishedAt ? `${tag}, released ${formatUkDate(publishedAt)}` : tag
}

function settingsItems (list, selected) {
  const chosen = selected ?? currentSettings(list)
  const items = [...list.settings]
    .sort((a, b) => compareReleaseTags(b.tag, a.tag))
    .map(({ tag, publishedAt, current }) => ({
      value: tag,
      text: `${settingsText(tag, publishedAt)}${current ? ' (current)' : ''}`,
      selected: tag === chosen
    }))

  return items.some(({ selected: isSelected }) => isSelected)
    ? items
    : [{ value: '', text: 'Choose settings', selected: true }, ...items]
}

// One entry for a message both fields show, linking to the first of them.
function summaryOf (problems) {
  const items = [
    problems.release && { text: problems.release, href: '#release' },
    problems.settings &&
      problems.settings !== problems.release && {
      text: problems.settings,
      href: '#settings'
    }
  ].filter(Boolean)

  return items.length > 0 ? items : null
}

/**
 * The context of the page that asks which release and settings to deploy.
 * @param {object} page
 * @param {{code: string, name: string, displayName: string}} page.env
 * @param {object} page.releases - The backend's list of releases.
 * @param {object} page.settings - The backend's list of settings.
 * @param {{releases?: number, settings?: number}} [page.limits] - How many of
 *   each were asked for; posted back so Show more adds to them.
 * @param {string | null} [page.promotesRunning] - What the earlier
 *   environment runs.
 * @param {{release?: string, settings?: string}} [page.selected] - What to
 *   show chosen; the current release and settings when not given.
 * @param {{release?: string, settings?: string}} [page.problems] - What is
 *   wrong with each choice.
 * @returns {object}
 */
function selectContext ({
  env,
  releases,
  settings,
  limits = {},
  promotesRunning = null,
  selected = {},
  problems = {}
}) {
  const heading = `Deploy to ${env.name}`
  const limit = limits.releases ?? RELEASES_STEP
  const settingsLimit = limits.settings ?? RELEASES_STEP
  const errorSummary = summaryOf(problems)

  return {
    pageTitle: `${errorSummary ? 'Error: ' : ''}${heading} - Admin`,
    heading,
    caption: 'Platform deployments',
    breadcrumbs: platformBreadcrumbs(heading),
    env,
    formAction: platformDeployUrl(env.code),
    intro: selectIntro(env, releases, settings, promotesRunning),
    hint:
      `Newest first, ${RELEASES_STEP} at a time. Only published ` +
      'releases of the platform are listed.',
    releaseItems: releaseItems(releases, selected.release),
    limit,
    showMore: Boolean(releases.hasMore) && limit < MAX_RELEASES,
    settingsHint:
      `Releases of ${env.name}’s settings in ai-platform-environments, ` +
      `newest first, ${RELEASES_STEP} at a time.`,
    settingsItems: settingsItems(settings, selected.settings),
    settingsLimit,
    showMoreSettings: Boolean(settings.hasMore) && settingsLimit < MAX_RELEASES,
    errorSummary,
    fieldError: problems.release ? { text: problems.release } : null,
    settingsError: problems.settings ? { text: problems.settings } : null
  }
}

// Where what the environment runs is not known, the warning names the pin as
// the current release and never as what runs now (P2-F9, design F Words).
function rollbackWarning (env, entry, releases) {
  const runs = releases.runs?.release

  if (!runs) {
    return (
      `${entry.tag} is earlier than ${releases.pinned.release}, the ` +
      `current release for ${env.name}, so this deployment is recorded ` +
      'as a rollback.'
    )
  }

  return (
    `${entry.tag} is earlier than ${runs}, the release ${env.name} ` +
    `runs now. Deploying it rolls ${env.name} back.`
  )
}

// What to warn of about the release: a rollback, with a second warning when
// the earlier environment has not run it either (design F12b), or an out of
// order release. A release that is not changing, or in order, warns of nothing.
// The frontend does not work the order out: the backend gives it.
function releaseWarnings (env, entry, releases) {
  if (entry.tag === currentRelease(releases)) {
    return []
  }

  const earlier = earlierName(releases)
  const starting = earlierNameStarting(releases)

  if (entry.order === ROLLBACK) {
    return [
      rollbackWarning(env, entry, releases),
      ...(entry.outOfOrder
        ? [
            `${starting} has not run ${entry.tag}. Releases usually ` +
              `reach ${env.name} after ${earlier}.`
          ]
        : [])
    ]
  }

  return entry.order === OUT_OF_ORDER
    ? [
        `${starting} has not run ${entry.tag}. Releases usually ` +
          `reach ${env.name} after ${earlier}, so this deployment is ` +
          'recorded as out of order.'
      ]
    : []
}

function settingsWarnings (env, settingsEntry) {
  return settingsEntry.order === ROLLBACK
    ? [
        `Deploying ${settingsEntry.tag} rolls ${env.name}’s settings ` +
          'back, so this deployment is recorded as a settings rollback.'
      ]
    : []
}

// The one reason box's label: a rollback wins over out of order (D7), and the
// release's over the settings' (design F Words).
function reasonLabelFor (env, kind, releases) {
  switch (kind) {
    case ROLLBACK:
      return `Why are you rolling ${env.name} back?`
    case SETTINGS_ROLLBACK:
      return `Why are you rolling ${env.name}’s settings back?`
    case OUT_OF_ORDER:
      return (
        `Why are you deploying a release ${earlierName(releases)} has ` +
        'not run?'
      )
    default:
      return undefined
  }
}

function warningsFor (env, entry, releases, settingsEntry) {
  return {
    warnings: [
      ...releaseWarnings(env, entry, releases),
      ...settingsWarnings(env, settingsEntry)
    ],
    reasonLabel: reasonLabelFor(
      env,
      reasonKind(entry, releases, settingsEntry),
      releases
    )
  }
}

/**
 * What the check page showed, as one short value the form posts back: the
 * release and the one it replaces, the chosen and the current settings, the
 * words saying whether the settings apply or undo changes, the warnings and
 * the reason's label. The confirmation is compared with what is shown at that
 * moment, so a pin that moved, a settings merge, or a release that is now a
 * rollback, is checked again (R1-3).
 * @param {object} shown
 * @param {string} shown.release - The release row.
 * @param {string | null} shown.chosenSettings - The chosen settings release's
 *   tag.
 * @param {string | null} shown.currentSettings - The pin's settings release's
 *   tag.
 * @param {string | null} shown.direction - The applies or undoes words.
 * @param {string[]} shown.warnings
 * @param {string} [shown.reasonLabel]
 * @returns {string}
 */
function shownDigest ({
  release,
  chosenSettings,
  currentSettings: pinned,
  direction,
  warnings,
  reasonLabel
}) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        release,
        chosenSettings,
        pinned,
        direction,
        warnings,
        reasonLabel ?? null
      ])
    )
    .digest('hex')
}

// Where the chosen settings stand against the pin's: nothing when they are the
// pin's or it names none, else the words saying whether deploying them applies
// or undoes the changes, with GitHub's comparison from the earlier release to
// the later (a three-dot compare from the newer one shows nothing; Q2 A, and
// 3 December 2026: between the two tags). Whether they are earlier is the
// backend's `order`, by version, never by date or place in the list; the
// comparison still needs which tag is the older.
function settingsChange (env, list, chosen) {
  const pinned = currentSettings(list)

  if (!pinned || chosen.tag === pinned) {
    return null
  }

  const newer = chosen.order !== ROLLBACK
  const [older, later] = newer ? [pinned, chosen.tag] : [chosen.tag, pinned]
  const effect = newer
    ? 'applies the changes between them'
    : 'undoes the changes between them'

  return {
    text:
      `${chosen.tag} is ${newer ? 'newer' : 'earlier'} than ${pinned}, ` +
      `${env.name}’s current settings, so deploying it ${effect}.`,
    compareUrl: `${ENVIRONMENTS_REPO_URL}/compare/${older}...${later}`,
    compareText: `between ${older} and ${later}`
  }
}

// "{release}, replacing {current} (current)", or "{current} (current), not
// changing" for a release that is not changing.
function releaseRowText (entry, current) {
  if (!current) {
    return entry.tag
  }

  return entry.tag === current
    ? `${current} (current), not changing`
    : `${entry.tag}, replacing ${current} (current)`
}

// The same for the settings: "{settings}, replacing {current settings}
// (current)", or "{current settings} (current), not changing".
function settingsRowText (chosen, pinned) {
  if (!pinned) {
    return chosen.tag
  }

  return chosen.tag === pinned
    ? `${pinned} (current), not changing`
    : `${chosen.tag}, replacing ${pinned} (current)`
}

/**
 * The context of the page that checks the choice before it is deployed.
 * @param {object} page
 * @param {{code: string, name: string, displayName: string}} page.env
 * @param {object} page.releases - The backend's list of releases.
 * @param {object} page.settings - The backend's list of settings.
 * @param {{tag: string, order: string, outOfOrder?: boolean}} page.entry -
 *   The chosen release.
 * @param {{tag: string}} page.settingsEntry - The chosen settings release.
 * @param {string} page.key - The key of this check, posted with the
 *   confirmation.
 * @param {string} [page.reason] - What was typed.
 * @param {string} [page.reasonError] - What is wrong with the reason.
 * @param {string} [page.errorMessage] - What went wrong that is not the reason.
 * @returns {object}
 */
function checkContext ({
  env,
  releases,
  settings,
  entry,
  settingsEntry,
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
  const pinned = currentSettings(settings)
  const release = releaseRowText(entry, current)
  const releaseChanged = entry.tag !== current
  const change = settingsChange(env, settings, settingsEntry)
  const { warnings, reasonLabel } = warningsFor(
    env,
    entry,
    releases,
    settingsEntry
  )

  return {
    pageTitle: `${failed ? 'Error: ' : ''}Check before you deploy - Admin`,
    heading: 'Check before you deploy',
    breadcrumbs: platformBreadcrumbs(`Deploy to ${env.name}`),
    env,
    release,
    settingsValue: settingsRowText(settingsEntry, pinned),
    settingsChange: change,
    ...deployWords(env, {
      releaseChanged,
      settingsChanged: settingsEntry.tag !== pinned
    }),
    key,
    shown: shownDigest({
      release,
      chosenSettings: settingsEntry.tag,
      currentSettings: pinned,
      direction: change?.text ?? null,
      warnings,
      reasonLabel
    }),
    changeUrl: platformDeployUrl(env.code),
    formAction: platformCheckUrl(env.code),
    warnings,
    reasonLabel,
    reasonValue: reason,
    reasonError: reasonError ? { text: reasonError } : null,
    errorSummary: failed ? [summary] : null
  }
}

export {
  MAX_RELEASES,
  ENVIRONMENTS_REPO_URL,
  WORDS,
  environmentOf,
  reasonKind,
  reasonNeeded,
  currentRelease,
  releaseTooOldText,
  reasonRequiredText,
  reasonTooLongText,
  reasonProblem,
  settingsNotFoundText,
  currentSettings,
  selectContext,
  checkContext
}
