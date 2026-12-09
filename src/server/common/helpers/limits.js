import { config } from '../../../config/config.js'
import { apiClient } from './api-client.js'

const cached = new Map()

// Kept briefly in memory; a failed read is never papered over with defaults,
// it is the usual ApiError.
async function readCached (request, path) {
  const hit = cached.get(path)

  if (hit && Date.now() < hit.expiresAt) {
    return hit.value
  }

  const value = await apiClient(request).get(path)
  cached.set(path, {
    value,
    expiresAt: Date.now() + config.get('limits.cacheMs')
  })

  return value
}

/**
 * The business limits the backend enforces (GET /v1/limits), read so the
 * client-side checks and wording follow them. For signed-in people only.
 * @param {import('@hapi/hapi').Request} request
 * @returns {Promise<object>}
 */
function getLimits (request) {
  return readCached(request, '/v1/limits')
}

/**
 * How many days a personal key lasts (GET /v1/limits/research), for wording on
 * pages shown before sign-in too: the backend answers it to the frontend's
 * own app-only token, and offers nothing else of the limits that way.
 * @param {import('@hapi/hapi').Request} request
 * @returns {Promise<number>}
 */
async function getResearchDays (request) {
  return (await readCached(request, '/v1/limits/research')).credentialDays
}

/** Forgets the limits read so far, so the next call reads them again. */
function resetLimitsCache () {
  cached.clear()
}

export {
  getLimits,
  getResearchDays,
  resetLimitsCache
}
