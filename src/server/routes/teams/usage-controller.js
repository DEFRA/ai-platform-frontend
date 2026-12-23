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

// A model's display name, from the catalogue; a model the catalogue no
// longer lists (retired, or never eligible) keeps its slug rather than fail
// the whole page.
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

// The page for a read the backend refused or could not do, or `undefined`
// for a fault, which is thrown. A 404 escapes to the team page (reloading
// the Usage page would hit the same error); a transient failure retries the
// Usage page itself, with the period the person chose kept in the link.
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
 * The team's Usage page (sheet 06): tokens and cost for the whole team in its
 * one environment, over the last 7, 30 or 90 days. Carbon is left out (an
 * open item, see usage-view.js). Any member of the team; the backend answers
 * for the person's own team only.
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

    // The team this person is looking at is the one the old `/usage`
    // chooser, and Environments, open next time (environments/controller.js
    // does the same for its own page).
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
