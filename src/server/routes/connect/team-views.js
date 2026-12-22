import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient } from '../../common/helpers/api-client.js'
import {
  defaultTeamEnvironment,
  environmentName,
  environmentSetUpUrl
} from '../../common/helpers/environment-names.js'
import { setUpApplicationsUrl } from '../environments/set-up-applications.js'
import { buildTeamItems } from './team-choices.js'
import { hasCompletedTeamJourney, stepUrl } from './team-journey.js'
import {
  buildModelCheckboxes,
  joinNames,
  notInRegionsSentence
} from './team-model-choices.js'

const SELECT_URL = '/connect/team/select'
const MODEL_URL = '/connect/team/model'
const DETAILS_URL = '/connect/team/details'
const CHECK_URL = '/connect/team/check'
const NEW_TEAM_URL = `/teams/new?returnTo=${encodeURIComponent(SELECT_URL)}`

const SELECT_HEADING = 'Which team is this for?'
const MODEL_HEADING = 'Which models does your team need?'
const DETAILS_HEADING = 'What will your team use it for? (optional)'
const CHECK_ANSWERS_TITLE = 'Check your answers'

function redirectToStart (h) {
  return h.redirect('/models').takeover()
}

/**
 * Whether the question about CDP services was asked and not yet answered:
 * none ticked is an answer (an empty list), no answer at all is not.
 * @param {object} pendingAccess
 * @returns {boolean}
 */
function servicesUnanswered (pendingAccess) {
  return Boolean(
    pendingAccess.federationsOffered &&
    !Array.isArray(pendingAccess.federateServices)
  )
}

// Back to the question about CDP services, which the check page cannot be
// reached without.
function redirectToServices (h, pendingAccess) {
  return h
    .redirect(
      setUpApplicationsUrl(pendingAccess.teamSlug, pendingAccess.environment)
    )
    .code(statusCodes.seeOther)
}

// No environment is configured for teams to deploy to, so there is nothing
// to state or save on the details step: say so rather than lose the journey.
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

// The previous step of the journey, or the check page for a step opened from
// "Change" there. The model step is skipped when one model came from its
// page, so the details step goes back past it. A journey started from the
// Environments section has its team chosen, so its first step goes back to the
// page it came from instead of a team step.
function firstStepBack (pendingAccess) {
  return pendingAccess.origin ?? SELECT_URL
}

const BACK_LINKS = {
  select: (pendingAccess) =>
    pendingAccess.modelSlug ? `/models/${pendingAccess.modelSlug}` : '/models',
  model: firstStepBack,
  details: (pendingAccess) =>
    pendingAccess.modelStepSkipped ? firstStepBack(pendingAccess) : MODEL_URL
}

// The page before the check page: the question about CDP services when one
// was asked, the details step, or for models set up in another environment,
// that environment's own page, which skips the rest. A deploy started from the
// Environments section has the details step, whatever the environment, as it
// was never set up from another one.
function checkBackLink (pendingAccess) {
  if (pendingAccess.federationsOffered) {
    return setUpApplicationsUrl(
      pendingAccess.teamSlug,
      pendingAccess.environment
    )
  }

  return !pendingAccess.origin &&
    pendingAccess.environment &&
    pendingAccess.environment !== defaultTeamEnvironment()
    ? environmentSetUpUrl(pendingAccess.teamSlug, pendingAccess.environment)
    : DETAILS_URL
}

function backHref (step, pendingAccess, change) {
  // The check page only takes a person back once every answer is there: after
  // changing the team the models are asked for again.
  return change && hasCompletedTeamJourney(pendingAccess)
    ? CHECK_URL
    : BACK_LINKS[step](pendingAccess)
}

// The team the journey is for, as the layout shows it (its team bar).
function teamOf (pendingAccess) {
  return { slug: pendingAccess.teamSlug, name: pendingAccess.teamName }
}

// A form of a step posts back to its own address, `?change=check` included.
function selectView (h, { teams, pendingAccess, change, problem = {} }) {
  return h.view('connect/team/select', {
    pageTitle: `${problem.errorSummary ? 'Error: ' : ''}${SELECT_HEADING}`,
    heading: SELECT_HEADING,
    backLink: backHref('select', pendingAccess, change),
    teamItems: buildTeamItems(teams, pendingAccess.teamSlug),
    errorSummary: problem.errorSummary ?? null,
    fieldErrors: problem.fieldErrors ?? {}
  })
}

function modelStepView (
  h,
  { choices, selected, pendingAccess, change, problem = {} }
) {
  return h.view('connect/team/model', {
    pageTitle: `${problem.errorSummary ? 'Error: ' : ''}${MODEL_HEADING}`,
    heading: MODEL_HEADING,
    team: teamOf(pendingAccess),
    teamName: pendingAccess.teamName,
    backLink: backHref('model', pendingAccess, change),
    modelItems: buildModelCheckboxes(choices, selected),
    notInRegionsText: notInRegionsSentence(choices.notInRegionsNames),
    errorSummary: problem.errorSummary ?? null,
    fieldErrors: problem.fieldErrors ?? {}
  })
}

function detailsView (h, { pendingAccess, change, values, problem = {} }) {
  return h.view('connect/team/details', {
    pageTitle: `${problem.errorSummary ? 'Error: ' : ''}${DETAILS_HEADING}`,
    heading: DETAILS_HEADING,
    team: teamOf(pendingAccess),
    teamName: pendingAccess.teamName,
    backLink: backHref('details', pendingAccess, change),
    values,
    environmentName: environmentName(
      pendingAccess.environment ?? defaultTeamEnvironment()
    ),
    errorSummary: problem.errorSummary ?? null,
    fieldErrors: problem.fieldErrors ?? {}
  })
}

async function checkAnswersView (request, h, pendingAccess, problem = {}) {
  const models = await Promise.all(
    pendingAccess.modelSlugs.map((slug) =>
      apiClient(request).get(`/v1/models/${slug}`)
    )
  )

  return h.view('connect/team/check', {
    pageTitle: CHECK_ANSWERS_TITLE,
    heading: CHECK_ANSWERS_TITLE,
    team: teamOf(pendingAccess),
    teamName: pendingAccess.teamName,
    backLink: checkBackLink(pendingAccess),
    teamChangeUrl: pendingAccess.origin ? null : stepUrl(SELECT_URL, true),
    modelsChangeUrl: stepUrl(MODEL_URL, true),
    purposeChangeUrl: stepUrl(DETAILS_URL, true),
    modelNames: joinNames(models.map(({ displayName }) => displayName)),
    models,
    purpose: pendingAccess.purpose,
    environmentName: environmentName(pendingAccess.environment),
    federateServices: pendingAccess.federationsOffered
      ? (pendingAccess.federateServices ?? []).map(({ service }) => service)
      : null,
    federateChangeUrl: setUpApplicationsUrl(
      pendingAccess.teamSlug,
      pendingAccess.environment
    ),
    errorMessage: problem.errorMessage ?? null,
    existingRequestUrl: problem.existingRequestUrl ?? null
  })
}

export {
  SELECT_URL,
  MODEL_URL,
  DETAILS_URL,
  CHECK_URL,
  NEW_TEAM_URL,
  redirectToStart,
  servicesUnanswered,
  redirectToServices,
  environmentUnavailableView,
  selectView,
  modelStepView,
  detailsView,
  checkAnswersView
}
