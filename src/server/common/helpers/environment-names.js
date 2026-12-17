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

// What a team's address calls each slot (build spec 7.1), in the order of
// ENVIRONMENT_SLOTS. The backend is still called with the registry code.
const ENVIRONMENT_SLUGS = [
  'development',
  'test',
  'pre-production',
  'production'
]

// A team's environments, in the address of the section or of a team's own.
const ENVIRONMENTS_PATH =
  /^\/(?:environments|teams\/[^/]+\/environments)(?:\/|$)/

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
 * @returns {{environment: string, name: string, available: true} |
 *   undefined}
 */
function environmentFromAddress (code) {
  return teamEnvironmentList().find(
    (candidate) => candidate.available && candidate.environment === code
  )
}

/**
 * The slug a team's address uses for an environment code: `development` for
 * `dev` and `infradev`, then `test`, `pre-production` and `production`.
 * @param {string} code
 * @returns {string|undefined} undefined for a code outside the four slots
 */
function environmentSlug (code) {
  const index = ENVIRONMENT_SLOTS.findIndex((codes) => codes.includes(code))

  return index === -1 ? undefined : ENVIRONMENT_SLUGS[index]
}

/**
 * The code this instance uses for the slot a slug names, whether or not the
 * slot is available (`environmentFromSlug` says that).
 * @param {string} slug
 * @returns {string|undefined} undefined for a slug that names no slot
 */
function environmentCodeFromSlug (slug) {
  const index = ENVIRONMENT_SLUGS.indexOf(slug)

  return index === -1 ? undefined : teamEnvironmentList()[index].environment
}

/**
 * The environment a team's address names by its slug, when this instance lets
 * teams use it. Anything else (an unknown slug, one that is not available
 * yet) is undefined: the page is not found.
 * @param {string} slug
 * @returns {{environment: string, name: string, available: true} |
 *   undefined}
 */
function environmentFromSlug (slug) {
  return environmentFromAddress(environmentCodeFromSlug(slug))
}

/**
 * The environment as the registry names it: Infradev, then QA, PREPROD and
 * PROD in capitals. Only the admin platform pages show it; a team sees
 * `environmentName`.
 * @param {string} code
 * @returns {string}
 */
function environmentRegistryName (code) {
  return code === 'infradev' ? 'Infradev' : code.toUpperCase()
}

/**
 * Where a team's environments are listed.
 * @param {string} teamSlug
 * @returns {string}
 */
function teamEnvironmentsUrl (teamSlug) {
  return `/teams/${encodeURIComponent(teamSlug)}/environments`
}

/**
 * A team's page for one environment. A code with no slug is left as it is,
 * so the address leads to Page not found.
 * @param {string} teamSlug
 * @param {string} environment the environment code
 * @returns {string}
 */
function environmentPageUrl (teamSlug, environment) {
  const slug = environmentSlug(environment) ?? environment

  return `${teamEnvironmentsUrl(teamSlug)}/${encodeURIComponent(slug)}`
}

/**
 * Where the journeys of an environment that have not moved under the team yet
 * live (client secrets, connecting an application, usage): the registry code,
 * under `/environments`. Each moves with its own page.
 * @param {string} teamSlug
 * @param {string} environment the environment code
 * @returns {string}
 */
function environmentJourneyUrl (teamSlug, environment) {
  return (
    `/environments/${encodeURIComponent(teamSlug)}/` +
    encodeURIComponent(environment)
  )
}

/**
 * Whether an address is in a team's environments: the section's own or
 * a team's.
 * @param {string} path
 * @returns {boolean}
 */
function isEnvironmentsPath (path) {
  return ENVIRONMENTS_PATH.test(path)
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
  environmentSlug,
  environmentCodeFromSlug,
  environmentFromSlug,
  environmentRegistryName,
  teamEnvironmentsUrl,
  environmentPageUrl,
  environmentJourneyUrl,
  environmentSetUpUrl,
  isEnvironmentsPath,
  researchEnvironment,
  credentialEnvironment,
  credentialEnvironmentName
}
