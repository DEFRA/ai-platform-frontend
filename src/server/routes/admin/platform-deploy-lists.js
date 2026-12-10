import {
  getPendingPlatformDeploy,
  getSessionUser,
  setPendingPlatformDeploy
} from '../../common/helpers/session.js'
import { environmentOf, MAX_RELEASES } from './platform-deploy-view.js'
import { readPlatform, readReleases, readSettings } from './platform-page.js'
import { TAG_PATTERN } from './platform-settings-view.js'

// What a platform deploy page reads from the backend before it draws: the
// releases and the settings releases it offers, and the choice this person has
// held in the session. The pages are in platform-deploy.js.

// The settings release to have the backend list with the page: the one chosen,
// when it can be a release tag. Anything else would be refused by the backend
// as
// a malformed `include` (D15) and is not a tag, so it is not sent.
function includeOf (settings) {
  return TAG_PATTERN.test(settings ?? '') ? settings : undefined
}

function loadSettings (request, env, { limit, settings } = {}) {
  return readSettings(request, env.code, {
    limit,
    include: includeOf(settings)
  })
}

// Both lists as long as the answers posted say, with the settings chosen
// listed whatever its age (D14).
async function loadLists (request, { limit, settingsLimit, settings } = {}) {
  const env = environmentOf(request.params.environment)
  const [releases, settingsList] = await Promise.all([
    readReleases(request, env.code, limit),
    loadSettings(request, env, { limit: settingsLimit, settings })
  ])

  return { env, releases, settingsList }
}

async function promotedRelease (request, releases) {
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
function pendingFor (request, env) {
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
async function readReleasesHolding (request, env, pending) {
  const first = await readReleases(request, env.code, pending.limit)
  const listed = (list) =>
    list.releases.some(({ tag }) => tag === pending.release)
  let releases = first
  let limit = pending.limit

  while (!listed(releases) && releases.hasMore && limit < MAX_RELEASES) {
    limit = Math.min(limit * 2, MAX_RELEASES)
    // One read after another: whether to widen again depends on the last
    // answer.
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
async function loadPending (request) {
  const env = environmentOf(request.params.environment)
  const pending = pendingFor(request, env)

  if (!pending) {
    const [releases, firstSettings] = await Promise.all([
      readReleases(request, env.code),
      loadSettings(request, env)
    ])

    return { env, pending, releases, settingsList: firstSettings }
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

export {
  loadLists,
  promotedRelease,
  pendingFor,
  loadPending
}
