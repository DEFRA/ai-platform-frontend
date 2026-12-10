// How the pages of the Platform tab name settings: the release of
// `ai-platform-environments` an environment's parameters are read at, by its
// tag, such as v0.2.0 (design F Words, "From P7b"). The backend names the
// settings of a pin by that tag alone, or null; the settings lists and an
// environment's `runs.settings` add the commit ID and, in the lists, the date
// published, which the pages do not show but the check page's comparison
// needs the tags for. Nothing here reads the backend, the session or the
// request.

/** What the backend accepts as a settings release: a `vX.Y.Z` tag. */
const TAG_PATTERN = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

function partsOf (tag) {
  return TAG_PATTERN.exec(tag).slice(1).map(Number)
}

/**
 * Orders two `vX.Y.Z` tags by version: negative when `a` is earlier than `b`,
 * positive when later, zero for the same tag. The words say newer or earlier
 * by version, never by date or place in the list (design F, Settings
 * offered); this is the backend's `compareReleases`.
 * @param {string} a - A `vX.Y.Z` tag.
 * @param {string} b - A `vX.Y.Z` tag.
 * @returns {number}
 */
function compareReleaseTags (a, b) {
  const left = partsOf(a)
  const right = partsOf(b)
  const index = left.findIndex((part, position) => part !== right[position])

  return index === -1 ? 0 : left[index] - right[index]
}

/**
 * The settings release a pin names, as the pages name it: its tag, or null
 * when it names none (or something that is not a tag).
 * @param {string | null | undefined} tag
 * @returns {string | null}
 */
function settingsName (tag) {
  return typeof tag === 'string' && TAG_PATTERN.test(tag) ? tag : null
}

/**
 * Whether a pin's settings differ from those of the pin it replaced: both
 * named, or one of them (a first schema 2 pin replaces none). Nothing named
 * means nothing changed, as for an operation from before settings were
 * pinned.
 * @param {string | null | undefined} settings - A tag.
 * @param {string | null | undefined} previousSettings - A tag.
 * @returns {boolean}
 */
function settingsChanged (settings, previousSettings) {
  return (
    settingsName(settings) !== null && settings !== (previousSettings ?? null)
  )
}

/**
 * Whether a pin changed the settings and left the release as it was: what a
 * settings merge writes (design F, Changes outside the portal), and a deploy
 * of settings alone.
 * @param {object} change
 * @param {string} change.release
 * @param {string | null} [change.previousRelease]
 * @param {string | null} [change.settings]
 * @param {string | null} [change.previousSettings]
 * @returns {boolean}
 */
function onlySettingsChanged ({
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
 * Words): "{release}", "settings {tag}" or "{release} and settings {tag}". A
 * deployment that records no change of settings changes the release.
 * @param {object} change
 * @param {string} change.release
 * @param {string | null} [change.previousRelease]
 * @param {string | null} [change.settings]
 * @param {string | null} [change.previousSettings]
 * @returns {string}
 */
function whatChanged (change) {
  if (!settingsChanged(change.settings, change.previousSettings)) {
    return change.release
  }

  const named = `settings ${change.settings}`

  return onlySettingsChanged(change) ? named : `${change.release} and ${named}`
}

/**
 * The words with a capital letter where they start with "settings": "Settings
 * v0.2.0 deployed", but "v0.16.1 deployed" (design F Words).
 * @param {string} words
 * @returns {string}
 */
function startingSentence (words) {
  return words.startsWith('settings ') ? `S${words.slice(1)}` : words
}

export {
  TAG_PATTERN,
  compareReleaseTags,
  settingsName,
  settingsChanged,
  onlySettingsChanged,
  whatChanged,
  startingSentence
}
