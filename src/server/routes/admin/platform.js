import { ApiError } from '#/server/common/helpers/api-client.js'
import { takeAccountNotification } from '#/server/common/helpers/session.js'
import {
  statusFragmentResponse,
  statusFragmentUrl,
  wantsStatusFragment
} from '#/server/common/helpers/status-fragment.js'
import { ADMIN_PLATFORM_URL, adminTabs } from './admin-page.js'
import {
  fragmentRefusal,
  platformBreadcrumbs,
  platformRefusalView,
  readOperation,
  readPlatform
} from './platform-page.js'
import {
  buildCards,
  buildChangesInProgress,
  buildRecentRows,
  startedInPortal
} from './platform-view.js'

const STATUS_PARTIAL = 'admin/platform-status'

// The steps of each deployment in progress, by its operation: the backend's
// list of changes carries none, and the steps are the backend's to say. A
// deployment whose steps cannot be read is shown without them.
async function readSteps(request, changes) {
  const entries = await Promise.all(
    changes.map(async (change) => {
      const { id } = change

      // The backend has no operation page for a change the portal did not start.
      if (!startedInPortal(change)) {
        return [id, []]
      }

      try {
        const { operation } = await readOperation(request, id)

        return [id, operation.steps]
      } catch (error) {
        if (error instanceof ApiError) {
          request.logger.warn({ err: error }, 'Could not read a deployment')

          return [id, []]
        }

        throw error
      }
    })
  )

  return new Map(entries)
}

async function load(request) {
  const platform = await readPlatform(request)
  const stepsById = await readSteps(request, platform.inProgress)
  const changes = buildChangesInProgress(platform.inProgress, stepsById)

  return {
    cards: buildCards(platform.environments, {
      inProgress: platform.inProgress
    }),
    changes,
    recent: buildRecentRows(platform.recent),
    showEnvironment: true,
    inProgress: changes.length > 0,
    pageUrl: ADMIN_PLATFORM_URL
  }
}

/**
 * The Admin Platform deployments tab: the version each environment runs and
 * when it was deployed, Deploy for each that can be deployed to, the
 * deployments in progress and the recent ones. The status refreshes itself while a deployment is open, from
 * `?fragment=status`. The backend decides who may see it and records a
 * refusal (plan D2).
 */
export const adminPlatformController = {
  async handler(request, h) {
    const fragment = wantsStatusFragment(request)
    let status

    try {
      status = await load(request)
    } catch (error) {
      return fragment
        ? fragmentRefusal(h, error)
        : platformRefusalView(request, h, error)
    }

    if (fragment) {
      return statusFragmentResponse(request, h, STATUS_PARTIAL, status)
    }

    return h.view('admin/platform', {
      ...status,
      pageTitle: 'Platform deployments - Admin',
      heading: 'Platform deployments',
      breadcrumbs: platformBreadcrumbs(),
      tabs: adminTabs('platform'),
      statusUrl: statusFragmentUrl(request.path),
      notification: takeAccountNotification(request)
    })
  }
}
