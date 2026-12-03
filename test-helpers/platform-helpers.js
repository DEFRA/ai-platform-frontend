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
