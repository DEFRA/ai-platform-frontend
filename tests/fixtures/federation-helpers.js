import { reply } from './api-mock.js'
import { TEAM_PATH, INFRADEV_URL } from './environments-helpers.js'

/**
 * Fixtures for the journey that connects an application: the backend's
 * federation routes (`POST .../federations/check`, `POST .../federations`)
 * answering from what the page sent.
 */

// The first question, in Development (the one environment the tests offer).
const CONNECT_URL = `${INFRADEV_URL}/connect`
// The same address, under the name the tests that began with it still use.
const FEDERATE_URL = CONNECT_URL
const FEDERATIONS_PATH = `${TEAM_PATH}/federations`
const PRINCIPAL_ID = '11111111-1111-4111-8111-111111111111'

/**
 * The dry run: for each environment asked for, the code it is refused with
 * (`codes[environment]`), or null.
 * @param {Record<string, string>} codes
 */
function dryRun (codes = {}) {
  return async (request) => {
    const body = await request.json()

    return {
      environments: body.environments.map((environment) => ({
        environment,
        code: codes[environment] ?? null
      }))
    }
  }
}

/**
 * The backend queuing one operation for each environment asked for.
 * @param {Record<string, string>} [operationIds] - By environment.
 */
function queued (operationIds = {}) {
  return async (request) => {
    const body = await request.json()

    return reply(202, {
      federations: body.environments.map((environment) => ({
        environment,
        id: `entry-${environment}`,
        status: 'setting-up',
        operationId: operationIds[environment] ?? `op-${environment}`
      }))
    })
  }
}

export {
  CONNECT_URL,
  FEDERATE_URL,
  FEDERATIONS_PATH,
  PRINCIPAL_ID,
  dryRun,
  queued
}
