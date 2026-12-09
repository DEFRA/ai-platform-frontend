import Joi from 'joi'

import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import {
  buildErrorSummary,
  buildFieldErrors
} from '../../common/helpers/govuk-errors.js'
import {
  limitsExt,
  validateWithLimits
} from '../../common/helpers/limits-validation.js'
import {
  setAccountNotification,
  takeAccountNotification
} from '../../common/helpers/session.js'
import { lockContext } from '../../common/helpers/team-lock.js'
import { adminRequiredView, loadAdminTeam } from './admin-team.js'
import { descriptionField, serviceCodeField } from './team-fields.js'
import {
  isForbidden,
  isNotFound,
  loadTeamForView,
  teamNotFoundView,
  teamTabs,
  teamUrl
} from './team-view.js'

// The two things on the Details tab an admin can change, each on its own page.
const CHANGES = {
  serviceCode: {
    path: 'service-code',
    heading: 'Change the service code',
    action: 'change the service code',
    success: 'Service code updated.',
    schema: (limits) => Joi.object({ serviceCode: serviceCodeField(limits) })
  },
  description: {
    path: 'description',
    heading: 'Change what the team does',
    action: 'change what the team does',
    success: 'What the team does has been updated.',
    schema: (limits) => Joi.object({ description: descriptionField(limits) })
  }
}

function detailsUrl (team) {
  return `${teamUrl(team)}/details`
}

function noErrors () {
  return { errorSummary: null, fieldErrors: {} }
}

function changeView (h, { team, field, value, errors = noErrors() }) {
  const { heading } = CHANGES[field]

  return h.view('teams/change-detail', {
    pageTitle: `${errors.errorSummary ? 'Error: ' : ''}${heading}`,
    heading,
    team,
    field,
    value,
    backUrl: detailsUrl(team),
    ...errors
  })
}

async function showChangeFailure (request, h, error, { field, action }) {
  const { loaded, page } = await loadAdminTeam(request, h, action, 'details')

  return (
    page ??
    changeView(h, {
      team: loaded.team,
      field,
      value: request.payload?.[field] ?? '',
      errors: {
        errorSummary: buildErrorSummary(error),
        fieldErrors: buildFieldErrors(error)
      }
    }).code(statusCodes.badRequest)
  ).takeover()
}

async function applyChange (request, h, { field, action, success }) {
  const { loaded, page } = await loadAdminTeam(request, h, action, 'details')

  if (page) {
    return page
  }

  const { team } = loaded

  try {
    await apiClient(request).patch(
      `/v1/teams/${encodeURIComponent(team.slug)}`,
      { [field]: request.payload[field] }
    )
  } catch (error) {
    if (!(error instanceof ApiError)) {
      throw error
    }

    if (isForbidden(error)) {
      return adminRequiredView(h, team, action, 'details')
    }

    if (isNotFound(error)) {
      return teamNotFoundView(h)
    }

    throw error
  }

  setAccountNotification(request, { type: 'success', message: success })

  return h.redirect(detailsUrl(team)).code(statusCodes.seeOther)
}

function changeController (field) {
  const { action, success, schema } = CHANGES[field]

  return {
    get: {
      options: { ext: limitsExt },
      async handler (request, h) {
        const { loaded, page } = await loadAdminTeam(
          request,
          h,
          action,
          'details'
        )

        return (
          page ??
          changeView(h, {
            team: loaded.team,
            field,
            value: loaded.team[field] ?? ''
          })
        )
      }
    },
    post: {
      options: {
        ext: limitsExt,
        validate: {
          payload: validateWithLimits(schema),
          failAction: (request, h, error) =>
            showChangeFailure(request, h, error, { field, action })
        }
      },
      handler: (request, h) =>
        applyChange(request, h, { field, action, success })
    }
  }
}

/**
 * The team's Details tab (screen 18): its name, team ID, service code and
 * what it does, with the way for admins to change the last two.
 */
const detailsController = {
  show: {
    async handler (request, h) {
      let loaded

      try {
        loaded = await loadTeamForView(request, request.params.slug)
      } catch (error) {
        if (isNotFound(error)) {
          return teamNotFoundView(h)
        }

        throw error
      }

      const { team, isAdmin, lock } = loaded

      return h.view('teams/details', {
        pageTitle: `${team.name} details`,
        heading: team.name,
        team,
        tabs: teamTabs(team, 'details'),
        notification: takeAccountNotification(request),
        ...lockContext(lock),
        isAdmin,
        serviceCodeChecked: Boolean(team.verified),
        serviceCodeUrl: `${detailsUrl(team)}/${CHANGES.serviceCode.path}`,
        descriptionUrl: `${detailsUrl(team)}/${CHANGES.description.path}`
      })
    }
  },
  serviceCode: changeController('serviceCode'),
  description: changeController('description')
}

export {
  detailsController
}
