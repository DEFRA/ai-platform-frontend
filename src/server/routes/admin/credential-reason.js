// The reason an admin gives for disabling or revoking credentials (plan D12):
// one rule, 1 to the backend's reasonMax characters after trimming, the same
// the backend checks.
// It is saved in the audit log and nowhere else, so it is never logged here.

/**
 * What the page says when the backend refused the reason (it checks it again).
 * @param {string} code - The backend's error code.
 * @param {number} reasonMax
 * @returns {string | undefined} The words, or undefined when the code is not
 *   about the reason.
 */
function reasonCodeText (code, reasonMax) {
  return {
    'reason-required': 'Enter a reason',
    'reason-too-long': `Reason must be ${reasonMax} characters or fewer`
  }[code]
}

/**
 * Reads the reason a form came with.
 * @param {unknown} value - What the form's field held.
 * @param {number} reasonMax - The most characters the backend takes.
 * @returns {{reason?: string, error?: string, text: string}} The reason to
 *   send, or what is wrong with it, and the text to show again as typed.
 */
function readReason (value, reasonMax) {
  const text = typeof value === 'string' ? value : ''
  // A browser posts a new line as two characters; the page counts one.
  const reason = text.replaceAll('\r\n', '\n').trim()

  if (reason.length === 0) {
    return { error: 'Enter a reason', text }
  }

  if (reason.length > reasonMax) {
    return {
      error: `Reason must be ${reasonMax} characters or fewer`,
      text
    }
  }

  return { reason, text }
}

export {
  reasonCodeText,
  readReason
}
