import { randomUUID } from 'node:crypto'
import Joi from 'joi'

import { statusCodes } from '#/server/common/constants/status-codes.js'
import { ApiError } from '#/server/common/helpers/api-client.js'
import {
  clearPendingPlatformDeploy,
  getPendingPlatformDeploy,
  getSessionUser,
  setAccountNotification,
  setPendingPlatformDeploy
} from '#/server/common/helpers/session.js'
import { ADMIN_PLATFORM_URL } from './admin-page.js'
import {
  checkContext,
  currentRelease,
  currentSettings,
  environmentOf,
  MAX_RELEASES,
  reasonNeeded,
  reasonProblem,
  reasonRequiredText,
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
  readPlatform,
  readReleases,
  readSettings,
  RELEASES_STEP
} from './platform-page.js'
import { TAG_PATTERN } from './platform-settings-view.js'

// The two pages of a platform deploy (designs 02 to 05b, 11 to 13b and, from
// P7b, 17 to 25b): which release and which settings, then a check of the
// choice, with a reason when the release is a rollback or out of order. The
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

function isEnvironmentFailure(error) {
  return error?.output?.payload?.validation?.source === 'params'
}

function unknownEnvironment(h) {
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
function postOptions(payload, onPayloadFailure) {
  return {
    validate: {
      params: environmentParams,
      payload,
      failAction(request, h, error) {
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

// The settings release to have the backend list with the page: the one chosen,
// when it can be a release tag. Anything else would be refused by the backend as
// a malformed `include` (D15) and is not a tag, so it is not sent.
function includeOf(settings) {
  return TAG_PATTERN.test(settings ?? '') ? settings : undefined
}

function loadSettings(request, env, { limit, settings } = {}) {
  return readSettings(request, env.code, {
    limit,
    include: includeOf(settings)
  })
}

// Both lists as long as the answers posted say, with the settings chosen
// listed whatever its age (D14).
async function loadLists(request, { limit, settingsLimit, settings } = {}) {
  const env = environmentOf(request.params.environment)
  const [releases, settingsList] = await Promise.all([
    readReleases(request, env.code, limit),
    loadSettings(request, env, { limit: settingsLimit, settings })
  ])

  return { env, releases, settingsList }
}

async function promotedRelease(request, releases) {
  if (!releases.promotesFrom) {
    return null
  }

  const { environments } = await readPlatform(request)

  return (
    environments.find(({ name }) => name === releases.promotesFrom)?.runs
      ?.release ?? null
  )
}

// The choice this person has made for this environment and not yet confirmed;
// one left by anyone else, or for another environment, is not theirs.
function pendingFor(request, env) {
  const pending = getPendingPlatformDeploy(request)

  return pending &&
    pending.userId === getSessionUser(request)?.id &&
    pending.environment === env.code
    ? pending
    : undefined
}

// The releases as long as the list was when the choice was made, so the choice
// is in them. A release published since can push the choice past that length
// though it is still published: the list is then asked for again, twice as long
// each time (a multiple of 6, never more than the backend lists), until the
// choice is in it, and the choice keeps its key and takes the new length. A
// choice the backend lists nowhere is left as it was for the caller to drop.
async function readReleasesHolding(request, env, pending) {
  const first = await readReleases(request, env.code, pending.limit)
  const listed = (list) =>
    list.releases.some(({ tag }) => tag === pending.release)
  let releases = first
  let limit = pending.limit

  while (!listed(releases) && releases.hasMore && limit < MAX_RELEASES) {
    limit = Math.min(limit * 2, MAX_RELEASES)
    // One read after another: whether to widen again depends on the last answer.
    releases = await readReleases(request, env.code, limit) // NOSONAR
  }

  if (!listed(releases)) {
    return { pending, releases: first }
  }

  const held = { ...pending, limit }

  if (limit !== pending.limit) {
    setPendingPlatformDeploy(request, held)
  }

  return { pending: held, releases }
}

// The lists for the choice held in the session, if any. The settings are held
// the other way: the choice is sent as `include`, so the backend lists it
// whatever its age, and it is dropped only when the list leaves it out (D14).
async function loadPending(request) {
  const env = environmentOf(request.params.environment)
  const pending = pendingFor(request, env)

  if (!pending) {
    const [releases, settingsList] = await Promise.all([
      readReleases(request, env.code),
      loadSettings(request, env)
    ])

    return { env, pending, releases, settingsList }
  }

  const [held, settingsList] = await Promise.all([
    readReleasesHolding(request, env, pending),
    loadSettings(request, env, {
      limit: pending.settingsLimit,
      settings: pending.settings
    })
  ])

  return { env, settingsList, ...held }
}

// A page for what the backend refuses or cannot do that is not for the form to
// say: not a Platform Admin, no such environment, the backend down.
async function guarded(request, h, run) {
  try {
    return await run()
  } catch (error) {
    return platformRefusalView(request, h, error)
  }
}

async function selectView(request, h, { releases, ...rest }) {
  const promotesRunning = await promotedRelease(request, releases)

  return h.view(
    'admin/platform-deploy',
    selectContext({ releases, promotesRunning, ...rest })
  )
}

function checkView(h, { settingsList, ...context }) {
  return h.view(
    'admin/platform-deploy-check',
    checkContext({ ...context, settings: settingsList })
  )
}

// What the check page shows for this choice now, as the form posts it back.
function shownOf({ settingsList, pending, ...context }) {
  return checkContext({
    ...context,
    settings: settingsList,
    key: pending.key
  }).shown
}

function redirect(h, url) {
  return h.redirect(url).code(statusCodes.seeOther)
}

// Nothing (or nothing offered now) to check: back to the question.
function backToSelect(request, h, env, pending) {
  if (pending) {
    clearPendingPlatformDeploy(request)
  }

  return redirect(h, platformDeployUrl(env.code))
}

// What is chosen and still offered: the release and the settings in the lists
// as they are now. Either missing (no longer published, or no longer listed
// for the settings) is nothing to check.
async function loadCheck(request) {
  const { env, pending, releases, settingsList } = await loadPending(request)
  const entry = releases.releases.find(({ tag }) => tag === pending?.release)
  const settingsEntry = settingsList.settings.find(
    ({ tag }) => tag === pending?.settings
  )

  return { env, releases, settingsList, pending, entry, settingsEntry }
}

// Show more releases or Show more settings: 6 more of that list, and both
// answers as they were; never more than the backend will list.
async function showMore(request, h, payload) {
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
    handler(request, h) {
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
    handler(request, h) {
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

function releaseProblem(releases, release) {
  if (releases.releases.some(({ tag }) => tag === release)) {
    return null
  }

  return release === '' ? WORDS.chooseRelease : WORDS.releaseNotListed
}

function settingsProblem(settingsList, settings) {
  if (settingsList.settings.some(({ tag }) => tag === settings)) {
    return null
  }

  return settings === '' ? WORDS.chooseSettings : WORDS.settingsNotListed
}

// What is wrong with the choice, or null: a release or settings that is none
// or that the backend does not list (a release that is not published, or whose
// commit is not on `main`, is not listed), or
// both the release and the settings the environment is on already.
function choiceProblems(releases, settingsList, choice) {
  const release = releaseProblem(releases, choice.release)
  const settings = settingsProblem(settingsList, choice.settings)

  if (release || settings) {
    return { release, settings }
  }

  return choice.release === currentRelease(releases) &&
    choice.settings === currentSettings(settingsList)
    ? { release: WORDS.chooseDifferent }
    : null
}

function withoutAttempt({ attempt: _attempt, ...pending }) {
  return pending
}

// What the backend refused when asked for the deployment, as the page to show.
// A key it has refused as reused is spent, and so is a release or settings it
// will not take, so the choice goes with them.
function refusedPage(request, h, error, context) {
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
      setAccountNotification(request, {
        type: 'info',
        message: `A deployment to ${env.name} is already in progress. You can deploy again when it finishes.`
      })

      return redirect(h, ADMIN_PLATFORM_URL)
    case 'pin-unchanged':
      return reselect({ release: WORDS.chooseDifferent }, statusCodes.conflict)
    case 'release-before-settings-pin':
      return reselect(
        { release: releaseTooOldText(env, release) },
        statusCodes.conflict
      )
    case 'release-not-found':
      return reselect(
        {
          release: `${release} is not a published release. Choose a release from the list`
        },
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
            ? reasonRequiredText(env, context.entry, releases)
            : WORDS.reasonTooLong
      }).code(statusCodes.badRequest)
    default:
      return null
  }
}

async function deploy(request, h, context) {
  const { env, entry, pending } = context
  const reason = request.payload.reason.trim()
  const needsReason = reasonNeeded(entry, context.releases)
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
      ? reasonProblem(env, entry, context.releases, reason)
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
      reason
    })

    return page ?? platformRefusalView(request, h, error)
  }
}

const check = {
  get: {
    options: getOptions,
    handler(request, h) {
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
    handler(request, h) {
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
export const adminPlatformDeployController = { select, check }
