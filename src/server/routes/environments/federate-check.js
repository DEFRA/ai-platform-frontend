import { randomUUID } from 'node:crypto'

import { statusCodes } from '../../common/constants/status-codes.js'
import {
  environmentName,
  environmentPageUrl
} from '../../common/helpers/environment-names.js'
import {
  addRequestedFederation,
  clearPendingFederation,
  getSessionUser,
  setAccountNotification
} from '../../common/helpers/session.js'
import {
  isCredentialsDisabledError,
  credentialsDisabledPage
} from '../../common/helpers/team-lock.js'
import { isNotFound } from '../teams/team-view.js'
import {
  isUnavailable,
  patchTeamFederation,
  postTeamFederations
} from './environments-api.js'
import { environmentNotFound, errorPage, teamNotFound } from './error-views.js'
import {
  applicationNameOf,
  refusalsBeforeConfirming,
  refusedEnvironmentsView
} from './federate-environments.js'
import {
  HOSTS,
  applicationBody,
  confirmSchema,
  refusalText
} from './federation-answers.js'
import { loadConnectContext } from './federation-context.js'
import {
  KIND,
  STEP,
  asksEnvironments,
  backUrl,
  isAnswered,
  pendingFor,
  savePending
} from './federation-journey.js'
import { connectUrl, connectProgressUrl } from './federation-urls.js'

const CHECK_HEADING = 'Check your answers'
const ENVIRONMENT_NOT_AVAILABLE = 'environment-not-available'

function redirectTo (h, url) {
  return h.redirect(url).code(statusCodes.seeOther)
}

function change ({ team, environment }, step) {
  return connectUrl(team.slug, environment, step, { change: true })
}

// The answers as the check page lists them: where it runs and the application
// (each with Change), then the environment. An addition asks which
// environments only when the team has more than one, so only then does the
// environment have Change; a change lists its environment and the new values.
function answerRows (context, pending) {
  const isAdd = pending.kind === KIND.add
  const rows = []

  if (isAdd) {
    rows.push({
      key: 'Runs on',
      value: pending.host === HOSTS.cdp ? 'CDP' : 'Azure',
      changeUrl: change(context, STEP.where),
      changeId: 'change-host',
      hidden: 'where it runs'
    })
  }

  if (pending.host === HOSTS.cdp) {
    rows.push({
      key: 'Service',
      value: pending.service,
      changeUrl: change(context, STEP.service),
      changeId: 'change-service',
      hidden: 'the service'
    })
  } else {
    rows.push(
      {
        key: 'Principal ID',
        value: pending.principalId,
        changeUrl: change(context, STEP.principalId),
        changeId: 'change-principalId',
        hidden: 'the principal ID'
      },
      {
        key: 'Name',
        value: pending.name,
        changeUrl: change(context, STEP.name),
        changeId: 'change-name',
        hidden: 'the name'
      }
    )
  }

  rows.push(environmentRow(context, pending))

  return rows
}

function environmentRow (context, pending) {
  if (pending.kind !== KIND.add) {
    return {
      key: 'Environment',
      value: environmentName(pending.target.environment)
    }
  }

  const named = pending.environments.map(environmentName)
  const row = {
    key: named.length > 1 ? 'Environments' : 'Environment',
    value: named.join(' and ')
  }

  return asksEnvironments()
    ? {
        ...row,
        changeUrl: change(context, STEP.environments),
        changeId: 'change-environments',
        hidden: 'the environments'
      }
    : row
}

function environmentNames (pending) {
  return pending.environments
    .map((environment) => environmentName(environment))
    .join(' and ')
}

// An addition is the page's answers and a button. A change (an admin's) also
// says what it does to the application.
function checkView (h, { context, pending, errorMessage }) {
  const { team, environment } = context
  const isAdd = pending.kind === KIND.add
  const target = pending.target ?? {}
  const rows = answerRows(context, pending)
  const firstChange = rows.find((row) => row.changeUrl)

  return h.view('environments/federate-check', {
    pageTitle: `${errorMessage ? 'Error: ' : ''}${CHECK_HEADING}`,
    heading: CHECK_HEADING,
    team,
    backLink: backUrl(team, environment, pending, STEP.check),
    rows,
    // The key of the answers shown, posted back with the confirmation.
    key: pending.key,
    errorSummary: errorMessage
      ? [{ text: errorMessage, href: `#${firstChange.changeId}` }]
      : null,
    isAdd,
    nowHeading: isAdd ? null : `Now change ${target.name}`,
    nowText: isAdd
      ? null
      : `This replaces ${target.name}’s connected application in ` +
        `${environmentNames(pending)}. Its client ID and your team’s ` +
        'access stay the same.',
    buttonText: isAdd ? 'Connect' : `Change ${target.name}`
  })
}

// What an environment refused, said where the person can act on it: on the
// environments question when the team is asked it, else on the check page,
// whose Change links reach the application's name.
function refusedView (request, h, { context, pending, refusals }) {
  if (asksEnvironments()) {
    return refusedEnvironmentsView(request, h, {
      team: context.team,
      environment: context.environment,
      pending,
      refusals
    })
  }

  const errorMessage = refusals
    .map(({ environment, code }) =>
      refusalText(code, {
        name: applicationNameOf(pending),
        environmentName: environmentName(environment)
      })
    )
    .join('. ')

  return checkView(h, { context, pending, errorMessage }).code(
    statusCodes.conflict
  )
}

// The request's answers as the backend wants them for a change: a CDP
// application's service, or an Azure one's principal ID and name.
function changeBody (pending) {
  return pending.host === HOSTS.cdp
    ? { service: pending.service }
    : { principalId: pending.principalId, name: pending.name }
}

async function makeRequest (request, { team, pending }) {
  if (pending.kind === KIND.change) {
    return patchTeamFederation(
      request,
      team.slug,
      pending.target,
      changeBody(pending),
      pending.key
    )
  }

  return postTeamFederations(
    request,
    team.slug,
    applicationBody(pending, pending.environments),
    pending.key
  )
}

function changeNotification (pending) {
  const environment = environmentName(pending.target.environment)

  return {
    type: 'success',
    heading: `${pending.target.name} is being changed in ${environment}`,
    message:
      'This usually takes a few minutes. You can follow it under ' +
      'Changes in progress.'
  }
}

// What a request that went through leads to: an addition to the page that
// follows its operations, a change to the environment's page.
function succeeded (request, h, { context, pending, answer }) {
  const { team, environment } = context

  clearPendingFederation(request)

  if (pending.kind === KIND.change) {
    setAccountNotification(request, changeNotification(pending))

    return redirectTo(
      h,
      environmentPageUrl(team.slug, pending.target.environment)
    )
  }

  const id = randomUUID()

  addRequestedFederation(request, id, {
    userId: getSessionUser(request).id,
    teamSlug: team.slug,
    name: applicationNameOf(pending),
    items: answer.federations.map(({ environment: code, operationId }) => ({
      environment: code,
      operationId
    }))
  })

  return redirectTo(h, connectProgressUrl(team.slug, environment, id))
}

function environmentBack ({ team, environment }, pending) {
  const target = pending.target?.environment

  return target
    ? {
        href: environmentPageUrl(team.slug, target),
        text: `Back to ${environmentName(target)}`
      }
    : { href: connectUrl(team.slug, environment), text: 'Start again' }
}

// Refusals that leave the answers to be corrected, said on the check page.
function refusedChange (h, error, { context, pending }) {
  const environmentLabel = environmentName(pending.target.environment)
  const name = applicationNameOf(pending)
  const messages = {
    'federation-unchanged':
      `These are the same as ${pending.target.name} has now. Change ` +
      'them, or go back.',
    'federation-exists': refusalText(error.code, {
      name,
      environmentName: environmentLabel
    }),
    'federation-trusted-elsewhere': refusalText(error.code, {
      name,
      environmentName: environmentLabel
    })
  }

  return checkView(h, {
    context,
    pending,
    errorMessage: messages[error.code]
  }).code(statusCodes.conflict)
}

const CHANGE_REFUSALS = new Set([
  'federation-unchanged',
  'federation-exists',
  'federation-trusted-elsewhere'
])

// A request the backend would not make, in words, or an error page for one the
// person cannot act on. A key the backend has refused as reused is spent, so
// the answers go with it.
async function failed (request, h, error, { context, pending }) {
  if (isNotFound(error)) {
    return error.code === ENVIRONMENT_NOT_AVAILABLE
      ? environmentNotFound(h)
      : teamNotFound(h)
  }

  if (isUnavailable(error)) {
    request.logger.warn({ err: error }, 'Could not connect the application')

    return checkView(h, {
      context,
      pending,
      errorMessage:
        'We could not make this change just now. Check your answers ' +
        'and try again.'
    }).code(statusCodes.serviceUnavailable)
  }

  if (error.code === 'federation-refused' && error.environments?.length) {
    return refusedView(request, h, {
      context,
      pending,
      refusals: error.environments
    })
  }

  if (pending.kind === KIND.change && CHANGE_REFUSALS.has(error.code)) {
    return refusedChange(h, error, { context, pending })
  }

  return otherRefusal(request, h, error, { context, pending })
}

function otherRefusal (request, h, error, { context, pending }) {
  const back = environmentBack(context, pending)

  if (isCredentialsDisabledError(error)) {
    return credentialsDisabledPage(h, back)
  }

  if (error.code === 'idempotency-key-reused') {
    clearPendingFederation(request)

    return errorPage(h, {
      status: statusCodes.conflict,
      heading: 'Check your answers again',
      message:
        'Something changed since you checked these answers. Check ' +
        'your answers again.',
      back: {
        href: connectUrl(context.team.slug, context.environment),
        text: 'Start again'
      }
    })
  }

  const pages = {
    'admin-required': {
      status: statusCodes.forbidden,
      heading: 'You cannot change this application',
      message: 'Only a team admin can change or remove an application.'
    },
    'federation-in-progress': {
      status: statusCodes.conflict,
      heading: 'This application is still changing',
      message:
        'It is being set up or removed. Wait for that to finish, ' +
        'then try again.'
    },
    'environment-not-set-up': {
      status: statusCodes.conflict,
      heading: 'This environment is not set up yet',
      message:
        'Add a model in the environment first, so it has a ' +
        'registration to add the application to.'
    }
  }

  if (pages[error.code]) {
    return errorPage(h, { ...pages[error.code], back })
  }

  throw error
}

/**
 * The last page of the connect journey: the answers to check, then one
 * request for them. An addition makes one operation for each environment
 * chosen; a change (an admin's) makes one. The key shown with the answers is
 * posted back, so a second window cannot confirm what this one did not show.
 */
const federateCheck = {
  get: {
    async handler (request, h) {
      const context = await loadConnectContext(request, h)

      if (context.page) {
        return context.page
      }

      const { team, environment } = context
      const pending = pendingFor(request, team.slug)

      if (!isAnswered(pending)) {
        return redirectTo(h, connectUrl(team.slug, environment))
      }

      // The environments were chosen before the application was named, so
      // what any of them would refuse is said now, before confirming, unless
      // this confirmation was already tried: the backend may have made it, and
      // confirming again replays it.
      const refusals =
        pending.kind === KIND.add && !pending.attempted
          ? await refusalsBeforeConfirming(request, team, pending)
          : []

      return refusals.length > 0
        ? refusedView(request, h, { context, pending, refusals })
        : checkView(h, { context, pending })
    }
  },
  post: {
    options: {
      validate: {
        payload: confirmSchema,
        // A key that is not text (a forged or repeated field) gets the check
        // page again, with the answers now held and their key, and no request.
        async failAction (request, h) {
          const context = await loadConnectContext(request, h)

          if (context.page) {
            return context.page.takeover()
          }

          const pending = pendingFor(request, context.team.slug)

          return (
            isAnswered(pending)
              ? checkView(h, {
                context,
                pending,
                errorMessage:
                    'We could not read your answers. Check the ' +
                    'answers shown, then try again.'
              }).code(statusCodes.badRequest)
              : redirectTo(
                h,
                connectUrl(context.team.slug, context.environment)
              )
          ).takeover()
        }
      }
    },
    async handler (request, h) {
      const context = await loadConnectContext(request, h)

      if (context.page) {
        return context.page
      }

      const { team, environment } = context
      const pending = pendingFor(request, team.slug)

      if (!isAnswered(pending)) {
        return redirectTo(h, connectUrl(team.slug, environment))
      }

      // The answers are shared by every window of the session, so what is
      // confirmed is what this page showed, not whatever was answered last.
      if (request.payload.key !== pending.key) {
        return checkView(h, {
          context,
          pending,
          errorMessage:
            'Your answers changed in another window. Check the ' +
            'answers shown now, then try again.'
        }).code(statusCodes.conflict)
      }

      try {
        // A confirmation that cannot be answered (a timeout) may have been
        // made: it is remembered, so opening the check again does not refuse
        // what it did, and confirming again replays it with its key.
        savePending(request, team.slug, { attempted: true })

        const answer = await makeRequest(request, { team, pending })

        return succeeded(request, h, { context, pending, answer })
      } catch (error) {
        if (!isUnavailable(error)) {
          savePending(request, team.slug, { attempted: false })
        }

        return failed(request, h, error, { context, pending })
      }
    }
  }
}

export {
  federateCheck
}
