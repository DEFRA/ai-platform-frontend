import Joi from 'joi'
import { randomUUID } from 'node:crypto'

import { statusCodes } from '../../common/constants/status-codes.js'
import { ApiError } from '../../common/helpers/api-client.js'
import { getLimits } from '../../common/helpers/limits.js'
import {
  clearPendingPlatformDeploy,
  getSessionUser,
  setAccountNotification,
  setPendingPlatformDeploy
} from '../../common/helpers/session.js'
import { ADMIN_PLATFORM_URL } from './admin-page.js'
import {
  loadLists,
  loadPending,
  pendingFor,
  promotedRelease
} from './platform-deploy-lists.js'
import {
  checkContext,
  currentRelease,
  currentSettings,
  MAX_RELEASES,
  reasonNeeded,
  reasonProblem,
  reasonRequiredText,
  reasonTooLongText,
  releaseTooOldText,
  selectContext,
  settingsNotFoundText,
  WORDS
} from './platform-deploy-view.js'
import {
  ENVIRONMENT_PATTERN,
  isBackendFailure,
  isPlatformNotFound,
  platformCheckUrl,
  platformDeployUrl,
  platformNotFoundView,
  platformOperationUrl,
  platformRefusalView,
  postDeployment,
  RELEASES_STEP
} from './platform-page.js'

// The two pages of a platform deploy (designs 02 to 05b, 11 to 13b and, from
// P7b, 17 to 25b): which release and which settings, then a check of the
// choice, with a reason when the release is a rollback or out of order, or the
// settings are earlier than the pin's. The
// backend decides what each release and settings release is (its order, whether
// it is on `main`), who may deploy and whether it can be done; this checks the
// answers only to say in words what is wrong, and the backend checks them
// again. The choice and its idempotency key are kept in the session until the
// deployment is asked for.

// An address whose environment cannot be one (the backend would answer 400) is
// the Environment not found page, before anything is asked of the backend.
const environmentParams = Joi.object({
  environment: Joi.string().pattern(ENVIRONMENT_PATTERN).required()
})

function isEnvironmentFailure (error) {
  return error?.output?.payload?.validation?.source === 'params'
}

function unknownEnvironment (h) {
  return platformNotFoundView(h, 'environment-not-found').takeover()
}

// The route options of a page that takes no answers.
const getOptions = {
  validate: {
    params: environmentParams,
    failAction: (_request, h) => unknownEnvironment(h)
  }
}

// The route options of a page that takes answers: the environment is checked
// first, and answers that are not text are the page's own to answer.
function postOptions (payload, onPayloadFailure) {
  return {
    validate: {
      params: environmentParams,
      payload,
      failAction (request, h, error) {
        return isEnvironmentFailure(error)
          ? unknownEnvironment(h)
          : onPayloadFailure(request, h)
      }
    }
  }
}

// `limit` and `settingsLimit` are how many releases and settings the lists show
// (the newest, in steps of 6, with the current one always); Show more releases
// and Show more settings are the same form posted with `action` `more` or
// `more-settings`, which adds a step to that list and keeps both answers.
const listLimit = Joi.number()
  .integer()
  .min(RELEASES_STEP)
  .max(MAX_RELEASES)
  .multiple(RELEASES_STEP)
  .default(RELEASES_STEP)

const selectSchema = Joi.object({
  release: Joi.string().allow('').default(''),
  settings: Joi.string().allow('').default(''),
  action: Joi.string()
    .valid('continue', 'more', 'more-settings')
    .default('continue'),
  limit: listLimit,
  settingsLimit: listLimit
})

// Text, which may be empty or wrong (that is a changed or stale check, refused
// after the compare).
const checkSchema = Joi.object({
  key: Joi.string().allow('').default(''),
  shown: Joi.string().allow('').default(''),
  reason: Joi.string().allow('').default('')
})

// A page for what the backend refuses or cannot do that is not for the form to
// say: not a Platform Admin, no such environment, the backend down.
async function guarded (request, h, run) {
  try {
    return await run()
  } catch (error) {
    return platformRefusalView(request, h, error)
  }
}

async function selectView (request, h, { releases, ...rest }) {
  const promotesRunning = await promotedRelease(request, releases)

  return h.view(
    'admin/platform-deploy',
    selectContext({ releases, promotesRunning, ...rest })
  )
}

function checkView (h, { settingsList, ...context }) {
  return h.view(
    'admin/platform-deploy-check',
    checkContext({ ...context, settings: settingsList })
  )
}

// What the check page shows for this choice now, as the form posts it back.
function shownOf ({ settingsList, pending, ...context }) {
  return checkContext({
    ...context,
    settings: settingsList,
    key: pending.key
  }).shown
}

function redirect (h, url) {
  return h.redirect(url).code(statusCodes.seeOther)
}

// Nothing (or nothing offered now) to check: back to the question.
function backToSelect (request, h, env, pending) {
  if (pending) {
    clearPendingPlatformDeploy(request)
  }

  return redirect(h, platformDeployUrl(env.code))
}

// What is chosen and still offered: the release and the settings in the lists
// as they are now. Either missing (no longer published, or no longer listed
// for the settings) is nothing to check.
async function loadCheck (request) {
  const { env, pending, releases, settingsList } = await loadPending(request)
  const entry = releases.releases.find(({ tag }) => tag === pending?.release)
  const settingsEntry = settingsList.settings.find(
    ({ tag }) => tag === pending?.settings
  )

  return { env, releases, settingsList, pending, entry, settingsEntry }
}

// Show more releases or Show more settings: 6 more of that list, and both
// answers as they were; never more than the backend will list.
async function showMore (request, h, payload) {
  const { action, release, settings, limit, settingsLimit } = payload
  const more = (current) => Math.min(current + RELEASES_STEP, MAX_RELEASES)
  const limits = {
    releases: action === 'more' ? more(limit) : limit,
    settings: action === 'more-settings' ? more(settingsLimit) : settingsLimit
  }
  const { env, releases, settingsList } = await loadLists(request, {
    limit: limits.releases,
    settingsLimit: limits.settings,
    settings
  })

  return selectView(request, h, {
    env,
    releases,
    settings: settingsList,
    limits,
    selected: {
      release: release || undefined,
      settings: settings || undefined
    }
  })
}

const select = {
  get: {
    options: getOptions,
    handler (request, h) {
      return guarded(request, h, async () => {
        const { env, pending, releases, settingsList } =
          await loadPending(request)

        return selectView(request, h, {
          env,
          releases,
          settings: settingsList,
          limits: {
            releases: pending?.limit,
            settings: pending?.settingsLimit
          },
          selected: { release: pending?.release, settings: pending?.settings }
        })
      })
    }
  },
  post: {
    // Answers that are not one text field (a forged or repeated field) get the
    // question again, not a blank page.
    options: postOptions(selectSchema, async (request, h) => {
      const page = await guarded(request, h, async () => {
        const { env, releases, settingsList } = await loadLists(request)

        return (
          await selectView(request, h, {
            env,
            releases,
            settings: settingsList,
            problems: { release: WORDS.chooseRelease }
          })
        ).code(statusCodes.badRequest)
      })

      return page.takeover()
    }),
    handler (request, h) {
      return guarded(request, h, async () => {
        const { release, settings, action, limit, settingsLimit } =
          request.payload

        // Show more releases or Show more settings keeps both answers.
        if (action !== 'continue') {
          return showMore(request, h, request.payload)
        }

        const { env, releases, settingsList } = await loadLists(request, {
          limit,
          settingsLimit,
          settings
        })
        const problems = choiceProblems(releases, settingsList, {
          release,
          settings
        })

        if (problems) {
          const view = await selectView(request, h, {
            env,
            releases,
            settings: settingsList,
            limits: { releases: limit, settings: settingsLimit },
            selected: {
              release: release || undefined,
              settings: settings || undefined
            },
            problems
          })

          return view.code(statusCodes.badRequest)
        }

        // The same release and settings chosen again are the same request, so
        // they keep their key (a confirmation that timed out may already have
        // been made) and, with it, the body that was asked. Other settings
        // with the same release are another request, so a new key: the old
        // body is never sent under it (R1-4).
        const known = pendingFor(request, env)
        const same = known?.release === release && known?.settings === settings

        setPendingPlatformDeploy(request, {
          userId: getSessionUser(request).id,
          environment: env.code,
          release,
          settings,
          limit,
          settingsLimit,
          ...(same
            ? {
                key: known.key,
                ...(known.attempt && { attempt: known.attempt })
              }
            : { key: randomUUID() })
        })

        return redirect(h, platformCheckUrl(env.code))
      })
    }
  }
}

function releaseProblem (releases, release) {
  if (releases.releases.some(({ tag }) => tag === release)) {
    return null
  }

  return release === '' ? WORDS.chooseRelease : WORDS.releaseNotListed
}

function settingsProblem (settingsList, settings) {
  if (settingsList.settings.some(({ tag }) => tag === settings)) {
    return null
  }

  return settings === '' ? WORDS.chooseSettings : WORDS.settingsNotListed
}

// What is wrong with the choice, or null: a release or settings that is none
// or that the backend does not list (a release that is not published, or whose
// commit is not on `main`, is not listed), or
// both the release and the settings the environment is on already.
function choiceProblems (releases, settingsList, choice) {
  const release = releaseProblem(releases, choice.release)
  const settings = settingsProblem(settingsList, choice.settings)

  if (release || settings) {
    return { release, settings }
  }

  return choice.release === currentRelease(releases) &&
    choice.settings === currentSettings(settingsList)
    ? unchangedProblems()
    : null
}

// Nothing would change, so both answers are wrong together: both fields show
// it.
function unchangedProblems () {
  return { release: WORDS.chooseDifferent, settings: WORDS.chooseDifferent }
}

function withoutAttempt ({ attempt: _attempt, ...pending }) {
  return pending
}

function inProgressNotification (env) {
  return {
    type: 'info',
    message:
      `A deployment to ${env.name} is already in progress. You can ` +
      'deploy again when it finishes.'
  }
}

function releaseNotFoundText (release) {
  return (
    `${release} is not a published release. Choose a release ` +
    'from the list'
  )
}

// What the backend refused when asked for the deployment, as the page to show.
// A key it has refused as reused is spent, and so is a release or settings it
// will not take, so the choice goes with them.
function refusedPage (request, h, error, context) {
  const { env, releases, settingsList, pending } = context
  const release = pending.release
  const reselect = async (problems, status) => {
    clearPendingPlatformDeploy(request)

    const view = await selectView(request, h, {
      env,
      releases,
      settings: settingsList,
      limits: { releases: pending.limit, settings: pending.settingsLimit },
      problems
    })

    return view.code(status)
  }

  switch (error.code) {
    case 'platform-deploy-in-progress':
      clearPendingPlatformDeploy(request)
      setAccountNotification(request, inProgressNotification(env))

      return redirect(h, ADMIN_PLATFORM_URL)
    case 'pin-unchanged':
      return reselect(unchangedProblems(), statusCodes.conflict)
    case 'release-before-settings-pin':
      return reselect(
        { release: releaseTooOldText(env, release) },
        statusCodes.conflict
      )
    case 'release-not-found':
      return reselect(
        { release: releaseNotFoundText(release) },
        statusCodes.badRequest
      )
    case 'settings-not-found':
      return reselect(
        { settings: settingsNotFoundText(pending.settings) },
        statusCodes.badRequest
      )
    case 'idempotency-key-reused':
      clearPendingPlatformDeploy(request)

      return h
        .view('error/index', {
          pageTitle: WORDS.keyReusedHeading,
          heading: WORDS.keyReusedHeading,
          message: WORDS.keyReusedMessage,
          actionHref: platformDeployUrl(env.code),
          actionText: WORDS.keyReusedAction
        })
        .code(statusCodes.conflict)
    case 'reason-required':
    case 'reason-too-long':
      // The body asked was not taken, so there is nothing to ask again as it
      // was: what is confirmed next is built afresh.
      setPendingPlatformDeploy(request, withoutAttempt(pending))

      return checkView(h, {
        ...context,
        key: pending.key,
        reasonError:
          error.code === 'reason-required'
            ? reasonRequiredText(
              env,
              context.entry,
              releases,
              context.settingsEntry
            )
            : reasonTooLongText(context.reasonMax)
      }).code(statusCodes.badRequest)
    default:
      return null
  }
}

async function deploy (request, h, context) {
  const { env, entry, settingsEntry, pending } = context
  const reason = request.payload.reason.trim()
  const { reasonMax } = await getLimits(request)
  const needsReason = reasonNeeded(entry, context.releases, settingsEntry)
  // While the outcome of an earlier request is not known (its answer was
  // lost), the body is the one that was asked, whatever has been typed or
  // changed since: the backend takes the same key with another body as reused,
  // and it answers the same body with the operation it already made. If it
  // never had that request and now refuses it, the next one is built afresh.
  // The release and the settings of the pin are the ones that were asked
  // under this key: other settings, even with the same release, were given a
  // new key and no attempt when they were chosen (R1-4).
  const attempt = pending.attempt
  const problem =
    !attempt && needsReason
      ? reasonProblem(
        env,
        entry,
        context.releases,
        reason,
        reasonMax,
        settingsEntry
      )
      : null

  if (problem) {
    return checkView(h, {
      ...context,
      key: pending.key,
      reason,
      reasonError: problem
    }).code(statusCodes.badRequest)
  }

  const body = attempt ?? {
    release: pending.release,
    settings: pending.settings,
    ...(needsReason && { reason })
  }

  try {
    const { operation } = await postDeployment(
      request,
      env.code,
      body,
      pending.key
    )

    clearPendingPlatformDeploy(request)

    return redirect(h, platformOperationUrl(operation.id))
  } catch (error) {
    if (!(error instanceof ApiError)) {
      throw error
    }

    if (isPlatformNotFound(error)) {
      return platformNotFoundView(h, error.code)
    }

    if (isBackendFailure(error)) {
      request.logger.warn({ err: error }, 'Could not start a deployment')
      setPendingPlatformDeploy(request, { ...pending, attempt: body })
      return checkView(h, {
        ...context,
        key: pending.key,
        reason,
        errorMessage: WORDS.notStarted
      }).code(error.statusCode)
    }

    const page = await refusedPage(request, h, error, {
      ...context,
      key: pending.key,
      reason,
      reasonMax
    })

    return page ?? platformRefusalView(request, h, error)
  }
}

const check = {
  get: {
    options: getOptions,
    handler (request, h) {
      return guarded(request, h, async () => {
        const context = await loadCheck(request)
        const { env, pending, entry, settingsEntry } = context

        return entry && settingsEntry
          ? checkView(h, { ...context, key: pending.key })
          : backToSelect(request, h, env, pending)
      })
    }
  },
  post: {
    // A key or reason that is not text (a forged or repeated field) gets the
    // check page again, with the choice held and its key, and nothing
    // deployed.
    options: postOptions(checkSchema, async (request, h) => {
      const page = await guarded(request, h, async () => {
        const context = await loadCheck(request)

        return context.entry && context.settingsEntry
          ? checkView(h, {
            ...context,
            key: context.pending.key,
            errorMessage: WORDS.answersUnreadable
          }).code(statusCodes.badRequest)
          : backToSelect(request, h, context.env, context.pending)
      })

      return page.takeover()
    }),
    handler (request, h) {
      return guarded(request, h, async () => {
        const context = await loadCheck(request)
        const { env, pending, entry, settingsEntry } = context

        if (!entry || !settingsEntry) {
          return backToSelect(request, h, env, pending)
        }

        // The key is shared by every window of the session, so what is
        // confirmed is what this page showed, not whatever was chosen last.
        if (request.payload.key !== pending.key) {
          return checkView(h, {
            ...context,
            key: pending.key,
            errorMessage: WORDS.answersChanged
          }).code(statusCodes.conflict)
        }

        // The pin, its settings, the words saying whether the settings apply
        // or undo changes, the warnings and the reason asked for are read again
        // now, so what was shown is what is confirmed: if another deployment or
        // a settings merge moved the pin, or the release's order changed, the
        // page is shown again, whatever moved (Q6).
        if (request.payload.shown !== shownOf(context)) {
          return checkView(h, {
            ...context,
            key: pending.key,
            reason: request.payload.reason.trim(),
            errorMessage: WORDS.checkChanged
          }).code(statusCodes.conflict)
        }

        return deploy(request, h, context)
      })
    }
  }
}

/**
 * The pages of a platform deploy: choosing the release and settings, and the
 * check before they are deployed.
 */
const adminPlatformDeployController = { select, check }

export {
  adminPlatformDeployController
}
