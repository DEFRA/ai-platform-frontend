import { steps } from './environments-helpers.js'

/**
 * Fixtures for the Admin Platform pages: what the backend's platform routes
 * return (`GET /v1/admin/platform`, `.../platform/releases`, the deployment
 * `POST` and `GET /v1/admin/operations/{id}`), as the plan's Contract gives
 * them, so a test builds one and changes what it is about.
 */

const PLATFORM_API = '/v1/admin/platform'
const RELEASES_API = `${PLATFORM_API}/releases?environment=infradev`
const QA_RELEASES_API = `${PLATFORM_API}/releases?environment=qa`
const DEPLOY_API = `${PLATFORM_API}/environments/infradev/deployments`
const QA_DEPLOY_API = `${PLATFORM_API}/environments/qa/deployments`
const SETTINGS_API = `${PLATFORM_API}/environments/infradev/settings`
const QA_SETTINGS_API = `${PLATFORM_API}/environments/qa/settings`
const OPERATIONS_API = '/v1/admin/operations'
const OPERATION_ID = 'op-platform-1'
const OPERATION_API = `${OPERATIONS_API}/${OPERATION_ID}`

const PLATFORM_URL = '/admin/platform'
const DEPLOY_URL = `${PLATFORM_URL}/infradev/deploy`
const CHECK_URL = `${DEPLOY_URL}/check`
const QA_DEPLOY_URL = `${PLATFORM_URL}/qa/deploy`
const QA_CHECK_URL = `${QA_DEPLOY_URL}/check`
const OPERATION_URL = `${PLATFORM_URL}/operations/${OPERATION_ID}`

const SHA = 'a'.repeat(40)

/** One environment of `GET /v1/admin/platform`: Infradev on v0.14.0. */
function platformEnvironment (overrides = {}) {
  return {
    name: 'infradev',
    runs: { release: 'v0.14.0', deployedAt: '2026-11-19T10:00:00.000Z' },
    pinned: { release: 'v0.14.0' },
    promotesFrom: null,
    openOperation: null,
    ...overrides
  }
}

/** One change, as the in-progress and recent lists give it. */
function platformChange (overrides = {}) {
  return {
    id: OPERATION_ID,
    environment: 'infradev',
    release: 'v0.15.0',
    previousRelease: 'v0.14.0',
    order: 'in-order',
    state: 'active',
    source: 'portal',
    requestedByName: 'Jo Bloggs',
    createdAt: '2026-11-19T10:00:00.000Z',
    finishedAt: '2026-11-19T10:20:00.000Z',
    ...overrides
  }
}

/** What `GET /v1/admin/platform` answers. */
function platformRead (overrides = {}) {
  return {
    environments: [platformEnvironment()],
    inProgress: [],
    recent: [],
    ...overrides
  }
}

/**
 * One release of the select's list (`current` is the one the pin names;
 * `outOfOrder` is true when the environment before it has not applied it, and
 * can be true with `order` `rollback`: design 12b).
 */
function platformRelease (tag, overrides = {}) {
  return {
    tag,
    sha: SHA,
    publishedAt: '2026-11-25T09:00:00.000Z',
    order: 'in-order',
    outOfOrder: false,
    current: false,
    ...overrides
  }
}

/**
 * A settings release's commit ID from a short one, as the placeholder commits
 * of the design mock-ups are named. The pages never show it; the backend
 * keeps it beside the tag.
 * @param {string} short - Seven or more lowercase hex characters.
 * @returns {string}
 */
function settingsSha (short) {
  return short.padEnd(40, '0')
}

/**
 * The settings releases of `ai-platform-environments` Infradev's pin names
 * (v0.3.0), and the ones before and after it, listed newest first by version.
 */
const CURRENT_SETTINGS = 'v0.3.0'
const NEWER_SETTINGS = 'v0.4.0'
const OLDEST_SETTINGS = 'v0.2.0'
const EARLIER_SETTINGS = 'v0.1.0'

const SETTINGS_RELEASES = {
  [NEWER_SETTINGS]: ['2026-12-02T09:00:00.000Z', '8b1e4d2'],
  [CURRENT_SETTINGS]: ['2026-11-26T09:00:00.000Z', '3f2a9c1'],
  [OLDEST_SETTINGS]: ['2026-11-24T09:00:00.000Z', '6d0b7a5'],
  [EARLIER_SETTINGS]: ['2026-11-20T09:00:00.000Z', 'a41c7e0']
}

/**
 * The commit a settings release's tag names.
 * @param {string} tag
 * @returns {string}
 */
function settingsReleaseSha (tag) {
  return settingsSha(SETTINGS_RELEASES[tag]?.[1] ?? 'f00ba12')
}

/**
 * One settings release of the select's list (`current` is the one the pin
 * names; `runs` the one the environment last applied; `order` is `rollback`
 * when it is earlier than the pin's settings, as the backend says).
 * @param {string} tag - A `vX.Y.Z` tag.
 * @param {object} [overrides]
 */
function platformSettings (tag, overrides = {}) {
  return {
    tag,
    sha: settingsReleaseSha(tag),
    publishedAt: SETTINGS_RELEASES[tag]?.[0] ?? '2026-11-01T09:00:00.000Z',
    current: false,
    runs: false,
    order: 'in-order',
    ...overrides
  }
}

/**
 * What `GET /v1/admin/platform/environments/{env}/settings` answers for
 * Infradev with the settings v0.3.0: a newer and two earlier ones; nothing
 * more to show (`hasMore` false).
 */
function settingsRead (overrides = {}) {
  return {
    environment: 'infradev',
    pinned: {
      settings: CURRENT_SETTINGS,
      settingsSha: settingsReleaseSha(CURRENT_SETTINGS)
    },
    runs: {
      settings: CURRENT_SETTINGS,
      settingsSha: settingsReleaseSha(CURRENT_SETTINGS)
    },
    settings: [
      platformSettings(NEWER_SETTINGS),
      platformSettings(CURRENT_SETTINGS, { current: true, runs: true }),
      platformSettings(OLDEST_SETTINGS, { order: 'rollback' }),
      platformSettings(EARLIER_SETTINGS, { order: 'rollback' })
    ],
    hasMore: false,
    ...overrides
  }
}

/** QA, whose pin names no settings yet (design 25b): none is current. */
function qaSettingsRead (overrides = {}) {
  return settingsRead({
    environment: 'qa',
    pinned: { settings: null, settingsSha: null },
    runs: null,
    settings: [
      platformSettings(NEWER_SETTINGS),
      platformSettings(CURRENT_SETTINGS)
    ],
    ...overrides
  })
}

/**
 * What `GET /v1/admin/platform/releases` answers for Infradev on v0.14.0 (the
 * current one): a newer release, and two earlier (rollbacks); nothing more to
 * show (`hasMore` false).
 */
function releasesRead (overrides = {}) {
  return {
    environment: 'infradev',
    runs: { release: 'v0.14.0', deployedAt: '2026-11-19T10:00:00.000Z' },
    pinned: { release: 'v0.14.0', schemaVersion: 1 },
    promotesFrom: null,
    releases: [
      platformRelease('v0.15.0'),
      platformRelease('v0.14.0', {
        publishedAt: '2026-11-19T09:00:00.000Z',
        current: true
      }),
      platformRelease('v0.13.2', {
        publishedAt: '2026-11-14T09:00:00.000Z',
        order: 'rollback'
      }),
      platformRelease('v0.13.1', {
        publishedAt: '2026-11-13T09:00:00.000Z',
        order: 'rollback'
      })
    ],
    hasMore: false,
    ...overrides
  }
}

/**
 * QA on v0.13.2 (the current one), after Infradev, which has run v0.14.0 but
 * not v0.15.0.
 */
function qaReleasesRead (overrides = {}) {
  return releasesRead({
    environment: 'qa',
    runs: { release: 'v0.13.2', deployedAt: '2026-11-14T09:00:00.000Z' },
    pinned: { release: 'v0.13.2', schemaVersion: 1 },
    promotesFrom: 'infradev',
    releases: [
      platformRelease('v0.15.0', { order: 'out-of-order', outOfOrder: true }),
      platformRelease('v0.14.0', {
        publishedAt: '2026-11-19T09:00:00.000Z'
      }),
      platformRelease('v0.13.2', {
        publishedAt: '2026-11-14T09:00:00.000Z',
        current: true
      }),
      platformRelease('v0.13.1', {
        publishedAt: '2026-11-13T09:00:00.000Z',
        order: 'rollback'
      })
    ],
    ...overrides
  })
}

/**
 * An operation as `GET /v1/admin/operations/{id}` answers: deploying v0.15.0.
 */
function platformOperation (overrides = {}) {
  return {
    operation: {
      id: OPERATION_ID,
      type: 'pin.write',
      environment: 'infradev',
      state: 'deploying',
      steps: steps(['done', 'done', 'current', 'todo', 'todo']),
      failure: null,
      runUrl: 'https://github.com/DEFRA/ai-platform-deployments/actions/runs/7',
      retryable: false,
      requestedByName: 'Jo Bloggs',
      createdAt: '2026-11-26T11:24:00.000Z',
      finishedAt: null,
      platform: {
        release: 'v0.15.0',
        previousRelease: 'v0.14.0',
        order: 'in-order',
        reason: null
      },
      ...overrides
    }
  }
}

/** A finished operation. */
function deployedOperation (overrides = {}) {
  return platformOperation({
    state: 'active',
    steps: steps(['done', 'done', 'done', 'done', 'done']),
    finishedAt: '2026-11-26T11:58:00.000Z',
    ...overrides
  })
}

/** A failed operation: its failed step, and the `failure` the backend gives. */
function failedPlatformOperation (code, overrides = {}) {
  const atChecks = code === 'checks-failed' || code === 'stale-revision'

  return platformOperation({
    state: code,
    steps: steps(
      atChecks
        ? ['done', 'failed', 'todo', 'todo', 'todo']
        : ['done', 'done', 'failed', 'todo', 'todo']
    ),
    failure: {
      step: atChecks ? 'checks' : 'deploying',
      code,
      reason: 'The plan would remove resources this release may not remove.',
      runUrl: 'https://github.com/DEFRA/ai-platform-deployments/actions/runs/8',
      reference: 'AIP-9C2D1'
    },
    retryable: code === 'deploy-failed' || code === 'timed-out',
    finishedAt: '2026-11-26T11:30:00.000Z',
    ...overrides
  })
}

export {
  PLATFORM_API,
  RELEASES_API,
  QA_RELEASES_API,
  DEPLOY_API,
  QA_DEPLOY_API,
  SETTINGS_API,
  QA_SETTINGS_API,
  OPERATIONS_API,
  OPERATION_ID,
  OPERATION_API,
  PLATFORM_URL,
  DEPLOY_URL,
  CHECK_URL,
  QA_DEPLOY_URL,
  QA_CHECK_URL,
  OPERATION_URL,
  CURRENT_SETTINGS,
  NEWER_SETTINGS,
  OLDEST_SETTINGS,
  EARLIER_SETTINGS,
  platformEnvironment,
  platformChange,
  platformRead,
  platformRelease,
  settingsSha,
  settingsReleaseSha,
  platformSettings,
  settingsRead,
  qaSettingsRead,
  releasesRead,
  qaReleasesRead,
  platformOperation,
  deployedOperation,
  failedPlatformOperation
}
