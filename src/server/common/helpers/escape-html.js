const ENTITIES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

/**
 * Escapes text for use in HTML or SVG content, or in a quoted attribute.
 * @param {string | number} text
 * @returns {string}
 */
function escapeHtml (text) {
  return String(text).replaceAll(/[&<>"']/g, (character) => ENTITIES[character])
}

export {
  escapeHtml
}
