import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient } from '../../common/helpers/api-client.js'
import {
  environmentPageUrl,
  environmentSetUpUrl
} from '../../common/helpers/environment-names.js'
import { setUpApplicationsUrl } from '../environments/set-up-applications.js'
import { addModelUrl } from './add-model-urls.js'
import { hasCompletedTeamJourney } from './team-journey.js'
import {
  alreadyHasSentence,
  buildModelCheckboxes,
  couldNotBeSetUpSentence,
  joinNames,
  nothingOnOfferSentence,
  notInRegionsSentence,
  pickableSlugs
} from './team-model-choices.js'

const MODEL_HEADING = 'Which models do you need?'
const DETAILS_HEADING = 'What will your team use it for? (optional)'
const CHECK_ANSWERS_TITLE = 'Check your answers'

const MODELS = ''
const DETAILS = 'details'
const CHECK = 'check'

function errorTitle (heading, problem) {
  return `${problem.errorSummary ? 'Error: ' : ''}${heading}`
}

// Back to the models question: what a lost or stale journey starts again from.
function redirectToModels (h, { team, environment }) {
  return h
    .redirect(addModelUrl(team.slug, environment, MODELS))
    .code(statusCodes.seeOther)
    .takeover()
}

/**
 * Whether the question about CDP services was asked and not yet answered:
 * none ticked is an answer (an empty list), no answer at all is not.
 * @param {object} journey
 * @returns {boolean}
 */
function servicesUnanswered (journey) {
  return Boolean(
    journey.federationsOffered && !Array.isArray(journey.federateServices)
  )
}

// Back to the question about CDP services, which the check page cannot be
// reached without.
function redirectToServices (h, { team, environment }) {
  return h
    .redirect(setUpApplicationsUrl(team.slug, environment))
    .code(statusCodes.seeOther)
}

// No environment is configured for teams to add models to, so there is nothing
// to answer: say so rather than lose the person.
function environmentUnavailableView (h) {
  return h
    .view('error/index', {
      pageTitle: 'No environment is available yet',
      heading: 'No environment is available yet',
      message:
        'Models cannot be set up for a team in any environment yet. ' +
        'Try again later.',
      actionHref: '/models',
      actionText: 'Browse models'
    })
    .code(statusCodes.serviceUnavailable)
}

// The check page is where a changed answer returns to, once every answer is
// there; before that, the step before.
function backOrCheck (context, change, before) {
  return change && hasCompletedTeamJourney(context.journey)
    ? addModelUrl(context.team.slug, context.environment, CHECK)
    : before
}

function modelStepView (
  h,
  { context, choices, selected, change, problem = {} }
) {
  const { team, environment, environmentName } = context
  const pickable = pickableSlugs(choices)
  const nothingToAdd = pickable.length === 0
  const hasEveryModel =
    choices.models.length > 0 &&
    choices.models.every(({ slug }) => choices.has.has(slug))
  const couldNotBeSetUpText = couldNotBeSetUpSentence(choices.failedNames)

  return h.view('connect/team/model', {
    pageTitle: errorTitle(MODEL_HEADING, problem),
    heading: MODEL_HEADING,
    team,
    caption: environmentName,
    backLink: backOrCheck(
      context,
      change,
      environmentPageUrl(team.slug, environment)
    ),
    modelItems: buildModelCheckboxes(choices, selected),
    // Nothing to choose: no checkboxes and no button. It says the environment
    // has every model only when there are models on offer and it has them all;
    // otherwise it says what it has, what could not be set up, or that
    // nothing else is on offer, so the page is never only a link.
    nothingToAdd,
    hasEveryModel,
    alreadyHasText: alreadyHasSentence(environmentName, choices.heldNames),
    couldNotBeSetUpText,
    nothingOnOfferText:
      nothingToAdd && !hasEveryModel && !couldNotBeSetUpText
        ? nothingOnOfferSentence(environmentName, choices.heldNames.length > 0)
        : null,
    environmentUrl: environmentPageUrl(team.slug, environment),
    notInRegionsText: notInRegionsSentence(choices.notInRegionsNames),
    errorSummary: problem.errorSummary ?? null,
    fieldErrors: problem.fieldErrors ?? {}
  })
}

function detailsView (h, { context, change, values, problem = {} }) {
  const { team, environment, environmentName } = context

  return h.view('connect/team/details', {
    pageTitle: errorTitle(DETAILS_HEADING, problem),
    heading: DETAILS_HEADING,
    team,
    caption: environmentName,
    backLink: backOrCheck(
      context,
      change,
      addModelUrl(team.slug, environment, MODELS)
    ),
    values,
    environmentName,
    errorSummary: problem.errorSummary ?? null,
    fieldErrors: problem.fieldErrors ?? {}
  })
}

// The page before the check page: the question about CDP services when one
// was asked, the page that set the environment up (which skips the rest), or
// the purpose question.
function checkBackLink ({ team, environment, journey }) {
  if (journey.federationsOffered) {
    return setUpApplicationsUrl(team.slug, environment)
  }

  return journey.setUp
    ? environmentSetUpUrl(team.slug, environment)
    : addModelUrl(team.slug, environment, DETAILS)
}

async function checkAnswersView (request, h, context, problem = {}) {
  const { team, environment, environmentName, journey } = context
  const models = await Promise.all(
    journey.modelSlugs.map((slug) =>
      apiClient(request).get(`/v1/models/${encodeURIComponent(slug)}`)
    )
  )

  return h.view('connect/team/check', {
    pageTitle: CHECK_ANSWERS_TITLE,
    heading: CHECK_ANSWERS_TITLE,
    team,
    backLink: checkBackLink(context),
    teamName: team.name,
    modelsChangeUrl: journey.setUp
      ? environmentSetUpUrl(team.slug, environment)
      : addModelUrl(team.slug, environment, MODELS, { change: true }),
    purposeChangeUrl: addModelUrl(team.slug, environment, DETAILS, {
      change: true
    }),
    modelNames: joinNames(models.map(({ displayName }) => displayName)),
    models,
    purpose: journey.purpose,
    environmentName,
    connectServices: journey.federationsOffered
      ? (journey.federateServices ?? []).map(({ service }) => service)
      : null,
    connectChangeUrl: setUpApplicationsUrl(team.slug, environment),
    errorMessage: problem.errorMessage ?? null,
    existingRequestUrl: problem.existingRequestUrl ?? null
  })
}

export {
  redirectToModels,
  servicesUnanswered,
  redirectToServices,
  environmentUnavailableView,
  modelStepView,
  detailsView,
  checkAnswersView
}
