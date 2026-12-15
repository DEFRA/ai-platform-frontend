import { statusCodes } from '../constants/status-codes.js'
import { ApiError, wasUnauthorised } from './api-error.js'
import { getSessionUser, resetSession } from './session.js'
import {
  credentialsDisabledBack,
  credentialsDisabledPage,
  isCredentialsDisabledError,
  isTeamDisabledError,
  teamDisabledBack,
  teamDisabledPage
} from './team-lock.js'

const serviceProblem = 'Sorry, there is a problem with the service'

function statusCodeMessage (statusCode) {
  switch (statusCode) {
    case statusCodes.forbidden:
      return 'Forbidden'
    case statusCodes.unauthorized:
      return 'Unauthorized'
    default:
      return 'Something went wrong'
  }
}

/**
 * The page for a status, in words and never as a code. A page that cannot be
 * found has its own wording and body (error/index.njk). A 400 or a failure of
 * the service has "Sorry, there is a problem with the service". Any other
 * refusal keeps the name of its status as the heading, and the same next step
 * and contact link as the service problem, so no page ends at a heading.
 * @param {number} statusCode
 * @returns {{pageTitle: string, heading: string, errorKind: string}}
 */
function errorPageFor (statusCode) {
  if (statusCode === statusCodes.notFound) {
    return {
      pageTitle: 'Page not found',
      heading: 'Page not found',
      errorKind: 'not-found'
    }
  }

  if (
    statusCode === statusCodes.badRequest ||
    statusCode >= statusCodes.internalServerError
  ) {
    return {
      pageTitle: serviceProblem,
      heading: serviceProblem,
      errorKind: 'service-problem'
    }
  }

  const name = statusCodeMessage(statusCode)

  return { pageTitle: name, heading: name, errorKind: 'service-problem' }
}

// The backend refused the person's token, or none could be had for the call
// (access-token.js): the session is no good, so end it and sign in again. Only
// for someone who had signed in: a visitor's catalogue call failing is an error
// page, not a trip through sign-in.
function endsSession (request, response) {
  return (
    (wasUnauthorised(request) ||
      (response instanceof ApiError &&
        response.statusCode === statusCodes.unauthorized)) &&
    getSessionUser(request)
  )
}

function signInAddress (request) {
  if (request.method !== 'get') {
    return '/sign-in'
  }

  const returnTo = `${request.path}${request.url?.search ?? ''}`

  return `/sign-in?returnTo=${encodeURIComponent(returnTo)}`
}

function catchAll (request, h) {
  const { response } = request

  // Ahead of the page's own answer: a page that read with Promise.allSettled
  // renders as if nothing were wrong, so a marked request ends the session
  // whatever the response is.
  if (endsSession(request, response)) {
    resetSession(request)

    return h.redirect(signInAddress(request))
  }

  // The backend refused a change to a disabled team: the person is told the
  // team can be viewed but not changed, wherever in a journey it was tried.
  if (isTeamDisabledError(response)) {
    return teamDisabledPage(h, teamDisabledBack(request))
  }

  if (isCredentialsDisabledError(response)) {
    return credentialsDisabledPage(h, credentialsDisabledBack(request))
  }

  if (!('isBoom' in response)) {
    return h.continue
  }

  const statusCode = response.output.statusCode

  if (statusCode >= statusCodes.internalServerError) {
    request.logger.error(response?.stack)
  }

  return h.view('error/index', errorPageFor(statusCode)).code(statusCode)
}

export {
  catchAll
}
