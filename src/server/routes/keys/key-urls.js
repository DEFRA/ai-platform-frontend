/**
 * Where a person's own keys are. The one place the addresses are built.
 */
const KEYS_URL = '/keys'
const NEW_KEY_URL = `${KEYS_URL}/new`
const NEW_KEY_DETAILS_URL = `${NEW_KEY_URL}/details`
const NEW_KEY_CHECK_URL = `${NEW_KEY_URL}/check`
const NEW_KEY_READY_URL = `${NEW_KEY_URL}/ready`

/**
 * A key's own page, or a step of it.
 * @param {string} id - The key's id.
 * @param {string} [step] - `view`, `revealed`, `revoke` or `renew`.
 * @returns {string}
 */
function keyUrl (id, step) {
  const path = `${KEYS_URL}/${encodeURIComponent(id)}`

  return step ? `${path}/${step}` : path
}

export {
  KEYS_URL,
  NEW_KEY_URL,
  NEW_KEY_DETAILS_URL,
  NEW_KEY_CHECK_URL,
  NEW_KEY_READY_URL,
  keyUrl
}
