import { steps } from '#/test-helpers/environments-helpers.js'

/**
 * Fixtures for the Admin Platform pages: what the backend's platform routes
 * return (`GET /v1/admin/platform`, `.../platform/releases`, the deployment
 * `POST` and `GET /v1/admin/operations/{id}`), as the plan's Contract gives
 * them, so a test builds one and changes what it is about.
 */

export const PLATFORM_API = '/v1/admin/platform'
export const RELEASES_API = `${PLATFORM_API}/releases?environment=infradev`
export const QA_RELEASES_API = `${PLATFORM_API}/releases?environment=qa`
export const DEPLOY_API = `${PLATFORM_API}/environments/infradev/deployments`
export const QA_DEPLOY_API = `${PLATFORM_API}/environments/qa/deployments`
export const SETTINGS_API = `${PLATFORM_API}/environments/infradev/settings`
export const QA_SETTINGS_API = `${PLATFORM_API}/environments/qa/settings`
export const OPERATIONS_API = '/v1/admin/operations'
export const OPERATION_ID = 'op-platform-1'
export const OPERATION_API = `${OPERATIONS_API}/${OPERATION_ID}`

export const PLATFORM_URL = '/admin/platform'
export const DEPLOY_URL = `${PLATFORM_URL}/infradev/deploy`
export const CHECK_URL = `${DEPLOY_URL}/check`
export const QA_DEPLOY_URL = `${PLATFORM_URL}/qa/deploy`
export const QA_CHECK_URL = `${QA_DEPLOY_URL}/check`
export const OPERATION_URL = `${PLATFORM_URL}/operations/${OPERATION_ID}`

const SHA = 'a'.repeat(40)

/** One environment of `GET /v1/admin/platform`: Infradev on v0.14.0. */
export function platformEnvironment(overrides = {}) {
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
export function platformChange(overrides = {}) {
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
export function platformRead(overrides = {}) {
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
export function platformRelease(tag, overrides = {}) {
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
 * A settings commit's 40-character ID from its short one, as the placeholder
 * commits of the design mock-ups (`3f2a9c1`, `8b1e4d2`) are named.
 * @param {string} short - Seven or more lowercase hex characters.
 * @returns {string}
 */
export function settingsSha(short) {
  return short.padEnd(40, '0')
}

/** The settings Infradev's pin names, and the ones before and after them. */
export const CURRENT_SETTINGS = settingsSha('3f2a9c1')
export const NEWER_SETTINGS = settingsSha('8b1e4d2')
export const EARLIER_SETTINGS = settingsSha('a41c7e0')
export const OLDEST_SETTINGS = settingsSha('6d0b7a5')

const SETTINGS_COMMITS = {
  [NEWER_SETTINGS]: [
    '2026-12-02T09:00:00.000Z',
    'Raise Infradev’s token quota for the gateway'
  ],
  [CURRENT_SETTINGS]: [
    '2026-11-26T09:00:00.000Z',
    'Add a model deployment to Infradev'
  ],
  [OLDEST_SETTINGS]: [
    '2026-11-24T09:00:00.000Z',
    'Rename the shared log workspace'
  ],
  [EARLIER_SETTINGS]: [
    '2026-11-20T09:00:00.000Z',
    'Set Infradev’s log retention to 30 days'
  ]
}

/**
 * One settings commit of the select's list (`current` is the one the pin
 * names; `runs` the one the environment last applied).
 * @param {string} sha - A key of the commits above, or any 40-character ID.
 * @param {object} [overrides]
 */
export function platformSettings(sha, overrides = {}) {
  const [committedAt, title] = SETTINGS_COMMITS[sha] ?? [
    '2026-11-01T09:00:00.000Z',
    'Another change to Infradev’s settings'
  ]

  return { sha, committedAt, title, current: false, runs: false, ...overrides }
}

/**
 * What `GET /v1/admin/platform/environments/{env}/settings` answers for
 * Infradev with the settings 3f2a9c1: a newer and two earlier ones; nothing
 * more to show (`hasMore` false).
 */
export function settingsRead(overrides = {}) {
  return {
    environment: 'infradev',
    pinned: { settings: CURRENT_SETTINGS },
    runs: { settings: CURRENT_SETTINGS },
    settings: [
      platformSettings(NEWER_SETTINGS),
      platformSettings(CURRENT_SETTINGS, { current: true, runs: true }),
      platformSettings(OLDEST_SETTINGS),
      platformSettings(EARLIER_SETTINGS)
    ],
    hasMore: false,
    ...overrides
  }
}

/** QA, whose pin names no settings yet (design 25b): none is current. */
export function qaSettingsRead(overrides = {}) {
  return settingsRead({
    environment: 'qa',
    pinned: { settings: null },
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
export function releasesRead(overrides = {}) {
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
export function qaReleasesRead(overrides = {}) {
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

/** An operation as `GET /v1/admin/operations/{id}` answers: deploying v0.15.0. */
export function platformOperation(overrides = {}) {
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
export function deployedOperation(overrides = {}) {
  return platformOperation({
    state: 'active',
    steps: steps(['done', 'done', 'done', 'done', 'done']),
    finishedAt: '2026-11-26T11:58:00.000Z',
    ...overrides
  })
}

/** A failed operation: its failed step, and the `failure` the backend gives. */
export function failedPlatformOperation(code, overrides = {}) {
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
