import Joi from 'joi'
import { randomUUID } from 'node:crypto'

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
import { safeReturnTo } from '../../common/helpers/safe-redirect.js'
import {
  getSessionUser,
  getPendingTeam,
  setPendingTeam,
  clearPendingTeam,
  takeAccountNotification
} from '../../common/helpers/session.js'
import { lockContext } from '../../common/helpers/team-lock.js'
import { loadOverviewTab } from './overview-tab.js'
import { descriptionField, serviceCodeField } from './team-fields.js'
import { loadTeamRows } from './team-list.js'
import { deriveTeamSlug } from './team-slug.js'
import {
  isNotFound,
  loadTeamForView,
  teamNotFoundView,
  teamTabs,
  teamUrl
} from './team-view.js'

const CREATE_TEAM_TITLE = 'Create a team'
const MIN_TEAM_NAME_LENGTH = 3

function newTeamSchema (limits) {
  return Joi.object({
    name: Joi.string()
      .trim()
      .min(MIN_TEAM_NAME_LENGTH)
      .max(limits.team.nameMax)
      .required()
      .messages({
        'string.min':
          'Team name must be ' + `${MIN_TEAM_NAME_LENGTH} characters or more`,
        'string.max':
          `Team name must be ${limits.team.nameMax} ` + 'characters or fewer',
        'string.empty': 'Enter a team name',
        'any.required': 'Enter a team name'
      }),
    serviceCode: serviceCodeField(limits),
    description: descriptionField(limits),
    // Same-origin paths only - this value is redirected to after team creation.
    returnTo: Joi.string()
      .pattern(/^\/(?![/\\])[\w\-/%?=&.#]*$/)
      .allow('')
      .optional()
  })
}

function errorMessageForCode (error) {
  if (error.code === 'team-exists') {
    return 'A team with this name already exists.'
  }

  return error.message
}

// Back from the form goes to where it was opened from: a step of a request
// journey, or the list of teams.
function newTeamBackUrl (returnTo) {
  return safeReturnTo(returnTo, '/teams')
}

function checkView (h, { pendingTeam, errorMessage = null }) {
  return h.view('teams/check', {
    pageTitle: `${errorMessage ? 'Error: ' : ''}Check your answers`,
    heading: 'Check your answers',
    pendingTeam,
    teamId: deriveTeamSlug(pendingTeam.name),
    errorMessage
  })
}

const teamsController = {
  list: {
    get: {
      async handler (request, h) {
        const { rows, listing } = await loadTeamRows(request)

        return h.view('teams/index', {
          pageTitle: 'Your teams',
          heading: 'Your teams',
          notification: takeAccountNotification(request),
          teams: rows,
          teamsPage: listing
        })
      }
    }
  },

  newTeam: {
    get: {
      options: { ext: limitsExt },
      handler (request, h) {
        const pendingTeam = getPendingTeam(request) ?? {}

        return h.view('teams/new', {
          pageTitle: CREATE_TEAM_TITLE,
          heading: CREATE_TEAM_TITLE,
          values: {
            name: pendingTeam.name ?? '',
            serviceCode: pendingTeam.serviceCode ?? '',
            description: pendingTeam.description ?? ''
          },
          returnTo: safeReturnTo(
            request.query.returnTo ?? pendingTeam.returnTo,
            ''
          ),
          backUrl: newTeamBackUrl(
            request.query.returnTo ?? pendingTeam.returnTo
          ),
          errorSummary: null,
          fieldErrors: {}
        })
      }
    },
    post: {
      options: {
        ext: limitsExt,
        validate: {
          payload: validateWithLimits(newTeamSchema),
          failAction: (request, h, error) =>
            h
              .view('teams/new', {
                pageTitle: `Error: ${CREATE_TEAM_TITLE}`,
                heading: CREATE_TEAM_TITLE,
                values: request.payload,
                returnTo: request.payload.returnTo ?? '',
                backUrl: newTeamBackUrl(request.payload.returnTo),
                errorSummary: buildErrorSummary(error),
                fieldErrors: buildFieldErrors(error)
              })
              .code(statusCodes.badRequest)
              .takeover()
        }
      },
      handler (request, h) {
        const { name, serviceCode, description, returnTo } = request.payload

        setPendingTeam(request, {
          name,
          serviceCode,
          description: description || undefined,
          returnTo: returnTo || undefined
        })

        return h.redirect('/teams/new/check').code(statusCodes.seeOther)
      }
    }
  },

  check: {
    get: {
      handler (request, h) {
        const pendingTeam = getPendingTeam(request)

        if (!pendingTeam?.name) {
          return h.redirect('/teams/new').code(statusCodes.seeOther)
        }

        return checkView(h, { pendingTeam })
      }
    },
    post: {
      async handler (request, h) {
        const pendingTeam = getPendingTeam(request)
        const sessionUser = getSessionUser(request)

        if (!pendingTeam?.name) {
          return h.redirect('/teams/new').code(statusCodes.seeOther)
        }

        if (!sessionUser) {
          return h.redirect('/models').code(statusCodes.seeOther)
        }

        try {
          const { team } = await apiClient(request).post(
            '/v1/teams',
            {
              name: pendingTeam.name,
              serviceCode: pendingTeam.serviceCode,
              description: pendingTeam.description
            },
            { idempotencyKey: randomUUID() }
          )

          clearPendingTeam(request)

          if (pendingTeam.returnTo) {
            // Back to the journey it came from, which lists the new team.
            return h
              .redirect(safeReturnTo(pendingTeam.returnTo, teamUrl(team)))
              .code(statusCodes.seeOther)
          }

          return h
            .redirect(`${teamUrl(team)}/members`)
            .code(statusCodes.seeOther)
        } catch (error) {
          if (error instanceof ApiError) {
            return checkView(h, {
              pendingTeam,
              errorMessage: errorMessageForCode(error)
            }).code(error.statusCode)
          }

          throw error
        }
      }
    }
  },

  team: {
    get: {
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

        const { team } = loaded

        return h.view('teams/team', {
          pageTitle: 'Overview',
          heading: 'Overview',
          teamMenu: teamTabs(team, 'overview'),
          notification: takeAccountNotification(request),
          ...lockContext(loaded.lock),
          team,
          teamUrl: teamUrl(team),
          ...(await loadOverviewTab(request, team, loaded.lock))
        })
      }
    }
  }
}

export {
  teamsController
}
