import { environmentRegistryName } from
  '../../common/helpers/environment-names.js'
import { formatWhen } from '../environments/environment-view.js'
import {
  askedByText,
  buildOperationSteps,
  stepPosition
} from '../environments/operation-view.js'
import {
  platformBreadcrumbs,
  platformDeployUrl,
  platformRetryUrl
} from './platform-page.js'
import {
  onlySettingsChanged,
  settingsChanged,
  settingsName,
  startingSentence,
  whatChanged
} from './platform-settings-view.js'

// What the page that follows a platform deployment shows and says (designs 06
// to 08b and 14 to 15b), built from `GET /v1/admin/operations/{id}` for an
// operation that holds a pin. The backend decides the steps and their
// statuses and what failed; this chooses the words. Nothing here reads the
// backend, the session or the request.

const FAILED_TITLE = 'was not deployed to'
const FAILED_TITLE_PLURAL = 'were not deployed to'
const UNFINISHED_TITLE = 'did not finish deploying to'
const REPLACED_TITLE = 'was replaced before it was deployed'
const REPLACED_TITLE_PLURAL = 'were replaced before they were deployed'

const TAG_OUT_OF_ORDER = { text: 'Out of order', tagClass: 'govuk-tag--orange' }
const TAG_ROLLBACK = { text: 'Rollback', tagClass: 'govuk-tag--blue' }

const TIMED_OUT_REASON = 'It did not finish in the time allowed.'

const LEAD_IN_PROGRESS =
  'You can leave this page and come back. Progress also shows on the ' +
  'Platform deployments tab.'
const LEAD_OTHER = 'This deployment did not go through. Read why below.'

// What failed, by the code the backend gives. A stale pin ends as a refused
// check (`checks-failed`) with the code `stale-revision`.
const KINDS = {
  'checks-failed': 'checks',
  'stale-revision': 'stale',
  'deploy-failed': 'apply',
  'timed-out': 'timed-out'
}

// The kinds whose words say what the environment runs now.
const KINDS_THAT_NAME_WHAT_RUNS = new Set(['checks', 'apply'])

function httpsOnly (url) {
  return typeof url === 'string' && url.startsWith('https://') ? url : null
}

function failedStep (operation) {
  return operation.steps.some(({ status }) => status === 'failed')
}

function isDone (operation) {
  return operation.steps.at(-1)?.status === 'done'
}

function phaseOf (operation) {
  if (operation.failure || failedStep(operation)) {
    return 'failed'
  }

  return isDone(operation) ? 'done' : 'progress'
}

function kindOf (operation) {
  return KINDS[operation.failure?.code] ?? 'other'
}

/**
 * Whether the page's words depend on the environment as the platform holds it:
 * the environment before it, for an out of order release, or the release it
 * runs now, for a refused check or a failed apply. The page that follows asks
 * for it only then.
 * @param {object} operation - `operation` of `GET /v1/admin/operations/{id}`,
 *   one that holds a pin.
 * @returns {boolean}
 */
function needsEnvironment (operation) {
  return (
    operation.platform.order === 'out-of-order' ||
    KINDS_THAT_NAME_WHAT_RUNS.has(kindOf(operation))
  )
}

function earlierName (promotesFrom) {
  return promotesFrom
    ? environmentRegistryName(promotesFrom)
    : 'The environment before it'
}

// The tag and the words for a release that is not in order; none for one in
// order. A rollback names no release: the operation keeps the pin it replaces,
// which after a failed apply is not the release the order was decided against
// (what runs, else the pin, D7), and once deployed what runs is the release
// itself (P2-F9).
function orderOf ({ order, release }, promotesFrom, envName) {
  if (order === 'out-of-order') {
    return {
      tag: TAG_OUT_OF_ORDER,
      text: `${earlierName(promotesFrom)} has not run ${release}.`
    }
  }

  if (order === 'rollback') {
    return {
      tag: TAG_ROLLBACK,
      text:
        `Earlier than ${envName}’s release when this deployment was ` +
        'asked for.'
    }
  }

  return null
}

// The tag and the words for settings that were earlier than the pin's: a
// settings rollback. The backend says so (`settingsOrder`), told from the
// settings and the ones they replaced; settings are never out of order.
function settingsOrderOf ({ settingsOrder }, envName) {
  return settingsOrder === 'rollback'
    ? {
        tag: TAG_ROLLBACK,
        text:
          `Earlier than ${envName}’s settings when this deployment was ` +
          'asked for.'
      }
    : null
}

// "By Jo at 11:24": who asked and when, as the in progress line says it.
function askedByValue (name, createdAt) {
  const text = askedByText(name, createdAt)
    .replace(/^Asked for/, '')
    .trim()

  return text.charAt(0).toUpperCase() + text.slice(1)
}

// What the backend read at the commit the platform applied (`applied`) says of
// a deployed operation (Replaced before it is applied): the pin it asked for
// ("deployed"), a later pin ("replaced") or nothing it can claim
// ("unchecked": the pin could not be read, or `replaced` names no release). A
// backend that gives neither field (an operation from before the check) is
// taken at its word, as "deployed".
function resultOf ({ applied, replaced }) {
  if (applied === undefined && replaced === undefined) {
    return 'deployed'
  }

  if (!applied?.release) {
    return 'unchecked'
  }

  return replaced === true ? 'replaced' : 'deployed'
}

// What the run link says it is, in words only a screen reader hears after "View
// the run". The run of a deployed result deployed the release; the run of a
// replaced one applied a later pin; when which pin was applied could not be
// read, the page claims nothing of the run.
function runContext (result, what) {
  if (result === 'replaced') {
    return ` that applied a later pin instead of ${what}`
  }

  return result === 'unchecked' ? ' in GitHub' : ` that deployed ${what}`
}

// The rows for how the deployment related to what ran: the Order, the Settings
// order, and the Reason it was asked for when either was not in order.
function orderRows ({ order, settingsOrder }, reason) {
  return [
    ...(order ? [{ key: 'Order', ...order }] : []),
    ...(settingsOrder ? [{ key: 'Settings order', ...settingsOrder }] : []),
    ...((order || settingsOrder) && reason
      ? [{ key: 'Reason', value: reason }]
      : [])
  ]
}

function doneRows (operation, base, result, now) {
  const { platform } = operation
  const runUrl = httpsOnly(operation.runUrl)
  const settings = settingsName(platform.settings)
  const previousSettings = settingsName(platform.previousSettings)

  return [
    { key: 'Release', value: platform.release },
    ...(platform.previousRelease
      ? [{ key: 'Previous release', value: platform.previousRelease }]
      : []),
    // The settings of the pin this deployment replaced, as Previous release is
    // its release: the page gives no advice to deploy them (design F Words, 07
    // and 15; P7a decision 1a). Left out when that pin named none.
    ...(settings ? [{ key: 'Settings', value: settings }] : []),
    ...(previousSettings
      ? [{ key: 'Previous settings', value: previousSettings }]
      : []),
    ...orderRows(base, platform.reason),
    {
      key: 'Asked for',
      value: askedByValue(operation.requestedByName, operation.createdAt)
    },
    ...(operation.finishedAt
      ? [{ key: 'Finished', value: formatWhen(operation.finishedAt, now) }]
      : []),
    ...(runUrl
      ? [
          {
            key: 'Run report',
            runUrl,
            runContext: runContext(result, base.what)
          }
        ]
      : [])
  ]
}

function failureOf (operation, kind) {
  const { failure } = operation

  if (!failure) {
    return null
  }

  return {
    reason: failure.reason ?? (kind === 'timed-out' ? TIMED_OUT_REASON : null),
    runUrl: httpsOnly(failure.runUrl),
    reference: failure.reference ?? null
  }
}

function failedLead (kind, base, runsNow) {
  const env = base.env.name
  const what = base.what

  switch (kind) {
    case 'checks':
      return runsNow
        ? `Nothing changed in ${env}. It still runs ${runsNow}.`
        : `Nothing changed in ${env}.`
    case 'stale':
      return (
        `${env}’s ` +
        `${base.changesSettings ? 'release or settings' : 'release'} ` +
        `changed after you chose ${what}, so this deployment was not ` +
        `made. Nothing changed in ${env}.`
      )
    case 'apply':
      return (
        `${env} may now be partly on ${what}. The apply may have ` +
        'changed some resources before it stopped. View the run to see ' +
        'what changed.'
      )
    case 'timed-out':
      return (
        'We stopped waiting for this deployment to finish, so we ' +
        `cannot say whether ${env} is on ${what}. View the run to see ` +
        'what changed.'
      )
    default:
      return LEAD_OTHER
  }
}

// What to do next where the choice is more than Choose another release; the
// release the environment runs now is the one to put it back to. A deployment
// that changes settings chooses a release and settings (design F Words, 08).
function actionTextOf (kind, canRetry, runsNow, choose) {
  if (kind === 'apply') {
    const putBack = runsNow ? `, such as ${runsNow}, to put it back` : ''

    return (
      `${canRetry ? 'Try again, or choose' : 'Choose'} ` +
      `${choose}${putBack}.`
    )
  }

  if (kind === 'timed-out') {
    return canRetry
      ? `Try again to carry on from where it stopped, or choose ${choose}.`
      : `Choose ${choose}.`
  }

  return null
}

function titleOf (kind, base) {
  const start = startingSentence(base.what)
  let words = UNFINISHED_TITLE

  if (kind === 'apply' || kind === 'checks' || kind === 'stale') {
    words = base.plural ? FAILED_TITLE_PLURAL : FAILED_TITLE
  }

  return `${start} ${words} ${base.env.name}`
}

function failedPage (operation, base, runsNow) {
  const kind = kindOf(operation)
  const canRetry =
    operation.retryable && (kind === 'apply' || kind === 'timed-out')

  return {
    ...base,
    ...headingOf(titleOf(kind, base)),
    kind,
    lead: failedLead(kind, base, runsNow),
    failure: failureOf(operation, kind),
    actionText: actionTextOf(
      kind,
      canRetry,
      runsNow,
      base.changesSettings ? 'a release and settings' : 'another release'
    ),
    retry: canRetry
      ? { url: platformRetryUrl(operation.id), text: 'Try again' }
      : null
  }
}

// From P7b the pages name the release and the settings together (design F
// Words, "From P7b"); an operation recorded before settings were pinned names
// no settings and keeps P7a's words.
function replacedWords (base, applied) {
  const env = base.env.name

  if (!base.withSettings) {
    return {
      lead:
        `A later change to ${env}’s pin was applied instead, so ${env} ` +
        `runs ${applied.release} now. Choose a release to deploy ` +
        `${base.what} again.`,
      chooseText: 'Choose a release'
    }
  }

  const settings = settingsName(applied.settings)
  const runs = settings
    ? `${applied.release} with settings ${settings}`
    : applied.release

  return {
    lead:
      `A later change to ${env}’s pin was applied instead, so ${env} ` +
      `runs ${runs} now. Choose a release and settings to deploy ` +
      `${base.what} again.`,
    chooseText: 'Choose a release and settings'
  }
}

function uncheckedLead (base) {
  const words = base.withSettings ? 'release and settings' : 'release'

  return (
    `We could not check which ${words} ${base.env.name} applied. Its ` +
    `card on the Platform deployments tab shows the ${words} it runs.`
  )
}

function donePage (operation, base, now) {
  const { platform } = operation
  const result = resultOf(platform)
  const rows = doneRows(operation, base, result, now)
  const start = startingSentence(base.what)

  if (result === 'replaced') {
    return {
      ...base,
      ...headingOf(
        `${start} ${base.plural ? REPLACED_TITLE_PLURAL : REPLACED_TITLE}`
      ),
      result,
      ...replacedWords(base, platform.applied),
      rows
    }
  }

  if (result === 'unchecked') {
    return {
      ...base,
      ...headingOf(`Deployment of ${base.what} to ${base.env.name}`),
      result,
      lead: uncheckedLead(base),
      rows
    }
  }

  return {
    ...base,
    ...headingOf(`${start} deployed to ${base.env.name}`),
    result,
    panelTitle: `${start} deployed`,
    panelText: `to ${base.env.name}`,
    rows
  }
}

function progressPage (operation, base) {
  return {
    ...base,
    ...headingOf(`Deploying ${base.what} to ${base.env.name}`),
    lead: LEAD_IN_PROGRESS,
    inProgress: true,
    stepText: stepPosition(operation.steps)
  }
}

// The heading, and the page's title and last breadcrumb that follow it.
function headingOf (heading) {
  return {
    heading,
    pageTitle: `${heading} - Admin`,
    breadcrumbs: platformBreadcrumbs(heading)
  }
}

/**
 * The page that follows a platform deployment, in the state the backend says
 * it is in: in progress, deployed, or failed in one of the ways the backend
 * names (a refused check, a pin that moved, an apply that failed, a
 * deployment that timed out, or something else).
 * @param {object} operation - `operation` of `GET /v1/admin/operations/{id}`,
 *   one that holds a pin.
 * @param {object} [context]
 * @param {Date} [context.now]
 * @param {string | null} [context.promotesFrom] - The environment before this
 *   one, where known, to say which has not run an out of order release.
 * @param {string | null} [context.runsNow] - The release the environment runs
 *   now (`runs` of `GET /v1/admin/platform`), where known; never the pin's
 *   release, which differs after a failed apply.
 * @returns {object}
 */
function buildOperationPage (
  operation,
  { now = new Date(), promotesFrom = null, runsNow = null } = {}
) {
  const { platform } = operation
  const env = {
    code: operation.environment,
    name: environmentRegistryName(operation.environment)
  }
  const phase = phaseOf(operation)
  const changesSettings = settingsChanged(
    platform.settings,
    platform.previousSettings
  )
  const base = {
    phase,
    result: null,
    env,
    release: platform.release,
    // What the deployment changes: the release, the settings or both.
    what: whatChanged(platform),
    // Whether that names the release and the settings together, which take
    // "were" in the titles (design F Words, 08, 07 and 15).
    plural: changesSettings && !onlySettingsChanged(platform),
    // Whether the deployment changes the settings: page 08 then says a release
    // or settings moved and offers a release and settings (design F Words).
    changesSettings,
    chooseText: changesSettings
      ? 'Choose a release and settings'
      : 'Choose another release',
    // Whether the operation records the settings it pinned: from P7b it does.
    withSettings: settingsName(platform.settings) !== null,
    previousRelease: platform.previousRelease ?? null,
    steps: buildOperationSteps(operation.steps),
    stepText: null,
    askedBy: askedByText(operation.requestedByName, operation.createdAt),
    order: orderOf(platform, promotesFrom, env.name),
    settingsOrder: settingsOrderOf(platform, env.name),
    failure: null,
    runUrl: httpsOnly(operation.runUrl),
    inProgress: false,
    retry: null,
    actionText: null,
    chooseUrl: platformDeployUrl(env.code)
  }

  if (phase === 'failed') {
    return failedPage(operation, base, runsNow)
  }

  return phase === 'done'
    ? donePage(operation, base, now)
    : progressPage(operation, base)
}

export {
  needsEnvironment,
  buildOperationPage
}
