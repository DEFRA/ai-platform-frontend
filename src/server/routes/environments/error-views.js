import { statusCodes } from '../../common/constants/status-codes.js'
import { notFoundPage } from '../../common/helpers/not-found-page.js'

/**
 * A page that says why something cannot be done and where to go instead.
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {{status: number, heading: string, message: string, back: {href:
 *   string, text: string}}} page
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function errorPage (h, { status, heading, message, back }) {
  return h
    .view('error/index', {
      pageTitle: heading,
      heading,
      message,
      actionHref: back.href,
      actionText: back.text
    })
    .code(status)
}

/**
 * The page for a team that does not exist or is not the person's to see: the
 * same 404 either way, with nothing about the team.
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function teamNotFound (h) {
  return h
    .view('error/index', {
      pageTitle: 'Team not found',
      heading: 'Team not found',
      message: 'This team does not exist, or you are not a member.',
      actionHref: '/teams',
      actionText: 'Go to your teams'
    })
    .code(statusCodes.notFound)
}

/**
 * The page for an environment that does not exist or is not available yet: the
 * shared Page not found page.
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function environmentNotFound (h) {
  return h.view('error/index', notFoundPage()).code(statusCodes.notFound)
}

export {
  errorPage,
  teamNotFound,
  environmentNotFound
}
