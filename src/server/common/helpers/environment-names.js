import { config } from '../../../config/config.js'

// Display names for the platform's environments (D12), keyed by the codes the
// registry and team files use. An unknown code is shown as it is.
const ENVIRONMENT_NAMES = {
  infradev: 'Development',
  sandbox: 'Sandbox',
  dev: 'Development',
  qa: 'Test',
  preprod: 'Pre-production',
  prod: 'Production'
}

// The environments in the order a team meets them. A slot is one name; the
// `dev` slot is filled by `infradev` on the CDP test instance.
const ENVIRONMENT_SLOTS = [['dev', 'infradev'], ['qa'], ['preprod'], ['prod']]

// A credential issued before environments were recorded on it was issued in
// the hand-built Sandbox (the backend's backfill gives it the same value).
const LEGACY_CREDENTIAL_ENVIRONMENT = 'sandbox'

/**
 * The display name of an environment code.
 * @param {string} value
 * @returns {string}
 */
function environmentName (value) {
  return ENVIRONMENT_NAMES[value] ?? value
}

/**
 * The environments a team meets, in order (`dev`, `qa`, `preprod`, `prod`),
 * each marked available when `teamEnvironments` lists it. An environment that
 * is not listed keeps its slot, so a page can say it is not available yet.
 * @returns {Array<{environment: string, name: string, available: boolean}>}
 */
function teamEnvironmentList () {
  const configured = config.get('teamEnvironments')

  return ENVIRONMENT_SLOTS.map((codes) => {
    const configuredCode = codes.find((code) => configured.includes(code))
    const environment = configuredCode ?? codes[0]

    return {
      environment,
      name: environmentName(environment),
      available: configuredCode !== undefined
    }
  })
}

/**
 * The places a release moves through, in order, each with every code that can
 * fill it (`dev` and `infradev` are one place) and the code the teams use for
 * it here. For a page that lists what the platform holds, whichever code that
 * names.
 * @returns {Array<{codes: string[], environment: string}>}
 */
function environmentPlaces () {
  const named = teamEnvironmentList()

  return ENVIRONMENT_SLOTS.map((codes, index) => ({
    codes,
    environment: named[index].environment
  }))
}

/**
 * The environment a new request goes to: the first available one.
 * @returns {string|undefined}
 */
function defaultTeamEnvironment () {
  return teamEnvironmentList().find((item) => item.available)?.environment
}

/**
 * The environment a person-facing address names by its registry code, when
 * this instance lets teams use it. Anything else (an unknown code, one that
 * is not available yet) is undefined.
 * @param {string} code
 * @returns {{environment: string, name: string, registryName: string,
 *   available: true} | undefined}
 */
function environmentFromAddress (code) {
  const item = teamEnvironmentList().find(
    (candidate) => candidate.available && candidate.environment === code
  )

  return item && { ...item, registryName: environmentRegistryName(code) }
}

/**
 * The environment an old address named by its lower-case display name
 * (`/teams/{slug}/test`), available or not.
 * @param {string} name
 * @returns {{environment: string, name: string, available: boolean} |
 *   undefined}
 */
function environmentFromName (name) {
  return teamEnvironmentList().find((item) => item.name.toLowerCase() === name)
}

/**
 * The environment as the registry names it: Infradev, then QA, PREPROD and
 * PROD in capitals. The portal's own name (`environmentName`) goes under it.
 * @param {string} code
 * @returns {string}
 */
function environmentRegistryName (code) {
  return code === 'infradev' ? 'Infradev' : code.toUpperCase()
}

/**
 * Where a team's environments are shown: the overview.
 * @param {string} teamSlug
 * @returns {string}
 */
function teamEnvironmentsUrl (teamSlug) {
  return `/environments/${encodeURIComponent(teamSlug)}`
}

/**
 * A team's page for one environment.
 * @param {string} teamSlug
 * @param {string} environment the environment code
 * @returns {string}
 */
function environmentPageUrl (teamSlug, environment) {
  return `${teamEnvironmentsUrl(teamSlug)}/${encodeURIComponent(environment)}`
}

/**
 * Where a team sets up an environment. The one place the address is built.
 * @param {string} teamSlug
 * @param {string} environment the environment code
 * @returns {string}
 */
function environmentSetUpUrl (teamSlug, environment) {
  return `${environmentPageUrl(teamSlug, environment)}/set-up`
}

/**
 * The environment code research keys are issued in from this instance.
 * @returns {string}
 */
function researchEnvironment () {
  return config.get('researchEnvironment')
}

/**
 * The environment code a credential was issued in.
 * @param {{environment?: string|null}} credential
 * @returns {string}
 */
function credentialEnvironment (credential) {
  return credential.environment ?? LEGACY_CREDENTIAL_ENVIRONMENT
}

/**
 * The environment a credential is for, by display name.
 * @param {{environment?: string|null}} credential
 * @returns {string}
 */
function credentialEnvironmentName (credential) {
  return environmentName(credentialEnvironment(credential))
}

export {
  environmentName,
  teamEnvironmentList,
  environmentPlaces,
  defaultTeamEnvironment,
  environmentFromAddress,
  environmentFromName,
  environmentRegistryName,
  teamEnvironmentsUrl,
  environmentPageUrl,
  environmentSetUpUrl,
  researchEnvironment,
  credentialEnvironment,
  credentialEnvironmentName
}
