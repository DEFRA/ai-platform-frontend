import Joi from 'joi'

import { statusCodes } from '../../common/constants/status-codes.js'
import {
  defaultTeamEnvironment,
  teamEnvironmentList
} from '../../common/helpers/environment-names.js'
import {
  buildErrorSummary,
  buildFieldErrors
} from '../../common/helpers/govuk-errors.js'
import { getResearchDays } from '../../common/helpers/limits.js'
import {
  isEnvironmentLocked,
  teamLockOf
} from '../../common/helpers/team-lock.js'
import { addModelUrl } from '../connect/add-model-urls.js'
import { CREATE_TEAM_VALUE, buildTeamItems, loadTeamChoices } from
  '../connect/team-choices.js'
import { findChosenTeam } from '../connect/team-loaders.js'
import { selectTeamSchema } from '../connect/team-schemas.js'
import { environmentUnavailableView } from '../connect/team-views.js'

const WHAT_HEADING = 'What do you want to do?'
const TEAM_HEADING = 'Which team is this for?'
const SELECT_WHAT = 'Select what you want to do'
const START_URL = '/start'
const TEAM_URL = '/start/team'
const NEW_KEY_URL = '/keys/new'
const WHAT = { team: 'team', own: 'own' }

// The model a person came from on a model's page, carried to the models
// question so it comes up ticked. A badly formed one is refused. Any other key
// (an old link's, a campaign's) is ignored, not an error.
const teamQuerySchema = Joi.object({
  model: Joi.string().pattern(/^[a-z0-9-]+$/).optional()
}).unknown(true)

const whatSchema = Joi.object({
  what: Joi.string().valid(WHAT.team, WHAT.own).required().messages({
    'any.required': SELECT_WHAT,
    'any.only': SELECT_WHAT,
    'string.empty': SELECT_WHAT
  })
})

function problemOf (error) {
  return {
    errorSummary: buildErrorSummary(error),
    fieldErrors: buildFieldErrors(error)
  }
}

function whatView (h, researchDays, problem = {}) {
  return h.view('start/index', {
    pageTitle: `${problem.errorSummary ? 'Error: ' : ''}${WHAT_HEADING}`,
    heading: WHAT_HEADING,
    backLink: '/',
    researchDays,
    errorSummary: problem.errorSummary ?? null,
    fieldErrors: problem.fieldErrors ?? {}
  })
}

// Where "Create a team" goes, and where it comes back to: this question, with
// the model still carried.
function teamStepUrl (model) {
  return model ? `${TEAM_URL}?model=${encodeURIComponent(model)}` : TEAM_URL
}

function newTeamUrl (model) {
  return `/teams/new?returnTo=${encodeURIComponent(teamStepUrl(model))}`
}

function teamView (h, { teams, model, problem = {} }) {
  return h.view('start/team', {
    pageTitle: `${problem.errorSummary ? 'Error: ' : ''}${TEAM_HEADING}`,
    heading: TEAM_HEADING,
    backLink: model ? `/models/${model}` : START_URL,
    teamItems: buildTeamItems(teams),
    errorSummary: problem.errorSummary ?? null,
    fieldErrors: problem.fieldErrors ?? {}
  })
}

// The first environment this team can use: the platform's first configured
// one that is not locked for this team (team-lock.js) specifically, since the
// platform-wide default may be disabled for just this team while another is
// open to it.
function firstOpenEnvironmentFor (team) {
  const lock = teamLockOf(team)

  return teamEnvironmentList().find(
    ({ available, environment }) =>
      available && !isEnvironmentLocked(lock, environment)
  )?.environment
}

// The first environment a team can deploy to is where a model is added to
// start with.
function addModelFor (h, team, model) {
  const environment = firstOpenEnvironmentFor(team)

  return environment
    ? h
      .redirect(addModelUrl(team.slug, environment, '', { model }))
      .code(statusCodes.seeOther)
    : environmentUnavailableView(h)
}

/**
 * Get started (01b): what the person wants to do, then, for a team, which
 * team. The number of teams decides the way on: none creates one, one goes
 * straight to the models question, several choose. A model's page also comes
 * here, with the model it came from.
 */
const startController = {
  what: {
    get: {
      async handler (request, h) {
        return whatView(h, await getResearchDays(request))
      }
    },
    post: {
      options: {
        validate: {
          payload: whatSchema,
          async failAction (request, h, error) {
            return whatView(h, await getResearchDays(request), problemOf(error))
              .code(statusCodes.badRequest)
              .takeover()
          }
        }
      },
      handler (request, h) {
        return h
          .redirect(request.payload.what === WHAT.own ? NEW_KEY_URL : TEAM_URL)
          .code(statusCodes.seeOther)
      }
    }
  },

  team: {
    get: {
      options: { validate: { query: teamQuerySchema } },
      async handler (request, h) {
        const { model } = request.query
        const environment = defaultTeamEnvironment()
        const teams = await loadTeamChoices(request, environment)

        if (teams.length === 0) {
          return h.redirect(newTeamUrl(model)).code(statusCodes.seeOther)
        }

        if (teams.length === 1) {
          // `loadTeamChoices` does not carry a team's locks; `addModelFor`
          // needs the full team to tell which of its environments are open.
          const team = await findChosenTeam(request, teams[0].slug)

          return team
            ? addModelFor(h, team, model)
            : teamView(h, { teams, model })
        }

        return teamView(h, { teams, model })
      }
    },
    post: {
      options: {
        validate: {
          query: teamQuerySchema,
          payload: selectTeamSchema,
          async failAction (request, h, error) {
            const teams = await loadTeamChoices(
              request,
              defaultTeamEnvironment()
            )

            return teamView(h, {
              teams,
              model: request.query.model,
              problem: problemOf(error)
            })
              .code(statusCodes.badRequest)
              .takeover()
          }
        }
      },
      async handler (request, h) {
        const { model } = request.query

        if (request.payload.team === CREATE_TEAM_VALUE) {
          return h.redirect(newTeamUrl(model)).code(statusCodes.seeOther)
        }

        const team = await findChosenTeam(request, request.payload.team)

        if (!team) {
          const text = 'Select a team'
          const teams = await loadTeamChoices(
            request,
            defaultTeamEnvironment()
          )

          return teamView(h, {
            teams,
            model,
            problem: {
              errorSummary: [{ text, href: '#team' }],
              fieldErrors: { team: { text } }
            }
          }).code(statusCodes.badRequest)
        }

        return addModelFor(h, team, model)
      }
    }
  }
}

export {
  startController
}
