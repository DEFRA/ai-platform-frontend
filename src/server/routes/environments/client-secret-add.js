import Joi from 'joi'
import { randomUUID } from 'node:crypto'

import { statusCodes } from '../../common/constants/status-codes.js'
import {
  environmentFromSlug,
  environmentPageUrl
} from '../../common/helpers/environment-names.js'
import { seeOther } from '../../common/helpers/redirects.js'
import {
  clearPendingClientSecret,
  getPendingClientSecret,
  setAccountNotification,
  setPendingClientSecret
} from '../../common/helpers/session.js'
import { issueClientSecret } from '../teams/client-secret-access.js'
import { isNotFound, loadTeamForView } from '../teams/team-view.js'
import {
  addableSecret,
  clientSecretNewUrl,
  clientSecretUrl
} from './client-secrets-view.js'
import {
  isUnavailable,
  postTeamClientSecret,
  readTeamEnvironment
} from './environments-api.js'
import { environmentNotFound, errorPage, teamNotFound } from './error-views.js'

const ENVIRONMENT_NOT_AVAILABLE = 'environment-not-available'
const LIMIT_REACHED = 'credential-limit-reached'
const MAX_NAME_LENGTH = 30
const NAME_FIELD = 'name'
const NAME_CHARACTERS_MESSAGE =
  'Name must only include letters, numbers, spaces, hyphens, ' +
  'underscores and full stops'

// The form carries the key its page was shown with, so submitting it again
// (a double click, a retry after a timeout) is the same request to the
// backend, which creates one secret. It is the shape the backend takes. The
// name is optional: trimmed, a blank one is no name, else 1 to 30 characters
// of letters, numbers, spaces, hyphens, underscores and full stops (the
// backend holds it to the same, and gives it to Entra as the secret's
// description).
const createSchema = Joi.object({
  key: Joi.string().guid({ version: 'uuidv4' }).required(),
  [NAME_FIELD]: Joi.string()
    .trim()
    .empty('')
    .max(MAX_NAME_LENGTH)
    .pattern(/^[A-Za-z0-9 _.-]+$/)
    .messages({
      'string.base': NAME_CHARACTERS_MESSAGE,
      'string.max': `Name must be ${MAX_NAME_LENGTH} characters or fewer`,
      'string.pattern.base': NAME_CHARACTERS_MESSAGE
    })
})

// What each refusal of a create says, by the backend's code: on the page that
// says it cannot be done and, after a post, as a banner on the environment's
// page.
const REFUSALS = {
  'client-secrets-not-allowed': (name) => ({
    heading: `You cannot create a client secret in ${name}`,
    message:
      `Client secrets are not available in ${name}. Applications there ` +
      'use a passwordless credential.'
  }),
  'environment-not-set-up': (name) => ({
    heading: `${name} is not set up yet`,
    message:
      `Add a model in ${name} first. You can create a client secret ` +
      'once it is set up.'
  }),
  'credential-limit-reached': (name) => ({
    heading: `${name} has the most client secrets it can`,
    message:
      'Your team already has the most client secrets it can in ' +
      `${name}. Revoke one, or wait for one to expire, to create another.`
  }),
  'admin-required': (name) => ({
    heading: 'You cannot create a client secret',
    message: `Only a team admin can create a client secret in ${name}.`
  }),
  'credentials-disabled': (name) => ({
    heading: `Credentials are disabled in ${name}`,
    message:
      `You cannot create a client secret in ${name} while your team’s ` +
      'credentials are disabled there.'
  }),
  'idempotency-key-reused': (name) => ({
    heading: 'Try creating the client secret again',
    message:
      'That request could not be used to create a client secret in ' +
      `${name}. Try creating it again.`
  })
}

function backTo (slug, environment) {
  return {
    href: environmentPageUrl(slug, environment.environment),
    text: `Back to ${environment.name}`
  }
}

function unavailable (h, { slug, environment, retryUrl }) {
  return errorPage(h, {
    status: statusCodes.serviceUnavailable,
    heading: 'Client secrets are not available just now',
    message:
      `We could not read ${environment.name} just now. Try ` +
      'again in a moment.',
    back: {
      href: retryUrl ?? backTo(slug, environment).href,
      text: 'Try again'
    }
  })
}

// The page to show instead, when the backend refused or failed a read: the
// same 404 for a team that is not the person's as for one that does not
// exist.
function readFailed (request, h, error, { slug, environment, retryUrl }) {
  if (isNotFound(error)) {
    return error.code === ENVIRONMENT_NOT_AVAILABLE
      ? environmentNotFound(h)
      : teamNotFound(h)
  }

  if (isUnavailable(error)) {
    request.logger.warn({ err: error }, 'Could not read an environment')

    return unavailable(h, { slug, environment, retryUrl })
  }

  throw error
}

function adminRequired (h, { slug, environment }) {
  const { heading, message } = REFUSALS['admin-required'](environment.name)

  return errorPage(h, {
    status: statusCodes.forbidden,
    heading,
    message,
    back: backTo(slug, environment)
  })
}

// A create that cannot be made now, as a page.
function refusedPage (h, code, { team, environment }) {
  const { heading, message } = REFUSALS[code](environment.name)

  return errorPage(h, {
    status: statusCodes.conflict,
    heading,
    message,
    back: backTo(team.slug, environment)
  })
}

/**
 * What the pages need before they show: the environment of the address and
 * the team with whether the person is an admin, or the `page` to show instead
 * (404 for an environment or team that is not theirs, 403 for a member, 503
 * when the backend failed). Only an admin creates a client secret; the backend
 * refuses everyone else too.
 */
async function loadAdmin (request, h, { retryUrl } = {}) {
  const { slug } = request.params
  const environment = environmentFromSlug(request.params.environment)

  if (!environment) {
    return { page: environmentNotFound(h) }
  }

  let detail
  let loaded

  try {
    detail = await readTeamEnvironment(request, slug, environment.environment)
    loaded = await loadTeamForView(request, slug)
  } catch (error) {
    return {
      page: readFailed(request, h, error, { slug, environment, retryUrl })
    }
  }

  if (!loaded.isAdmin) {
    return { page: adminRequired(h, { slug, environment }) }
  }

  return { team: loaded.team, environment, detail }
}

function newView (
  h,
  { team, environment, key, name, errorMessage, nameError }
) {
  const heading = `Create a client secret in ${environment.name}`
  const back = backTo(team.slug, environment)
  const errorSummary = nameError
    ? [{ text: nameError, href: `#${NAME_FIELD}` }]
    : errorMessage && [{ text: errorMessage, href: '#create-client-secret' }]

  return h.view('environments/client-secret-new', {
    pageTitle: `${errorMessage || nameError ? 'Error: ' : ''}${heading}`,
    heading,
    team,
    caption: team.name,
    backLink: back.href,
    cancelUrl: back.href,
    key,
    name,
    errorSummary: errorSummary || null,
    nameError: nameError ? { text: nameError } : null
  })
}

// The create of this team's environment that was asked for and not answered,
// if there is one: the same key and name are used again, so the backend
// creates one secret whether or not the first request was made.
function pendingCreateFor (request, slug, environment) {
  const pending = getPendingClientSecret(request)

  return pending?.slug === slug &&
    pending.environment === environment.environment
    ? pending
    : undefined
}

// The code that stops a create being offered. A full team does not stop one
// that is waiting to be answered: it may be the create that filled the last
// place, and asking again with its key only says what it did.
function blockingCode (detail, pending) {
  const { code } = addableSecret(detail)

  return pending && code === LIMIT_REACHED ? null : code
}

// The backend failed, and the create may or may not have been made: the key and
// name are kept in the session, so trying again (here, or from the page again
// if this one cannot be read) is the same request.
async function createAgain (request, h, { slug, environment, key, name }) {
  const result = await loadAdmin(request, h, {
    retryUrl: clientSecretNewUrl(slug, environment.environment)
  })

  if (result.page) {
    return result.page
  }

  const code = blockingCode(result.detail, { key })

  if (code) {
    return refusedPage(h, code, result)
  }

  return newView(h, {
    ...result,
    key,
    name,
    errorMessage:
      'We could not create a client secret just now. Try again in a moment.'
  }).code(statusCodes.serviceUnavailable)
}

// A refusal the person can read becomes a banner on the environment's page;
// anything else is a fault. A create that is answered, or refused for good, is
// no longer waiting.
async function failed (request, h, error, { slug, environment, key, name }) {
  if (isNotFound(error)) {
    clearPendingClientSecret(request)

    return readFailed(request, h, error, { slug, environment })
  }

  if (isUnavailable(error)) {
    request.logger.warn({ err: error }, 'Could not create a client secret')

    return createAgain(request, h, { slug, environment, key, name })
  }

  const refusal = REFUSALS[error.code]

  if (!refusal) {
    throw error
  }

  clearPendingClientSecret(request)
  setAccountNotification(request, {
    type: 'error',
    message: refusal(environment.name).message
  })

  return seeOther(h, backTo(slug, environment).href)
}

// A form without its key (forged, or an old page) is shown again, with a key of
// its own. One with a name that cannot be used is shown again as it was, with
// the error, unless the person may not create a secret here after all.
async function invalidCreate (request, h, error) {
  const environment = environmentFromSlug(request.params.environment)

  if (!environment) {
    return environmentNotFound(h).takeover()
  }

  const [{ path, message }] = error.details

  if (path[0] !== NAME_FIELD) {
    return seeOther(
      h,
      clientSecretNewUrl(request.params.slug, environment.environment)
    ).takeover()
  }

  const result = await loadAdmin(request, h)

  if (result.page) {
    return result.page.takeover()
  }

  const { code } = addableSecret(result.detail)

  if (code) {
    return refusedPage(h, code, result).takeover()
  }

  const { key, name } = request.payload

  return newView(h, {
    ...result,
    key,
    name: typeof name === 'string' ? name : undefined,
    nameError: message
  })
    .code(statusCodes.badRequest)
    .takeover()
}

/**
 * An admin creates a client secret in one environment: a short page that
 * names it, the create with a key that makes asking again the same request,
 * and then "Your client secret", which shows it once. The backend decides
 * everything else (where client secrets are allowed, the limit, who may) and
 * its refusals are said in words on the environment's page.
 */
const clientSecretAddController = {
  get: {
    async handler (request, h) {
      const result = await loadAdmin(request, h)

      if (result.page) {
        return result.page
      }

      const pending = pendingCreateFor(
        request,
        request.params.slug,
        result.environment
      )
      const code = blockingCode(result.detail, pending)

      return code
        ? refusedPage(h, code, result)
        : newView(h, {
          ...result,
          key: pending?.key ?? randomUUID(),
          name: pending?.name
        })
    }
  },
  post: {
    options: {
      validate: {
        payload: createSchema,
        failAction: invalidCreate
      }
    },
    async handler (request, h) {
      const { slug } = request.params
      const environment = environmentFromSlug(request.params.environment)

      if (!environment) {
        return environmentNotFound(h)
      }

      const { key, name } = request.payload
      let created

      setPendingClientSecret(request, {
        slug,
        environment: environment.environment,
        key,
        name
      })

      try {
        created = await postTeamClientSecret(
          request,
          slug,
          environment.environment,
          key,
          name
        )
      } catch (error) {
        return failed(request, h, error, { slug, environment, key, name })
      }

      clearPendingClientSecret(request)

      const { credential, secret } = created

      // A replay (the key was used for this create already) has no value: the
      // first answer's is shown, if it is still to be shown.
      if (secret) {
        issueClientSecret(request, {
          credentialId: credential.id,
          secret,
          expiresAt: credential.expiresAt
        })
      }

      return seeOther(
        h,
        clientSecretUrl(
          slug,
          environment.environment,
          credential.id,
          'revealed'
        )
      )
    }
  }
}

export {
  clientSecretAddController
}
