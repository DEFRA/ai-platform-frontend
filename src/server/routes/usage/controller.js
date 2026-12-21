import { statusCodes } from '../../common/constants/status-codes.js'
import { movedPermanently } from '../../common/helpers/redirects.js'
import {
  getEnvironmentsTeam,
  setEnvironmentsTeam
} from '../../common/helpers/session.js'
import { isUnavailable } from '../environments/environments-api.js'
import { errorPage, teamNotFound } from '../environments/error-views.js'
import { loadTeamForView, teamUsageUrl } from '../teams/team-view.js'
import { readTeams, readUsageOverview } from './usage-api.js'
import { costsCsvOf } from './usage-pages.js'

// The page for a read the backend refused or could not do, or `undefined` for
// a fault, which is thrown. A team that is not the person's is the same 404 as
// one that does not exist.
function refusalPage (request, h, error, address) {
  if (error?.statusCode === statusCodes.notFound) {
    return teamNotFound(h)
  }

  if (isUnavailable(error)) {
    request.logger.warn({ err: error }, 'Could not read usage')

    return errorPage(h, {
      status: statusCodes.serviceUnavailable,
      heading: 'Usage is not available just now',
      message: 'We could not read usage just now. Try again in a moment.',
      back: { href: address, text: 'Try again' }
    })
  }

  return undefined
}

/**
 * The Usage section's old addresses: Overview, Costs and Carbon were a tab
 * each, under `/usage/{team}`; each is now a section of the one Usage page,
 * under the team itself (sheet 06, D8). Every old GET redirects permanently,
 * the query kept (spec 7.2). `/usage` (no team) is the old chooser, kept so a
 * bookmark or a link from Home still opens the right team.
 */
const usageController = {
  // The team chosen (`?team=`), else the one last looked at, else the
  // person's first.
  async chooser (request, h) {
    try {
      const { items } = await readTeams(request)

      if (items.length === 0) {
        return h.view('usage/chooser', { pageTitle: 'Usage', heading: 'Usage' })
      }

      const asked = request.query.team ?? getEnvironmentsTeam(request)
      const team = items.find((item) => item.slug === asked) ?? items[0]

      setEnvironmentsTeam(request, team.slug)

      return h
        .redirect(teamUsageUrl(team.slug))
        .code(statusCodes.movedPermanently)
    } catch (error) {
      const page = refusalPage(request, h, error, request.path)

      if (page) {
        return page
      }

      throw error
    }
  },

  overview: {
    handler: (request, h) =>
      movedPermanently(h, request, teamUsageUrl(request.params.slug))
  },

  costs: {
    handler: (request, h) =>
      movedPermanently(h, request, teamUsageUrl(request.params.slug))
  },

  carbon: {
    handler: (request, h) =>
      movedPermanently(h, request, teamUsageUrl(request.params.slug))
  },

  // Costs as a CSV is not yet part of the new Usage page (an open item: see
  // the C2 build notes); it keeps reading the team-wide overview it always
  // has.
  async costsCsv (request, h) {
    const { slug } = request.params

    try {
      const loaded = await loadTeamForView(request, slug)

      if (!loaded.isAdmin) {
        return errorPage(h, {
          status: statusCodes.forbidden,
          heading: 'You cannot export the costs',
          message: 'Only a team admin can export the costs.',
          back: { href: teamUsageUrl(slug), text: 'Back to usage' }
        })
      }

      const overview = await readUsageOverview(request, slug)

      return h
        .response(costsCsvOf(overview))
        .type('text/csv')
        .header(
          'content-disposition',
          `attachment; filename="costs-${overview.month.key}.csv"`
        )
        .header('cache-control', 'no-store')
    } catch (error) {
      const page = refusalPage(request, h, error, request.path)

      if (page) {
        return page
      }

      throw error
    }
  }
}

export {
  usageController
}
