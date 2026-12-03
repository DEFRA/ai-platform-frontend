// How the pages of the Platform tab name settings: the commit of
// `ai-platform-environments` an environment's parameters are read at, by its
// short ID and, where the backend gives it, the title of the commit (design F
// Words, "From P7b"). Nothing here reads the backend, the session or the
// request.

/** What the backend accepts as a settings commit: 40 lowercase hex characters. */
export const SHA_PATTERN = /^[0-9a-f]{40}$/

const SHORT_ID_LENGTH = 7

/**
 * The 40-character ID of a settings commit as the backend gives it: the ID
 * itself, or an object that has it as `sha` (the backend names a commit both
 * ways: Contract of the settings pin plan, flagged to the Planner). Nothing
 * when it names none.
 * @param {string | {sha?: string} | null | undefined} settings
 * @returns {string | null}
 */
export function settingsShaOf(settings) {
  const sha = typeof settings === 'string' ? settings : settings?.sha

  return typeof sha === 'string' && sha !== '' ? sha : null
}

/**
 * The short ID of a settings commit, as the pages name it.
 * @param {string | {sha?: string} | null | undefined} settings
 * @returns {string | null}
 */
export function shortId(settings) {
  return settingsShaOf(settings)?.slice(0, SHORT_ID_LENGTH) ?? null
}

/**
 * "{short ID}: {commit title}" where the backend gives the title, else the
 * short ID alone; nothing when there are no settings.
 * @param {string | {sha?: string, title?: string} | null | undefined} settings
 * @returns {string | null}
 */
export function settingsLabel(settings) {
  const id = shortId(settings)

  if (!id) {
    return null
  }

  const title = typeof settings === 'object' ? settings?.title : null

  return title ? `${id}: ${title}` : id
}

/**
 * Whether a pin's settings differ from those of the pin it replaced: both
 * named, or one of them (a first schema 2 pin replaces none). Nothing named
 * means nothing changed, as for an operation from before settings were
 * pinned.
 * @param {string | {sha?: string} | null | undefined} settings
 * @param {string | {sha?: string} | null | undefined} previousSettings
 * @returns {boolean}
 */
export function settingsChanged(settings, previousSettings) {
  const now = settingsShaOf(settings)

  return now !== null && now !== settingsShaOf(previousSettings)
}

/**
 * Whether a pin changed the settings and left the release as it was: what a
 * settings merge writes (design F, Changes outside the portal), and a deploy
 * of settings alone.
 * @param {object} change
 * @param {string} change.release
 * @param {string | null} [change.previousRelease]
 * @param {string | {sha?: string} | null} [change.settings]
 * @param {string | {sha?: string} | null} [change.previousSettings]
 * @returns {boolean}
 */
export function onlySettingsChanged({
  release,
  previousRelease = null,
  settings,
  previousSettings
}) {
  return (
    settingsChanged(settings, previousSettings) && release === previousRelease
  )
}

/**
 * What a deployment changes, in the words of the pages ({what} in design F
 * Words): "{release}", "settings {short ID}" or "{release} and settings
 * {short ID}". A deployment that records no change of settings changes the
 * release.
 * @param {object} change
 * @param {string} change.release
 * @param {string | null} [change.previousRelease]
 * @param {string | {sha?: string} | null} [change.settings]
 * @param {string | {sha?: string} | null} [change.previousSettings]
 * @returns {string}
 */
export function whatChanged(change) {
  if (!settingsChanged(change.settings, change.previousSettings)) {
    return change.release
  }

  const named = `settings ${shortId(change.settings)}`

  return onlySettingsChanged(change) ? named : `${change.release} and ${named}`
}

/**
 * The words with a capital letter where they start with "settings": "Settings
 * 8b1e4d2 deployed", but "v0.16.1 deployed" (design F Words).
 * @param {string} words
 * @returns {string}
 */
export function startingSentence(words) {
  return words.startsWith('settings ') ? `S${words.slice(1)}` : words
}
