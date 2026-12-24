import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient } from '../../common/helpers/api-client.js'
import {
  defaultTeamEnvironment
} from '../../common/helpers/environment-names.js'
import { setEnvironmentsTeam } from '../../common/helpers/session.js'
import { usageDaysOf } from '../../common/helpers/usage-format.js'
import {
  isUnavailable,
  readTeamUsage
} from '../environments/environments-api.js'
import { errorPage } from '../environments/error-views.js'
import {
  isNotFound,
  loadTeamForView,
  teamNotFoundView,
  teamTabs
} from './team-view.js'
import { usageViewOf } from './usage-view.js'

const USAGE_NOT_AVAILABLE = 'usage-not-available'

/**
 * Model display names by slug. Empty when the catalogue cannot be read, so the
 * page shows slugs rather than failing.
 * @param {import('@hapi/hapi').Request} request
 * @returns {Promise<Record<string, string>>}
 */
async function modelNamesOf (request) {
  try {
    const { items } = await apiClient(request).get(
      '/v1/models?includeIneligible=true'
    )

    return Object.fromEntries(
      items.map((model) => [model.slug, model.displayName])
    )
  } catch {
    return {}
  }
}

/**
 * @typedef {object} UsageAddresses
 * @property {string} teamAddress - Where to go when there is no usage to show.
 * @property {string} retryAddress - The Usage page, with the chosen period.
 */

/**
 * The page to show when the backend refuses a read or is unavailable.
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {Error} error
 * @param {UsageAddresses} addresses
 * @returns {import('@hapi/hapi').ResponseObject | undefined} `undefined` for
 *   any other error, which the caller throws.
 */
function refusalPage (h, error, { teamAddress, retryAddress }) {
  if (isNotFound(error)) {
    if (error.code === USAGE_NOT_AVAILABLE) {
      return errorPage(h, {
        status: statusCodes.notFound,
        heading: 'Usage is not available yet',
        message: 'We cannot show usage for this team yet.',
        back: { href: teamAddress, text: 'Go to the team page' }
      })
    }

    return teamNotFoundView(h)
  }

  if (isUnavailable(error)) {
    return errorPage(h, {
      status: statusCodes.serviceUnavailable,
      heading: 'Usage is not available right now',
      message: 'Try again in a few minutes.',
      back: { href: retryAddress, text: 'Try again' }
    })
  }

  return undefined
}

/**
 * A team's Usage page: its tokens and cost over the last 7, 30 or 90 days, for
 * any member of the team.
 */
const usageController = {
  async handler (request, h) {
    const { slug } = request.params
    const environment = defaultTeamEnvironment()
    const days = usageDaysOf(request.query.days)
    const teamAddress = `/teams/${encodeURIComponent(slug)}`
    const retryAddress = `${teamAddress}/usage?days=${days}`

    let loaded

    try {
      loaded = await loadTeamForView(request, slug)
    } catch (error) {
      if (isNotFound(error)) {
        return teamNotFoundView(h)
      }

      const page = refusalPage(h, error, { teamAddress, retryAddress })

      if (page) {
        return page
      }

      throw error
    }

    let usage
    let modelNames

    try {
      ;[usage, modelNames] = await Promise.all([
        readTeamUsage(request, slug, environment, days),
        modelNamesOf(request)
      ])
    } catch (error) {
      const page = refusalPage(h, error, { teamAddress, retryAddress })

      if (page) {
        return page
      }

      throw error
    }

    const { team } = loaded

    // Remember this team, so the old `/usage` address redirects back to it.
    setEnvironmentsTeam(request, team.slug)

    return h.view('teams/usage', {
      pageTitle: 'Usage',
      heading: 'Usage',
      team,
      teamMenu: teamTabs(team, 'usage'),
      ...usageViewOf(usage, { teamSlug: team.slug, modelNames })
    })
  }
}

export {
  usageController
}
