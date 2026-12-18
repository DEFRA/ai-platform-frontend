import Joi from 'joi'

import {
  clearPendingAccess,
  getPendingAccess,
  getSessionUser
} from '../../common/helpers/session.js'

// "Change" on the check page opens a step with `?change=check`; the step's
// form posts back to that address, so it returns to the check page.
const CHANGE_FROM_CHECK = 'check'

const changeQuerySchema = Joi.object({
  change: Joi.string().valid(CHANGE_FROM_CHECK).optional()
}).unknown(true)

// The models question also takes the model a person came from on its page.
const modelQuerySchema = changeQuerySchema.keys({
  model: Joi.string()
    .pattern(/^[a-z0-9-]+$/)
    .optional()
})

/**
 * Whether the step was opened from "Change" on the check page.
 * @param {import('@hapi/hapi').Request} request
 * @returns {boolean}
 */
function isChange (request) {
  return request.query.change === CHANGE_FROM_CHECK
}

/**
 * The team journey the signed-in person is part of, or undefined. A journey
 * is stamped with its person when they answer its first question; one stamped
 * for anyone else is dropped, so what one person left in a session never
 * reaches the next person to use it.
 * @param {import('@hapi/hapi').Request} request
 * @returns {object | undefined}
 */
function teamJourneyOf (request) {
  const pendingAccess = getPendingAccess(request)

  if (
    pendingAccess?.userId &&
    pendingAccess.userId !== getSessionUser(request)?.id
  ) {
    clearPendingAccess(request)

    return undefined
  }

  return pendingAccess
}

/**
 * The journey this person has under way for the team and environment in the
 * address, or undefined. The address says where a journey is; the session
 * holds only the answers, and answers given for another team or another
 * environment are not these ones.
 * @param {import('@hapi/hapi').Request} request
 * @param {{slug: string}} team
 * @param {string} environment - The environment code.
 * @returns {object | undefined}
 */
function journeyFor (request, team, environment) {
  const journey = teamJourneyOf(request)

  return journey?.accessType === 'team' &&
    journey.teamSlug === team.slug &&
    journey.environment === environment
    ? journey
    : undefined
}

/**
 * The team journey needs at least one chosen model.
 * @param {object | undefined} journey
 * @returns {boolean}
 */
function hasTeamJourneyState (journey) {
  return Boolean(journey?.modelSlugs?.length)
}

/**
 * A journey ready to confirm: it has its answers, and the key that makes
 * confirming them idempotent.
 * @param {object | undefined} journey
 * @returns {boolean}
 */
function hasCompletedTeamJourney (journey) {
  return Boolean(hasTeamJourneyState(journey) && journey.requestKey)
}

/**
 * The models to tick when the models question opens: the ones already chosen
 * in this journey, else the one the person came from on a model's page.
 * @param {object | undefined} journey
 * @param {string | undefined} model - The model from the address.
 * @returns {string[]}
 */
function selectedModelSlugs (journey, model) {
  if (journey?.modelSlugs?.length) {
    return journey.modelSlugs
  }

  return model ? [model] : []
}

export {
  changeQuerySchema,
  modelQuerySchema,
  isChange,
  teamJourneyOf,
  journeyFor,
  hasTeamJourneyState,
  hasCompletedTeamJourney,
  selectedModelSlugs
}
