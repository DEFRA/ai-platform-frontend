import Joi from 'joi'

import {
  defaultTeamEnvironment,
  environmentFromAddress
} from '../../common/helpers/environment-names.js'
import { movedPermanently } from '../../common/helpers/redirects.js'
import { environmentNotFound } from '../environments/error-views.js'
import { addModelProgressUrl, addModelUrl } from './add-model-urls.js'
import { teamJourneyOf } from './team-journey.js'

const SLUG = /^[a-z0-9-]+$/
const TEAM_STEP_URL = '/start/team'
// What the old start carried, which the new address says another way.
const START_KEYS = ['modelSlug', 'teamId', 'environment']

// The old start of adding a model: from a model's page (the model), and from
// the Environments section (the team, and from an environment's own page the
// environment). A badly formed one is refused rather than carried on; any
// other key (a campaign's, say) is kept on the new address.
const startQuerySchema = Joi.object({
  modelSlug: Joi.string().pattern(SLUG).optional(),
  teamId: Joi.string().pattern(SLUG),
  environment: Joi.string().pattern(SLUG)
})
  .with('environment', 'teamId')
  .unknown(true)

// A person's team is chosen in `/start/team` now.
const teamStep = {
  handler: (request, h) => movedPermanently(h, request, TEAM_STEP_URL)
}

function movedTeamQuestion (step) {
  return {
    handler (request, h) {
      const journey = teamJourneyOf(request)
      const address = journey?.accessType === 'team' &&
        journey.teamSlug &&
        environmentFromAddress(journey.environment)
        ? addModelUrl(journey.teamSlug, journey.environment, step)
        : TEAM_STEP_URL

      return movedPermanently(h, request, address)
    }
  }
}

/**
 * Where adding a model to a team used to be, under `/connect/team`. Every old
 * GET answers with a permanent redirect that keeps its query (spec 7.2), kept
 * for at least one release; the old POSTs are gone, as the forms post to the
 * new addresses. The old addresses held the team and the environment in the
 * session, so their questions use the person's draft where available and
 * otherwise lead to the team question; the start and a request's page can
 * name their own team.
 */
const connectMovedAddresses = {
  start: {
    options: { validate: { query: startQuerySchema } },
    handler (request, h) {
      const { modelSlug: model, teamId, environment: code } = request.query
      const changes = { drop: START_KEYS }

      if (!teamId) {
        return movedPermanently(h, request, TEAM_STEP_URL, {
          ...changes,
          add: { model }
        })
      }

      const environment = code
        ? environmentFromAddress(code)?.environment
        : defaultTeamEnvironment()

      return environment
        ? movedPermanently(
          h,
          request,
          addModelUrl(teamId, environment),
          { ...changes, add: { model } }
        )
        : environmentNotFound(h)
    }
  },
  select: teamStep,
  model: movedTeamQuestion(''),
  details: movedTeamQuestion('details'),
  check: movedTeamQuestion('check'),
  request: {
    handler (request, h) {
      const environment = defaultTeamEnvironment()

      return environment
        ? movedPermanently(
          h,
          request,
          addModelProgressUrl(
            request.params.team,
            environment,
            request.params.id
          )
        )
        : environmentNotFound(h)
    }
  }
}

export {
  connectMovedAddresses
}
