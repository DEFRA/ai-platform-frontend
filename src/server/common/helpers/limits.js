import { config } from '#/config/config.js'
import { apiClient } from './api-client.js'

let cached

/**
 * The business limits the backend enforces (GET /v1/limits), read so the
 * client-side checks and wording follow them. Kept briefly in memory; a failed
 * read is never papered over with defaults, it is the usual ApiError.
 * @param {import('@hapi/hapi').Request} request
 * @returns {Promise<object>}
 */
export async function getLimits(request) {
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value
  }

  const value = await apiClient(request).get('/v1/limits')
  cached = { value, expiresAt: Date.now() + config.get('limits.cacheMs') }

  return value
}

/** Forgets the limits read so far, so the next call reads them again. */
export function resetLimitsCache() {
  cached = undefined
}
