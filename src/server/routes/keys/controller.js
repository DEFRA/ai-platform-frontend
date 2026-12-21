import { formatDate } from '../../../config/nunjucks/filters/format-date.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import { revealSchema } from '../../common/helpers/credential-schemas.js'
import {
  credentialEnvironment,
  credentialEnvironmentName
} from '../../common/helpers/environment-names.js'
import { buildGatewayRequest } from '../../common/helpers/gateway-request.js'
import {
  buildErrorSummary,
  buildFieldErrors
} from '../../common/helpers/govuk-errors.js'
import {
  limitsExt,
  validateWithLimits
} from '../../common/helpers/limits-validation.js'
import { getLimits } from '../../common/helpers/limits.js'
import { pageOfRows } from '../../common/helpers/pagination.js'
import {
  setAccountNotification,
  takeAccountNotification,
  setIssuedCredential,
  takeIssuedCredentialIf
} from '../../common/helpers/session.js'
import { readKeyUsage } from '../usage/usage-api.js'
import {
  buildKeyRows,
  isExpired,
  notificationBannerParams
} from './access-view.js'
import { keyNotFound, keyParamsSchema } from './key-id-schema.js'
import { KEYS_URL, keyUrl } from './key-urls.js'
import {
  KEY_USAGE_DAYS,
  keySelectOf,
  keyUsageOf,
  selectedKeyOf,
  workingKeysOf
} from './key-usage-view.js'

const SECRET_NAME = 'key'
const TEAM_TIER = 'team'

// The API address of a key, or a step of it. The id is checked before any call
// (key-id-schema.js); it is encoded here as well, so it can never be more than
// one segment of the path whatever reaches this.
function credentialPath (id, step) {
  const path = `/v1/credentials/${encodeURIComponent(id)}`

  return step ? `${path}/${step}` : path
}

// Only the credential's own model is looked up, so this stays a single call
// rather than fetching the whole catalogue for a one-row confirm page.
async function findModel (request, modelSlug) {
  return apiClient(request).get(`/v1/models/${encodeURIComponent(modelSlug)}`)
}

// A personal research key, or null when the id is not one of the person's
// keys. A team's client secret is the team's to manage, on the team's own
// routes, so it is not found here whatever the API would allow.
async function findResearchCredential (request, id) {
  let credential

  try {
    credential = await apiClient(request).get(credentialPath(id))
  } catch (error) {
    if (isNotFound(error)) {
      return null
    }
    throw error
  }

  return credential.tier === TEAM_TIER ? null : credential
}

async function readModels (request) {
  const { items } = await apiClient(request).get('/v1/models')

  return {
    names: Object.fromEntries(
      items.map((model) => [model.slug, model.displayName])
    ),
    allowances: Object.fromEntries(
      items.map((model) => [
        model.slug,
        {
          tokensPerDay: model.limitsDefault?.tokensPerDay,
          requestsPerMinute: model.limitsDefault?.requestsPerMinute
        }
      ])
    )
  }
}

// The use of the key shown, over the last `days` days. One that cannot be read
// is null, so the page says so and still shows the key's allowance.
async function readSelectedKeyUsage (request, row, days) {
  if (!row) {
    return null
  }

  try {
    return await readKeyUsage(request, row._id, days)
  } catch (error) {
    request.logger.warn({ err: error }, 'Could not read a key’s usage')

    return null
  }
}

// The address of a page of the keys table, keeping the key chosen for the
// usage below it.
function keysPageHref ({ selected }) {
  return (page) => {
    const query = new URLSearchParams()

    if (selected) {
      query.set('key', selected._id)
    }

    query.set('page', String(page))

    return `${KEYS_URL}?${query}`
  }
}

function isNotFound (error) {
  return error instanceof ApiError && error.statusCode === statusCodes.notFound
}

// The reason page's heading, which is also its title.
function revealHeading (model) {
  return `View the full ${SECRET_NAME} for ${model.displayName}`
}

// The select that chooses which key's use is shown, with a Show button: a
// choice never applies on its own. Only with more than one key that works.
function keySelectFormOf (working, selected, keysPage) {
  return working.length > 1
    ? {
        action: `${KEYS_URL}#your-usage`,
        hidden:
          keysPage.page > 1
            ? [{ name: 'page', value: String(keysPage.page) }]
            : [],
        select: keySelectOf(working, selected._id)
      }
    : null
}

const keysController = {
  list: {
    get: {
      async handler (request, h) {
        const [{ items, renewalCap }, models, limits] = await Promise.all([
          apiClient(request).get('/v1/credentials'),
          readModels(request),
          getLimits(request)
        ])
        const { credentialDays } = limits.research
        const keyRows = buildKeyRows(items, models.names)
        // Only a key that still works has use to show, so only those are in
        // the key select; a revoked or expired one drops out of it.
        const working = workingKeysOf(keyRows)
        const selected = selectedKeyOf(working, request.query.key)
        const usage = await readSelectedKeyUsage(
          request,
          selected,
          KEY_USAGE_DAYS
        )
        const keysPage = pageOfRows(keyRows, {
          page: request.query.page,
          href: keysPageHref({ selected })
        })

        return h.view('keys/index', {
          pageTitle: 'Your keys',
          heading: 'Your keys',
          researchDays: credentialDays,
          renewalCap,
          keysPage,
          keyUsage: keyUsageOf({
            selected,
            usage,
            limits: models.allowances
          }),
          keySelectForm: selected
            ? keySelectFormOf(working, selected, keysPage)
            : null,
          notificationBanner: notificationBannerParams(
            takeAccountNotification(request)
          )
        })
      }
    }
  },

  view: {
    get: {
      async handler (request, h) {
        const { id } = request.params
        const credential = await findResearchCredential(request, id)

        if (!credential) {
          return keyNotFound(h)
        }

        const model = await findModel(request, credential.modelSlug)
        const heading = model.displayName

        return h.view('keys/credential', {
          pageTitle: heading,
          heading,
          credential,
          // An expired key can be renewed, but has nothing to view or revoke.
          expired: isExpired(credential),
          environmentName: credentialEnvironmentName(credential),
          models: [
            {
              ...model,
              gatewayEndpoint: buildGatewayRequest(
                model,
                credentialEnvironment(credential)
              ).endpoint
            }
          ]
        })
      }
    }
  },

  renew: {
    post: {
      async handler (request, h) {
        const { id } = request.params

        // A team's client secret is renewed on the team's own page, so for
        // this route it is not found, like a key that does not exist.
        if (!(await findResearchCredential(request, id))) {
          return keyNotFound(h)
        }

        // Back to the key renewed, so the usage below shows it; a key that is
        // gone has none to show.
        let returnTo = `${KEYS_URL}?key=${encodeURIComponent(id)}`

        try {
          const credential = await apiClient(request).post(
            credentialPath(id, 'renew')
          )

          setAccountNotification(request, {
            type: 'success',
            message:
              'Key renewed.' +
              (credential.expiresAt
                ? ` New expiry: ${formatDate(credential.expiresAt)}`
                : '')
          })
        } catch (error) {
          if (!(error instanceof ApiError)) {
            throw error
          }

          if (isNotFound(error)) {
            returnTo = KEYS_URL
          } else {
            setAccountNotification(request, {
              type: 'error',
              message: error.message
            })
          }
        }

        return h.redirect(returnTo).code(statusCodes.seeOther)
      }
    }
  },

  revoke: {
    get: {
      async handler (request, h) {
        const credential = await findResearchCredential(
          request,
          request.params.id
        )

        if (!credential) {
          return keyNotFound(h)
        }

        const model = await findModel(request, credential.modelSlug)

        return h.view('pages/confirm-action', {
          pageTitle: `Revoke your ${model.displayName} key?`,
          confirmAction: {
            caption: 'Your keys',
            heading: `Revoke your ${model.displayName} key?`,
            warningText: 'Anything using this key stops working straight away.',
            buttonText: 'Revoke key',
            cancelHref: KEYS_URL
          }
        })
      }
    },

    post: {
      async handler (request, h) {
        const { id } = request.params

        if (!(await findResearchCredential(request, id))) {
          return keyNotFound(h)
        }

        try {
          await apiClient(request).del(credentialPath(id))

          setAccountNotification(request, {
            type: 'success',
            message: 'Key revoked.'
          })
        } catch (error) {
          if (!(error instanceof ApiError) || !isNotFound(error)) {
            throw error
          }
        }

        return h.redirect(KEYS_URL).code(statusCodes.seeOther)
      }
    }
  },

  reveal: {
    get: {
      async handler (request, h) {
        const credential = await findResearchCredential(
          request,
          request.params.id
        )

        if (!credential) {
          return keyNotFound(h)
        }

        const model = await findModel(request, credential.modelSlug)
        const heading = revealHeading(model)

        return h.view('keys/reveal', {
          pageTitle: heading,
          heading,
          secretName: SECRET_NAME,
          backHref: KEYS_URL,
          values: { reason: '' },
          errorSummary: null,
          fieldErrors: {}
        })
      }
    },

    post: {
      options: {
        ext: limitsExt,
        validate: {
          params: keyParamsSchema,
          payload: validateWithLimits(revealSchema),
          failAction: async (request, h, error) => {
            // One failAction serves the id and the answer: a bad id is not a
            // key, so it is Page not found, not an error on the form.
            const credential = keyParamsSchema.validate(request.params).error
              ? null
              : await findResearchCredential(request, request.params.id)

            if (!credential) {
              return keyNotFound(h).takeover()
            }

            const model = await findModel(request, credential.modelSlug)
            const heading = revealHeading(model)

            return h
              .view('keys/reveal', {
                pageTitle: `Error: ${heading}`,
                heading,
                secretName: SECRET_NAME,
                backHref: KEYS_URL,
                values: request.payload,
                errorSummary: buildErrorSummary(error),
                fieldErrors: buildFieldErrors(error)
              })
              .code(statusCodes.badRequest)
              .takeover()
          }
        }
      },
      async handler (request, h) {
        const { id } = request.params
        const credential = await findResearchCredential(request, id)

        if (!credential) {
          return keyNotFound(h)
        }

        try {
          const { secret } = await apiClient(request).post(
            credentialPath(id, 'reveal'),
            { reason: request.payload.reason }
          )

          setIssuedCredential(request, {
            secret,
            credentialId: id,
            secretName: SECRET_NAME,
            expiresAt: credential.expiresAt
          })

          return h.redirect(keyUrl(id, 'revealed')).code(statusCodes.seeOther)
        } catch (error) {
          if (!(error instanceof ApiError)) {
            throw error
          }

          setAccountNotification(request, {
            type: 'error',
            message:
              error.code === 'credential-revoked'
                ? 'This key has been revoked.'
                : 'This key could not be found.'
          })

          return h.redirect(KEYS_URL).code(statusCodes.seeOther)
        }
      }
    }
  },

  revealed: {
    get: {
      handler (request, h) {
        // The slot is shared with a team's secrets, which are shown only on
        // the team's own routes; a result for another page is left for it.
        const issued = takeIssuedCredentialIf(
          request,
          (result) =>
            result.credentialId === request.params.id &&
            result.secretName === SECRET_NAME
        )

        if (!issued) {
          return h.redirect(KEYS_URL).code(statusCodes.seeOther)
        }

        return h
          .view('pages/show-secret', {
            pageTitle: `Your ${issued.secretName}`,
            secretPage: {
              heading: `Your ${issued.secretName}`,
              copyText: `Copy ${issued.secretName}`,
              secret: issued.secret,
              expiresOn: issued.expiresAt ? formatDate(issued.expiresAt) : null,
              buttonText: 'Go to your keys',
              buttonHref: KEYS_URL
            }
          })
          .header('cache-control', 'no-store')
      }
    }
  }
}

export {
  keysController
}
