import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import {
  revealSchema,
  revokeConfirmSchema
} from '../../common/helpers/credential-schemas.js'
import {
  credentialEnvironmentName,
  environmentName,
  environmentPageUrl,
  teamEnvironmentsUrl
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
  setIssuedCredential,
  takeIssuedCredentialIf
} from '../../common/helpers/session.js'
import {
  isCredentialsDisabledError,
  isTeamDisabledError,
  lockedPage
} from '../../common/helpers/team-lock.js'
import { joinNames } from '../connect/team-model-choices.js'
import { isNotFound, loadTeamForView, teamUrl } from './team-view.js'

const SECRET_NAME = 'client secret'
const ADMIN_REQUIRED = 'admin-required'

// Where each page goes back to, and where a result is shown: the page of the
// environment the client secret is for. A client secret that does not say
// returns to the team's overview.
function backUrlFor (slug, credential) {
  return credential?.environment
    ? environmentPageUrl(slug, credential.environment)
    : teamEnvironmentsUrl(slug)
}

function backTextFor (credential) {
  return credential?.environment
    ? `Back to the ${environmentName(credential.environment)} page`
    : 'Back to all environments'
}

function clientSecretNotFound (h, slug) {
  return h
    .view('error/index', {
      pageTitle: 'Client secret not found',
      heading: 'Client secret not found',
      message:
        'This client secret is not one of this team’s, or you are ' +
        'not an admin of the team.',
      actionHref: teamEnvironmentsUrl(slug),
      actionText: 'Back to all environments'
    })
    .code(statusCodes.notFound)
}

function secretUrl (slug, credentialId, step) {
  return (
    `${teamUrl({ slug })}/client-secrets/` +
    `${encodeURIComponent(credentialId)}/${step}`
  )
}

// The team and its client secret, when the secret is the team's and the
// person is one of its admins (only an admin can view, rotate or revoke it);
// otherwise null, which reads as not found.
async function loadClientSecret (request) {
  const { slug, credentialId } = request.params
  let loaded
  let credential

  try {
    loaded = await loadTeamForView(request, slug)
    credential = await apiClient(request).get(
      `/v1/credentials/${encodeURIComponent(credentialId)}`
    )
  } catch (error) {
    if (isNotFound(error)) {
      return null
    }

    throw error
  }

  const { team, isAdmin } = loaded

  if (
    !isAdmin ||
    credential.tier !== 'team' ||
    credential.teamId !== team._id
  ) {
    return null
  }

  return { team, credential, lock: loaded.lock }
}

// The page that says the client secret's environment is disabled, for the
// pages that show or rotate it (revoking stays open). Null when it is not.
function lockedSecretPage (h, page) {
  return lockedPage(h, page.lock, {
    environment: page.credential.environment,
    back: {
      href: backUrlFor(page.team.slug, page.credential),
      text: backTextFor(page.credential)
    }
  })
}

// The models the secret covers, named, for the pages that confirm what a
// change to it affects.
async function coveredModelNames (request, credential) {
  const slugs = credential.allowedDeployments ?? []

  if (slugs.length === 0) {
    return 'this team’s models'
  }

  const { items } = await apiClient(request).get(
    '/v1/models?includeIneligible=true'
  )
  const names = Object.fromEntries(
    items.map((model) => [model.slug, model.displayName])
  )

  return joinNames(slugs.map((slug) => names[slug] ?? slug))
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

function revealErrorMessage (error) {
  if (error.code === ADMIN_REQUIRED) {
    return 'Only a team admin can view this client secret.'
  }

  return error.code === 'credential-revoked'
    ? 'This client secret has been revoked.'
    : 'This client secret could not be found.'
}

async function revealView (request, h, { error, values } = {}) {
  const page = await loadClientSecret(request)

  if (!page) {
    return clientSecretNotFound(h, request.params.slug)
  }

  const locked = lockedSecretPage(h, page)

  if (locked) {
    return locked
  }

  const heading =
    `View the ${credentialEnvironmentName(page.credential)} ` +
    `${SECRET_NAME} for ${page.team.name}`

  return h.view('keys/reveal', {
    pageTitle: `${error ? 'Error: ' : ''}${heading}`,
    heading,
    team: page.team,
    secretName: SECRET_NAME,
    backHref: backUrlFor(page.team.slug, page.credential),
    values: values ?? { reason: '' },
    errorSummary: error ? buildErrorSummary(error) : null,
    fieldErrors: error ? buildFieldErrors(error) : {}
  })
}

async function revokeView (request, h, error) {
  const page = await loadClientSecret(request)

  if (!page) {
    return clientSecretNotFound(h, request.params.slug)
  }

  const models = await coveredModelNames(request, page.credential)
  const environment = credentialEnvironmentName(page.credential)
  const heading =
    `Are you sure you want to revoke the ${page.team.name} ` + `${SECRET_NAME}?`

  return h.view('teams/client-secret-revoke', {
    pageTitle: `${error ? 'Error: ' : ''}Confirm revoke`,
    heading,
    team: page.team,
    backHref: backUrlFor(page.team.slug, page.credential),
    warning:
      `Revoking the ${environment} ${SECRET_NAME} cannot be undone. ` +
      `Anything using it to reach ${models} stops working straight ` +
      'away.',
    legend:
      `Are you sure you want to revoke the ${environment} ` + `${SECRET_NAME}?`,
    yesText: `Yes, revoke the ${SECRET_NAME}`,
    noText: `No, take me back to ${page.team.name}`,
    errorSummary: error ? buildErrorSummary(error) : null,
    fieldErrors: error ? buildFieldErrors(error) : {}
  })
}

/**
 * A team's client secret, on the team's own routes: an admin shows it (with a
 * reason, recorded), rotates it or revokes it. The backend decides what an
 * admin may do and refuses everyone else; a member is told to ask an admin,
 * on the environment page, and reaches none of these. Back and cancel return to
 * the page of the client secret's environment.
 */
const clientSecretsController = {
  reveal: {
    get: {
      handler: (request, h) => revealView(request, h)
    },
    post: {
      options: {
        ext: limitsExt,
        validate: {
          payload: validateWithLimits(revealSchema),
          failAction: async (request, h, error) =>
            takeoverFailure(
              await revealView(request, h, {
                error,
                values: request.payload
              })
            )
        }
      },
      async handler (request, h) {
        const page = await loadClientSecret(request)
        const { slug, credentialId } = request.params

        if (!page) {
          return clientSecretNotFound(h, slug)
        }

        try {
          const { secret } = await apiClient(request).post(
            `/v1/credentials/${encodeURIComponent(credentialId)}/reveal`,
            { reason: request.payload.reason }
          )

          setIssuedCredential(request, {
            secret,
            credentialId,
            secretName: SECRET_NAME,
            placeholderCredential: isPlaceholderCredential(page.credential)
          })

          return h
            .redirect(secretUrl(slug, credentialId, 'revealed'))
            .code(statusCodes.seeOther)
        } catch (error) {
          return failAsBanner(
            request,
            h,
            error,
            revealErrorMessage(error),
            backUrlFor(slug, page.credential)
          )
        }
      }
    }
  },

  revealed: {
    get: {
      async handler (request, h) {
        const { slug, credentialId } = request.params

        // Who may see it is decided again here, before the one-time result is
        // taken: the session slot is shared with personal keys and other
        // teams, and the person may have lost admin since they asked.
        const page = await loadClientSecret(request)

        if (!page) {
          return clientSecretNotFound(h, slug)
        }

        const issued = takeIssuedCredentialIf(
          request,
          (result) => result.credentialId === credentialId
        )

        if (!issued) {
          return h
            .redirect(backUrlFor(slug, page.credential))
            .code(statusCodes.seeOther)
        }

        return h
          .view('teams/client-secret-revealed', {
            pageTitle: `Your ${issued.secretName}`,
            heading: `Your ${issued.secretName}`,
            team: page.team,
            secretName: issued.secretName,
            placeholderCredential: issued.placeholderCredential,
            secret: issued.secret,
            returnHref: backUrlFor(slug, page.credential),
            returnText: backTextFor(page.credential)
          })
          .header('cache-control', 'no-store')
      }
    }
  },

  rotate: {
    get: {
      async handler (request, h) {
        const page = await loadClientSecret(request)

        if (!page) {
          return clientSecretNotFound(h, request.params.slug)
        }

        const locked = lockedSecretPage(h, page)

        if (locked) {
          return locked
        }

        return h.view('teams/rotate', {
          pageTitle: 'Confirm rotate',
          heading:
            `Are you sure you want to rotate the ${page.team.name} ` +
            'client secret?',
          team: page.team,
          backUrl: backUrlFor(page.team.slug, page.credential),
          teamName: page.team.name,
          credential: page.credential,
          environmentName: credentialEnvironmentName(page.credential),
          modelNamesText: await coveredModelNames(request, page.credential)
        })
      }
    },
    post: {
      async handler (request, h) {
        const page = await loadClientSecret(request)
        const { slug, credentialId } = request.params

        if (!page) {
          return clientSecretNotFound(h, slug)
        }

        const modelNamesText = await coveredModelNames(request, page.credential)

        try {
          const { credential, secret } = await apiClient(request).post(
            `/v1/credentials/${encodeURIComponent(credentialId)}/rotate`
          )

          setIssuedCredential(request, { credential, secret, modelNamesText })

          return h
            .redirect(secretUrl(slug, credentialId, 'rotated'))
            .code(statusCodes.seeOther)
        } catch (error) {
          return failAsBanner(
            request,
            h,
            error,
            error.code === ADMIN_REQUIRED
              ? 'Only a team admin can rotate this client secret.'
              : 'This client secret could not be rotated.',
            backUrlFor(slug, page.credential)
          )
        }
      }
    }
  },

  rotated: {
    get: {
      async handler (request, h) {
        const { slug, credentialId } = request.params

        // As for the revealed secret: decided again before the one-time
        // result is taken.
        const page = await loadClientSecret(request)

        if (!page) {
          return clientSecretNotFound(h, slug)
        }

        const issued = takeIssuedCredentialIf(
          request,
          (result) => result.credential?._id === credentialId
        )

        if (!issued) {
          return h
            .redirect(backUrlFor(slug, page.credential))
            .code(statusCodes.seeOther)
        }

        return h
          .view('teams/rotated', {
            pageTitle: 'Client secret rotated',
            heading: 'Client secret rotated',
            team: page.team,
            backUrl: backUrlFor(slug, page.credential),
            backText: backTextFor(page.credential),
            credential: issued.credential,
            placeholderCredential: isPlaceholderCredential(issued.credential),
            secret: issued.secret,
            modelNamesText: issued.modelNamesText
          })
          .header('cache-control', 'no-store')
      }
    }
  },

  revoke: {
    get: {
      handler: (request, h) => revokeView(request, h)
    },
    post: {
      options: {
        validate: {
          payload: revokeConfirmSchema,
          failAction: async (request, h, error) =>
            takeoverFailure(await revokeView(request, h, error))
        }
      },
      async handler (request, h) {
        const { slug, credentialId } = request.params
        const page = await loadClientSecret(request)

        if (!page) {
          return clientSecretNotFound(h, slug)
        }

        if (request.payload.confirmRevoke === 'yes') {
          try {
            await apiClient(request).del(
              `/v1/credentials/${encodeURIComponent(credentialId)}`
            )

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
              backUrlFor(slug, page.credential)
            )
          }
        }

        return h
          .redirect(backUrlFor(slug, page.credential))
          .code(statusCodes.seeOther)
      }
    }
  }
}

export {
  clientSecretsController
}
