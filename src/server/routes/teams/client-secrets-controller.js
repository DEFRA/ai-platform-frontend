import { formatDate } from '../../../config/nunjucks/filters/format-date.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import { revealSchema } from '../../common/helpers/credential-schemas.js'
import {
  credentialEnvironment,
  environmentFromSlug,
  environmentPageUrl
} from '../../common/helpers/environment-names.js'
import {
  buildErrorSummary,
  buildFieldErrors
} from '../../common/helpers/govuk-errors.js'
import {
  limitsExt,
  validateWithLimits
} from '../../common/helpers/limits-validation.js'
import { isPlaceholderCredential } from
  '../../common/helpers/placeholder-credential.js'
import {
  setAccountNotification,
  takeIssuedCredentialIf
} from '../../common/helpers/session.js'
import {
  isCredentialsDisabledError,
  isTeamDisabledError,
  lockedPage
} from '../../common/helpers/team-lock.js'
import { clientSecretUrl } from '../environments/client-secrets-view.js'
import { isUnavailable } from '../environments/environments-api.js'
import { environmentNotFound, errorPage } from '../environments/error-views.js'
import {
  clientSecretNotFound,
  issueClientSecret,
  readClientSecret,
  SECRET_NAME
} from './client-secret-access.js'

const ADMIN_REQUIRED = 'admin-required'

function credentialPath (credentialId, action) {
  const path = `/v1/credentials/${encodeURIComponent(credentialId)}`

  return action ? `${path}/${action}` : path
}

// What every page of a client secret needs: the team, the secret and the
// environment of the address, or the `page` to show instead. The secret has to
// be the one issued in the environment the address names, so another
// environment's address does not reach it.
async function loadClientSecret (request, h) {
  const environment = environmentFromSlug(request.params.environment)

  if (!environment) {
    return { page: environmentNotFound(h) }
  }

  const found = await readClientSecret(request)

  if (
    !found ||
    credentialEnvironment(found.credential) !== environment.environment
  ) {
    return { page: clientSecretNotFound(h, request.params.slug) }
  }

  return { ...found, environment }
}

// Where each page goes back to, and where a result is shown: the page of the
// environment the client secret is for.
function backUrlOf ({ team, environment }) {
  return environmentPageUrl(team.slug, environment.environment)
}

function revealedUrl ({ team, environment }, credentialId) {
  return clientSecretUrl(
    team.slug,
    environment.environment,
    credentialId,
    'revealed'
  )
}

// The page that says the client secret's environment is disabled, for the
// pages that show or rotate it (revoking stays open). Null when it is not.
function lockedSecretPage (h, page) {
  return lockedPage(h, page.lock, {
    environment: page.environment.environment,
    back: {
      href: backUrlOf(page),
      text: `Back to the ${page.environment.name} page`
    }
  })
}

function revealErrorMessage (error) {
  if (error.code === ADMIN_REQUIRED) {
    return 'Only a team admin can view this client secret.'
  }

  return error.code === 'credential-revoked'
    ? 'This client secret has been revoked.'
    : 'This client secret could not be found.'
}

// A form that failed validation shows the page again with its errors, and
// stops the request there; a client secret that is not the person's to
// change stays the not found page.
function takeoverFailure (view) {
  const response = [statusCodes.notFound, statusCodes.conflict].includes(
    view.statusCode
  )
    ? view
    : view.code(statusCodes.badRequest)

  return response.takeover()
}

// A refusal the person can read becomes a banner on the environment page; a
// backend fault goes to the error page like everywhere else, and so do a
// disabled team and disabled credentials, which have pages of their own.
function failAsBanner (request, h, error, message, backUrl) {
  if (
    !(error instanceof ApiError) ||
    isTeamDisabledError(error) ||
    isCredentialsDisabledError(error) ||
    error.statusCode >= statusCodes.internalServerError
  ) {
    throw error
  }

  setAccountNotification(request, { type: 'error', message })

  return h.redirect(backUrl).code(statusCodes.seeOther)
}

// A backend fault while the secret page is read, after the secret was made or
// rotated: the secret is kept, so the page says so and Try again reloads this
// same address. Any other error is thrown.
function readUnavailable (request, h, error) {
  if (!isUnavailable(error)) {
    throw error
  }

  request.logger.warn({ err: error }, 'Could not read a client secret')

  return errorPage(h, {
    status: statusCodes.serviceUnavailable,
    heading: 'Client secrets are not available just now',
    message:
      'We could not read the client secret just now. Try again in a moment.',
    back: { href: request.path, text: 'Try again' }
  })
}

function revealView (h, page, { error, values } = {}) {
  const heading =
    `View the ${page.environment.name} ${SECRET_NAME} ` +
    `for ${page.team.name}`

  return h.view('keys/reveal', {
    pageTitle: `${error ? 'Error: ' : ''}${heading}`,
    heading,
    team: page.team,
    secretName: SECRET_NAME,
    backHref: backUrlOf(page),
    values: values ?? { reason: '' },
    errorSummary: error ? buildErrorSummary(error) : null,
    fieldErrors: error ? buildFieldErrors(error) : {}
  })
}

// Rotate and revoke ask the same way (spec 6.11): the question names the end
// of the secret, and Cancel goes back to the environment's page.
function confirmView (h, page, confirmAction) {
  return h.view('pages/confirm-action', {
    pageTitle: confirmAction.heading,
    team: page.team,
    confirmAction: {
      caption: page.environment.name,
      cancelHref: backUrlOf(page),
      ...confirmAction
    }
  })
}

/**
 * A team's client secret, on the environment's own address: an admin shows it
 * (with a reason, recorded), rotates it or revokes it. The backend decides
 * what an admin may do and refuses everyone else; a member is told to ask an
 * admin, on the environment page, and reaches none of these. Back and cancel
 * return to the page of the client secret's environment.
 */
const clientSecretsController = {
  reveal: {
    get: {
      async handler (request, h) {
        const page = await loadClientSecret(request, h)

        return page.page ?? lockedSecretPage(h, page) ?? revealView(h, page)
      }
    },
    post: {
      options: {
        ext: limitsExt,
        validate: {
          payload: validateWithLimits(revealSchema),
          failAction: async (request, h, error) => {
            const page = await loadClientSecret(request, h)

            return takeoverFailure(
              page.page ??
                lockedSecretPage(h, page) ??
                revealView(h, page, { error, values: request.payload })
            )
          }
        }
      },
      async handler (request, h) {
        const page = await loadClientSecret(request, h)
        const { credentialId } = request.params

        if (page.page) {
          return page.page
        }

        try {
          const { secret } = await apiClient(request).post(
            credentialPath(credentialId, 'reveal'),
            { reason: request.payload.reason }
          )

          issueClientSecret(request, {
            credentialId,
            secret,
            expiresAt: page.credential.expiresAt
          })

          return h
            .redirect(revealedUrl(page, credentialId))
            .code(statusCodes.seeOther)
        } catch (error) {
          return failAsBanner(
            request,
            h,
            error,
            revealErrorMessage(error),
            backUrlOf(page)
          )
        }
      }
    }
  },

  revealed: {
    get: {
      async handler (request, h) {
        const { credentialId } = request.params

        // Who may see it is decided again here, before the one-time result is
        // taken: the session slot is shared with personal keys and other
        // teams, and the person may have lost admin since they asked.
        let page

        try {
          page = await loadClientSecret(request, h)
        } catch (error) {
          // The secret is made and still held: reloading shows it.
          return readUnavailable(request, h, error)
        }

        if (page.page) {
          return page.page
        }

        const issued = takeIssuedCredentialIf(
          request,
          (result) => result.credentialId === credentialId
        )
        const backUrl = backUrlOf(page)

        if (!issued) {
          return h.redirect(backUrl).code(statusCodes.seeOther)
        }

        return h
          .view('pages/show-secret', {
            pageTitle: `Your ${SECRET_NAME}`,
            team: page.team,
            placeholderCredential: isPlaceholderCredential(page.credential),
            secretPage: {
              secret: issued.secret,
              expiresOn: issued.expiresAt ? formatDate(issued.expiresAt) : null,
              buttonText: `Go to ${page.environment.name}`,
              buttonHref: backUrl
            }
          })
          .header('cache-control', 'no-store')
      }
    }
  },

  rotate: {
    get: {
      async handler (request, h) {
        const page = await loadClientSecret(request, h)

        return (
          page.page ??
          lockedSecretPage(h, page) ??
          confirmView(h, page, {
            heading:
              `Rotate the ${SECRET_NAME} ending ${page.credential.keyHint}?`,
            line: 'You’ll get a new secret on the next page.',
            warningText:
              'Anything using the old secret stops working straight away.',
            buttonText: 'Rotate client secret'
          })
        )
      }
    },
    post: {
      async handler (request, h) {
        const page = await loadClientSecret(request, h)
        const { credentialId } = request.params

        if (page.page) {
          return page.page
        }

        try {
          const { credential, secret } = await apiClient(request).post(
            credentialPath(credentialId, 'rotate')
          )

          issueClientSecret(request, {
            credentialId,
            secret,
            expiresAt: credential?.expiresAt
          })

          return h
            .redirect(revealedUrl(page, credentialId))
            .code(statusCodes.seeOther)
        } catch (error) {
          return failAsBanner(
            request,
            h,
            error,
            error.code === ADMIN_REQUIRED
              ? 'Only a team admin can rotate this client secret.'
              : 'This client secret could not be rotated.',
            backUrlOf(page)
          )
        }
      }
    }
  },

  revoke: {
    get: {
      async handler (request, h) {
        const page = await loadClientSecret(request, h)

        return (
          page.page ??
          confirmView(h, page, {
            heading:
              `Revoke the ${SECRET_NAME} ending ${page.credential.keyHint}?`,
            warningText:
              'Anything using this secret stops working straight away.',
            buttonText: 'Revoke client secret'
          })
        )
      }
    },
    post: {
      async handler (request, h) {
        const { credentialId } = request.params
        const page = await loadClientSecret(request, h)

        if (page.page) {
          return page.page
        }

        try {
          await apiClient(request).del(credentialPath(credentialId))

          setAccountNotification(request, {
            type: 'success',
            message: 'Client secret revoked.'
          })
        } catch (error) {
          return failAsBanner(
            request,
            h,
            error,
            error.code === ADMIN_REQUIRED
              ? 'Only a team admin can revoke this client secret.'
              : 'This client secret could not be revoked.',
            backUrlOf(page)
          )
        }

        return h.redirect(backUrlOf(page)).code(statusCodes.seeOther)
      }
    }
  }
}

export {
  clientSecretsController
}
