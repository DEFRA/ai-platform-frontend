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
import { seeOther } from '../../common/helpers/redirects.js'
import {
  clearPendingAccess,
  getSessionUser,
  setPendingAccess,
  setRequestedDeployments
} from '../../common/helpers/session.js'
import { isTeamDisabledError } from '../../common/helpers/team-lock.js'
import { federateAfterRequest } from '../environments/federation-follow-up.js'
import { addModelProgressUrl, addModelUrl } from './add-model-urls.js'
import {
  hasCompletedTeamJourney,
  hasTeamJourneyState,
  isChange,
  modelQuerySchema,
  changeQuerySchema,
  selectedModelSlugs
} from './team-journey.js'
import { loadChoicesFor, loadJourneyContext } from './team-loaders.js'
import { pickableSlugs, unavailableSlugs } from './team-model-choices.js'
import { detailsSchema, selectModelsSchema } from './team-schemas.js'
import {
  checkAnswersView,
  detailsView,
  modelStepView,
  redirectToModels,
  redirectToServices,
  servicesUnanswered
} from './team-views.js'

const DETAILS = 'details'
const CHECK = 'check'

function errorMessageForCode (error) {
  if (error.code === 'deployment-exists') {
    return 'Your team already has one of these models.'
  }

  if (error.code === 'model-not-eligible') {
    return 'One of these models is not available for your team.'
  }

  if (error.code === 'model-not-granted') {
    return 'Your team does not have access to one of these models.'
  }

  if (error.code === 'environment-not-available') {
    return 'This environment is not available yet.'
  }

  return error.message
}

function problemOf (error) {
  return {
    errorSummary: buildErrorSummary(error),
    fieldErrors: buildFieldErrors(error)
  }
}

// The address of a step, in the team and environment of the page.
function stepUrl (context, step, options) {
  return addModelUrl(context.team.slug, context.environment, step, options)
}

// Asks for the models, then for the CDP services confirmed with them, and ends
// the journey. Returns the id of the first deployment, whose page follows it.
async function requestModels (request, { team, environment, journey }) {
  const { modelSlugs, purpose, requestKey } = journey
  const { deployments } = await apiClient(request).post(
    `/v1/teams/${encodeURIComponent(team.slug)}/deployments`,
    // The purpose is not stored: the backend only lets the mock
    // orchestrator read a marker in it.
    { modelSlugs, environment, ...(purpose && { purpose }) },
    { idempotencyKey: requestKey }
  )
  const ids = deployments.map(({ _id }) => _id)

  // Made: the journey is over, and its answers must not seed the next.
  setRequestedDeployments(request, { teamSlug: team.slug, ids })

  // The CDP services confirmed for the environment just requested
  // (choice B) are asked for as that environment's own changes, after
  // the request. A refusal is said on the page that follows; it never
  // undoes the request. It goes with the request it belongs to, so
  // only that request's page shows it, whether it is waiting, ready
  // or failed.
  const { notification: followUp, unresolved } = await federateAfterRequest(
    request,
    {
      teamSlug: team.slug,
      environment,
      services: journey.federateServices ?? []
    }
  )

  if (followUp) {
    setRequestedDeployments(request, {
      teamSlug: team.slug,
      ids,
      followUp
    })
  }

  // An add whose outcome is not known may be queued already: the
  // answers and the keys stay, so asking again from the check page
  // is the same request, replayed, not a second one. They go once
  // every outcome is known, or when another journey starts.
  if (!unresolved) {
    clearPendingAccess(request)
  }

  return deployments[0]._id
}

/**
 * The questions of adding a model to a team in one environment, one to a page:
 * which models, what the team will use them for, then the answers to check.
 * The team and the environment are in the address, checked on every request;
 * the answers wait in the session, for that team and environment only.
 */
const teamConnectController = {
  selectModels: {
    get: {
      options: { validate: { query: modelQuerySchema } },
      async handler (request, h) {
        const context = await loadJourneyContext(request, h)

        if (context.page) {
          return context.page
        }

        // The catalogue always names the model it came from: that is a fresh
        // entry, not a return to a draft under way, so an abandoned draft for
        // the same team and environment must not tick its old models instead.
        if (request.query.model && !isChange(request)) {
          clearPendingAccess(request)
          context.journey = undefined
        }

        return modelStepView(h, {
          context,
          choices: await loadChoicesFor(request, context),
          selected: selectedModelSlugs(context.journey, request.query.model),
          change: isChange(request)
        })
      }
    },
    post: {
      options: {
        ext: limitsExt,
        validate: {
          query: modelQuerySchema,
          payload: validateWithLimits(selectModelsSchema),
          failAction: async (request, h, error) => {
            const context = await loadJourneyContext(request, h)

            if (context.page) {
              return context.page.takeover()
            }

            return modelStepView(h, {
              context,
              choices: await loadChoicesFor(request, context),
              selected: [request.payload?.modelSlugs ?? []].flat(),
              change: isChange(request),
              problem: problemOf(error)
            })
              .code(statusCodes.badRequest)
              .takeover()
          }
        }
      },
      async handler (request, h) {
        const context = await loadJourneyContext(request, h)

        if (context.page) {
          return context.page
        }

        const { modelSlugs } = request.payload
        const choices = await loadChoicesFor(request, context)
        const change = isChange(request)

        // The form only posts what it offered; anything else is a stale page
        // (a model the team has since been given) or a forged request.
        if (unavailableSlugs(choices, modelSlugs).length > 0) {
          // Nothing left to pick (the last model went since the page was
          // opened) leaves no field for the error to point at.
          const problem =
            pickableSlugs(choices).length === 0
              ? { errorSummary: [{ text: 'There is nothing left to add' }] }
              : {
                  errorSummary: [
                    { text: 'Select models', href: '#modelSlugs' }
                  ],
                  fieldErrors: { modelSlugs: { text: 'Select models' } }
                }

          return modelStepView(h, {
            context,
            choices,
            selected: modelSlugs,
            change,
            problem
          }).code(statusCodes.badRequest)
        }

        // From the check page the answers are already complete, so the new
        // models need only a fresh key: a changed answer makes a new request.
        const { team, environment, journey } = context

        // Set-up (environments/set-up-controller.js) hands a draft to this
        // journey only at its check page, so one still carrying its `setUp`
        // state here is an abandoned hand-off, not this entry's own draft: a
        // standalone add-model entry must not inherit its services.
        const carriedForward = journey?.setUp ? undefined : journey

        setPendingAccess(request, {
          ...carriedForward,
          accessType: 'team',
          teamSlug: team.slug,
          teamName: team.name,
          environment,
          userId: getSessionUser(request).id,
          modelSlugs,
          ...(change && { requestKey: randomUUID() })
        })

        return seeOther(
          h,
          change ? stepUrl(context, CHECK) : stepUrl(context, DETAILS)
        )
      }
    }
  },

  details: {
    get: {
      options: { ext: limitsExt, validate: { query: changeQuerySchema } },
      async handler (request, h) {
        const context = await loadJourneyContext(request, h)

        if (context.page) {
          return context.page
        }

        if (!hasTeamJourneyState(context.journey)) {
          return redirectToModels(h, context)
        }

        return detailsView(h, {
          context,
          change: isChange(request),
          values: { purpose: context.journey.purpose ?? '' }
        })
      }
    },
    post: {
      options: {
        ext: limitsExt,
        validate: {
          query: changeQuerySchema,
          payload: validateWithLimits(detailsSchema),
          failAction: async (request, h, error) => {
            const context = await loadJourneyContext(request, h)

            if (context.page) {
              return context.page.takeover()
            }

            return (
              hasTeamJourneyState(context.journey)
                ? detailsView(h, {
                  context,
                  change: isChange(request),
                  values: request.payload,
                  problem: problemOf(error)
                }).code(statusCodes.badRequest)
                : redirectToModels(h, context)
            ).takeover()
          }
        }
      },
      async handler (request, h) {
        const context = await loadJourneyContext(request, h)

        if (context.page) {
          return context.page
        }

        if (!hasTeamJourneyState(context.journey)) {
          return redirectToModels(h, context)
        }

        // A fresh key for each time the answers are confirmed from here: a
        // double click on "Add model" replays one request, a changed
        // answer makes a new one.
        setPendingAccess(request, {
          ...context.journey,
          purpose: request.payload.purpose ?? '',
          requestKey: randomUUID()
        })

        return seeOther(h, stepUrl(context, CHECK))
      }
    }
  },

  check: {
    get: {
      async handler (request, h) {
        const context = await loadJourneyContext(request, h)

        if (context.page) {
          return context.page
        }

        if (!hasCompletedTeamJourney(context.journey)) {
          return redirectToModels(h, context)
        }

        if (servicesUnanswered(context.journey)) {
          return redirectToServices(h, context)
        }

        return checkAnswersView(request, h, context)
      }
    },
    post: {
      async handler (request, h) {
        const context = await loadJourneyContext(request, h)

        if (context.page) {
          return context.page
        }

        const { team, environment, journey } = context

        if (!hasCompletedTeamJourney(journey)) {
          return redirectToModels(h, context)
        }

        if (servicesUnanswered(journey)) {
          return redirectToServices(h, context)
        }

        try {
          const id = await requestModels(request, context)

          return seeOther(h, addModelProgressUrl(team.slug, environment, id))
        } catch (error) {
          // A disabled team has a page of its own (the error handler's).
          if (error instanceof ApiError && !isTeamDisabledError(error)) {
            const existingRequestUrl =
              error.code === 'deployment-exists' && error.existingId
                ? addModelProgressUrl(team.slug, environment, error.existingId)
                : null

            return (
              await checkAnswersView(request, h, context, {
                errorMessage: errorMessageForCode(error),
                existingRequestUrl
              })
            ).code(error.statusCode)
          }

          throw error
        }
      }
    }
  }
}

export {
  teamConnectController
}
