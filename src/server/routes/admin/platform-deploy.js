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
  environmentOf,
  MAX_RELEASES,
  reasonNeeded,
  reasonProblem,
  reasonRequiredText,
  releaseTooOldText,
  selectContext,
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
  RELEASES_STEP
} from './platform-page.js'

// The two pages of a platform deploy (designs 02 to 05b and 11 to 13b): which
// release, then a check of the choice, with a reason when it is a rollback or
// out of order. The backend decides what each release is (its order), who may
// deploy and whether it can be done; this checks the answers only to say in
// words what is wrong, and the backend checks them again. The choice and its
// idempotency key are kept in the session until the deployment is asked for.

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

// `limit` is how many releases the list shows (the newest, in steps of 6, with
// the current one always); Show more releases is the same form posted with
// `action` `more`, which adds a step and keeps the answer.
const selectSchema = Joi.object({
  release: Joi.string().allow('').default(''),
  action: Joi.string().valid('continue', 'more').default('continue'),
  limit: Joi.number()
    .integer()
    .min(RELEASES_STEP)
    .max(MAX_RELEASES)
    .multiple(RELEASES_STEP)
    .default(RELEASES_STEP)
})

// Text, which may be empty or wrong (that is a changed or stale check, refused
// after the compare).
const checkSchema = Joi.object({
  key: Joi.string().allow('').default(''),
  shown: Joi.string().allow('').default(''),
  reason: Joi.string().allow('').default('')
})

async function loadReleases(request, limit) {
  const env = environmentOf(request.params.environment)

  return { env, releases: await readReleases(request, env.code, limit) }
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

async function loadPending(request) {
  const env = environmentOf(request.params.environment)
  const pending = pendingFor(request, env)

  return {
    env,
    ...(pending
      ? await readReleasesHolding(request, env, pending)
      : { pending, releases: await readReleases(request, env.code) })
  }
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

async function selectView(request, h, { env, releases, ...rest }) {
  const promotesRunning = await promotedRelease(request, releases)

  return h.view(
    'admin/platform-deploy',
    selectContext({ env, releases, promotesRunning, ...rest })
  )
}

function checkView(h, context) {
  return h.view('admin/platform-deploy-check', checkContext(context))
}

// What the check page shows for this choice now, as the form posts it back.
function shownOf({ env, releases, entry, pending }) {
  return checkContext({ env, releases, entry, key: pending.key }).shown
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

async function loadCheck(request) {
  const { env, pending, releases } = await loadPending(request)
  const entry = releases.releases.find(({ tag }) => tag === pending?.release)

  return { env, releases, pending, entry }
}

// Show more releases: 6 more, and the answer as it was; never more than the
// backend will list.
async function showMore(request, h, { release, limit }) {
  const more = Math.min(limit + RELEASES_STEP, MAX_RELEASES)
  const { env, releases } = await loadReleases(request, more)

  return selectView(request, h, {
    env,
    releases,
    limit: more,
    selected: release || undefined
  })
}

const select = {
  get: {
    options: getOptions,
    handler(request, h) {
      return guarded(request, h, async () => {
        const { env, pending, releases } = await loadPending(request)

        return selectView(request, h, {
          env,
          releases,
          limit: pending?.limit,
          selected: pending?.release
        })
      })
    }
  },
  post: {
    // Answers that are not one text field (a forged or repeated field) get the
    // question again, not a blank page.
    options: postOptions(selectSchema, async (request, h) => {
      const page = await guarded(request, h, async () => {
        const { env, releases } = await loadReleases(request)

        return (
          await selectView(request, h, {
            env,
            releases,
            problem: WORDS.chooseRelease
          })
        ).code(statusCodes.badRequest)
      })

      return page.takeover()
    }),
    handler(request, h) {
      return guarded(request, h, async () => {
        const { release, action, limit } = request.payload

        // Show more releases keeps the answer.
        if (action === 'more') {
          return showMore(request, h, { release, limit })
        }

        const { env, releases } = await loadReleases(request, limit)
        const problem = releaseProblem(releases, release)

        if (problem) {
          const view = await selectView(request, h, {
            env,
            releases,
            limit,
            selected: release === '' ? undefined : release,
            problem
          })

          return view.code(statusCodes.badRequest)
        }

        // The same release chosen again is the same request, so it keeps its
        // key (a confirmation that timed out may already have been made) and,
        // with it, the body that was asked.
        const known = pendingFor(request, env)

        setPendingPlatformDeploy(request, {
          userId: getSessionUser(request).id,
          environment: env.code,
          release,
          limit,
          ...(known?.release === release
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

// What is wrong with the choice, or null: none, one the backend does not list,
// or the release the environment is on already.
function releaseProblem(releases, release) {
  if (!releases.releases.some(({ tag }) => tag === release)) {
    return release === '' ? WORDS.chooseRelease : WORDS.releaseNotListed
  }

  return release === currentRelease(releases) ? WORDS.chooseDifferent : null
}

function withoutAttempt({ attempt: _attempt, ...pending }) {
  return pending
}

// What the backend refused when asked for the deployment, as the page to show.
// A key it has refused as reused is spent, and so is a release it will not
// take, so the choice goes with them.
function refusedPage(request, h, error, context) {
  const { env, releases, pending } = context
  const release = pending.release
  const reselect = async (problem, status) => {
    clearPendingPlatformDeploy(request)

    const view = await selectView(request, h, {
      env,
      releases,
      limit: pending.limit,
      problem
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
    case 'release-already-pinned':
      return reselect(WORDS.chooseDifferent, statusCodes.conflict)
    case 'release-before-settings-pin':
      return reselect(releaseTooOldText(env, release), statusCodes.conflict)
    case 'release-not-found':
      return reselect(
        `${release} is not a published release. Choose a release from the list`,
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
  const needsReason = reasonNeeded(entry)
  // While the outcome of an earlier request is not known (its answer was
  // lost), the body is the one that was asked, whatever has been typed or
  // changed since: the backend takes the same key with another body as reused,
  // and it answers the same body with the operation it already made. If it
  // never had that request and now refuses it, the next one is built afresh.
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
        const { env, releases, pending, entry } = await loadCheck(request)

        return entry
          ? checkView(h, { env, releases, entry, key: pending.key })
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

        return context.entry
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
        const { env, releases, pending, entry } = context

        if (!entry) {
          return backToSelect(request, h, env, pending)
        }

        // The key is shared by every window of the session, so what is
        // confirmed is what this page showed, not whatever was chosen last.
        if (request.payload.key !== pending.key) {
          return checkView(h, {
            env,
            releases,
            entry,
            key: pending.key,
            errorMessage: WORDS.answersChanged
          }).code(statusCodes.conflict)
        }

        // The pin, the warnings and the reason asked for are read again now,
        // so what was shown is what is confirmed: if another deployment moved
        // the pin, or the release's order changed, the page is shown again.
        if (request.payload.shown !== shownOf(context)) {
          return checkView(h, {
            env,
            releases,
            entry,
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
 * The pages of a platform deploy: choosing the release, and the check before
 * it is deployed.
 */
export const adminPlatformDeployController = { select, check }
