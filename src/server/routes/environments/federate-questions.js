import { statusCodes } from '../../common/constants/status-codes.js'
import { environmentName } from '../../common/helpers/environment-names.js'
import {
  buildErrorSummary,
  buildFieldErrors
} from '../../common/helpers/govuk-errors.js'
import { changeQuerySchema, isChange } from '../connect/team-journey.js'
import { blockedPage } from './federate-environments.js'
import {
  HOSTS,
  hostSchema,
  nameSchema,
  principalIdSchema,
  serviceSchema
} from './federation-answers.js'
import { loadConnectContext } from './federation-context.js'
import {
  KIND,
  STEP,
  asksEnvironments,
  backUrl,
  isAnswered,
  pendingFor,
  savePending,
  startPending,
  stepAfter
} from './federation-journey.js'
import { connectUrl } from './federation-urls.js'

const querySchema = { query: changeQuerySchema }
const WHERE_HEADING = 'Where will your code run?'

// The questions that take one piece of text, each for one host.
const TEXT_STEPS = {
  [STEP.service]: {
    field: 'service',
    host: HOSTS.cdp,
    schema: serviceSchema,
    heading: 'What is your CDP service called?',
    hint: 'As it appears in the CDP portal, for example flood-risk-api.',
    inputClass: 'govuk-input--width-20'
  },
  [STEP.principalId]: {
    field: 'principalId',
    host: HOSTS.azure,
    schema: principalIdSchema,
    heading: 'What is the managed identity’s principal ID?',
    hint:
      'The principal ID of a user-assigned managed identity in the ' +
      'Defra tenant, like 00000000-0000-0000-0000-000000000000. A ' +
      'system-assigned identity cannot be used.',
    inputClass: 'govuk-!-width-full'
  },
  [STEP.name]: {
    field: 'name',
    host: HOSTS.azure,
    schema: nameSchema,
    heading: 'What do you want to call this application?',
    hint:
      'Lower-case letters, numbers and hyphens, up to 63 characters. ' +
      'For example, flood-reports.',
    inputClass: 'govuk-!-width-full'
  }
}

function redirectTo (h, url) {
  return h.redirect(url).code(statusCodes.seeOther)
}

// Where the person goes after answering: back to the check page when they came
// from it and every answer is there, else on to the next question.
function nextUrl (request, context, pending, step) {
  const next =
    isChange(request) && isAnswered(pending)
      ? STEP.check
      : stepAfter(pending, step)

  return connectUrl(context.team.slug, context.environment, next)
}

// A page's Back link: the check page when the question was opened from it.
function backLinkOf (request, context, pending, step) {
  const { team, environment } = context

  return isChange(request) && isAnswered(pending)
    ? connectUrl(team.slug, environment, STEP.check)
    : backUrl(team, environment, pending, step)
}

// What a page is for: the environment an application is connected to, or for a
// change, the application and where it is.
function captionOf (context, pending) {
  if (pending?.kind !== KIND.change) {
    return context.environmentName
  }

  const { target } = pending

  return (
    `${context.team.name} · ${target.name} in ` +
    `${environmentName(target.environment)}`
  )
}

function whereView (h, { request, context, pending, problem }) {
  const journey = pending ?? { kind: KIND.add, start: context.environment }

  return h.view('environments/federate-where', {
    pageTitle: `${problem ? 'Error: ' : ''}${WHERE_HEADING}`,
    heading: WHERE_HEADING,
    team: context.team,
    caption: context.environmentName,
    backLink: backLinkOf(request, context, journey, STEP.where),
    host: problem ? undefined : pending?.host,
    errorSummary: problem?.errorSummary ?? null,
    fieldErrors: problem?.fieldErrors ?? {}
  })
}

function textView (h, { request, context, pending, step, problem }) {
  const { field, heading, hint, inputClass } = TEXT_STEPS[step]

  return h.view('environments/federate-text', {
    pageTitle: `${problem ? 'Error: ' : ''}${heading}`,
    heading,
    hint,
    inputClass,
    field,
    team: context.team,
    caption: captionOf(context, pending),
    backLink: backLinkOf(request, context, pending, step),
    value: problem?.values?.[field] ?? pending[field] ?? '',
    errorSummary: problem?.errorSummary ?? null,
    fieldError: problem?.fieldErrors?.[field] ?? null
  })
}

function problemOf (request, error) {
  return {
    values: request.payload,
    errorSummary: buildErrorSummary(error),
    fieldErrors: buildFieldErrors(error)
  }
}

// A question that is for the other host (or has no journey under way) is not
// this person's to answer yet: they start, or go on, from where it runs.
function misplaced (h, context, pending, step) {
  const { host } = TEXT_STEPS[step]
  const fits = pending && (!host || pending.host === host)

  return fits
    ? null
    : redirectTo(h, connectUrl(context.team.slug, context.environment))
}

function textStep (step) {
  const { field, schema } = TEXT_STEPS[step]

  return {
    get: {
      options: { validate: querySchema },
      async handler (request, h) {
        const context = await loadConnectContext(request, h)

        if (context.page) {
          return context.page
        }

        const pending = pendingFor(request, context.team.slug)

        return (
          misplaced(h, context, pending, step) ??
          textView(h, { request, context, pending, step })
        )
      }
    },
    post: {
      options: {
        validate: {
          ...querySchema,
          payload: schema,
          async failAction (request, h, error) {
            const context = await loadConnectContext(request, h)

            if (context.page) {
              return context.page.takeover()
            }

            const pending = pendingFor(request, context.team.slug)
            const away = misplaced(h, context, pending, step)

            return (
              away ??
              textView(h, {
                request,
                context,
                pending,
                step,
                problem: problemOf(request, error)
              }).code(statusCodes.badRequest)
            ).takeover()
          }
        }
      },
      async handler (request, h) {
        const context = await loadConnectContext(request, h)

        if (context.page) {
          return context.page
        }

        const { team } = context
        const away = misplaced(h, context, pendingFor(request, team.slug), step)

        if (away) {
          return away
        }

        const saved = savePending(request, team.slug, {
          [field]: request.payload[field]
        })

        return redirectTo(h, nextUrl(request, context, saved, step))
      }
    }
  }
}

// The first question: where the application runs. The same answer again goes
// on with what was answered; another answer starts the questions of that host.
// With one environment to connect to, it is the answer to the question about
// environments, which is then not asked.
const where = {
  get: {
    options: { validate: querySchema },
    async handler (request, h) {
      const context = await loadConnectContext(request, h)

      if (context.page) {
        return context.page
      }

      const known = pendingFor(request, context.team.slug)
      const pending = known?.kind === KIND.add ? known : undefined

      return whereView(h, { request, context, pending })
    }
  },
  post: {
    options: {
      validate: {
        ...querySchema,
        payload: hostSchema,
        async failAction (request, h, error) {
          const context = await loadConnectContext(request, h)

          if (context.page) {
            return context.page.takeover()
          }

          return whereView(h, {
            request,
            context,
            pending: pendingFor(request, context.team.slug),
            problem: problemOf(request, error)
          })
            .code(statusCodes.badRequest)
            .takeover()
        }
      }
    },
    async handler (request, h) {
      const context = await loadConnectContext(request, h)

      if (context.page) {
        return context.page
      }

      const { team, environment } = context
      const { host } = request.payload
      const known = pendingFor(request, team.slug)
      const same = known?.kind === KIND.add && known.host === host
      const only = asksEnvironments() ? {} : { environments: [environment] }
      const pending = same
        ? savePending(request, team.slug, { start: environment, ...only })
        : startPending(request, team.slug, {
          kind: KIND.add,
          host,
          start: environment,
          ...only
        })

      // The one environment is not asked about, but it must be able to take the
      // application: if it cannot, the page says so now.
      const blocked =
        !asksEnvironments() &&
        (await blockedPage(request, h, { ...context, pending }))

      return (
        blocked || redirectTo(h, nextUrl(request, context, pending, STEP.where))
      )
    }
  }
}

/**
 * The questions of the connect journey that take an answer of one kind: where
 * the application runs, then its CDP service, or its Azure managed identity's
 * principal ID and its name. Any member of the team can connect an
 * application.
 */
const federateQuestions = {
  where,
  service: textStep(STEP.service),
  principalId: textStep(STEP.principalId),
  name: textStep(STEP.name)
}

export {
  federateQuestions
}
