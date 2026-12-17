import Joi from 'joi'

import { statusCodes } from '../../common/constants/status-codes.js'
import {
  defaultTeamEnvironment,
  environmentFromAddress
} from '../../common/helpers/environment-names.js'
import { environmentNotFound } from '../environments/error-views.js'
import { addModelProgressUrl, addModelUrl } from './add-model-urls.js'

const SLUG = /^[a-z0-9-]+$/
const TEAM_STEP_URL = '/start/team'

// The old start of adding a model: from a model's page (the model), and from
// the Environments section (the team, and from an environment's own page the
// environment). A badly formed one is refused rather than carried on.
const startQuerySchema = Joi.object({
  modelSlug: Joi.string().pattern(SLUG).optional(),
  teamId: Joi.string().pattern(SLUG),
  environment: Joi.string().pattern(SLUG)
})
  .with('environment', 'teamId')
  .unknown(false)

function movedTo (h, address) {
  return h.redirect(address).code(statusCodes.movedPermanently)
}

// A person's team is chosen in `/start/team` now: the old pages that held it in
// the session lead there.
const teamStep = {
  handler: (request, h) => movedTo(h, TEAM_STEP_URL)
}

/**
 * Where adding a model to a team used to be, under `/connect/team`. Every old
 * GET answers with a permanent redirect (spec 7.2), kept for at least one
 * release; the old POSTs are gone, as the forms post to the new addresses. The
 * old addresses held the team and the environment in the session, so the
 * ones that cannot name them lead to the team question; the start, which
 * could, and a request's page (in the first environment, which names its own
 * if it is another) keep their place.
 */
const connectMovedAddresses = {
  start: {
    options: { validate: { query: startQuerySchema } },
    handler (request, h) {
      const { modelSlug: model, teamId, environment: code } = request.query

      if (!teamId) {
        return movedTo(
          h,
          model
            ? `${TEAM_STEP_URL}?model=${encodeURIComponent(model)}`
            : TEAM_STEP_URL
        )
      }

      const environment = code
        ? environmentFromAddress(code)?.environment
        : defaultTeamEnvironment()

      return environment
        ? movedTo(h, addModelUrl(teamId, environment, '', { model }))
        : environmentNotFound(h)
    }
  },
  select: teamStep,
  model: teamStep,
  details: teamStep,
  check: teamStep,
  request: {
    handler (request, h) {
      const environment = defaultTeamEnvironment()

      return environment
        ? movedTo(
          h,
          `${addModelProgressUrl(
            request.params.team,
            environment,
            request.params.id
          )}${request.url.search}`
        )
        : environmentNotFound(h)
    }
  }
}

export {
  connectMovedAddresses
}
