/**
 * The context of the shared "Page not found" page (GOV.UK pattern). Every
 * not-found response, whether it comes from an unknown address, an unknown
 * model or an unknown team, renders error/index with this context, so the
 * wording and the contact link are the same everywhere.
 * @returns {{pageTitle: string, heading: string, errorKind: string}}
 */
function notFoundPage () {
  return {
    pageTitle: 'Page not found',
    heading: 'Page not found',
    errorKind: 'not-found'
  }
}

export { notFoundPage }
