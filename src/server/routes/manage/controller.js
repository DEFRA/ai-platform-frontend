import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import {
  revealSchema,
  revokeConfirmSchema
} from '../../common/helpers/credential-schemas.js'
import {
  credentialEnvironment,
  credentialEnvironmentName
} from '../../common/helpers/environment-names.js'
import { filterBarOf, periodSelectOf } from '../../common/helpers/filter-bar.js'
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
import { usageDaysOf } from '../../common/helpers/usage-format.js'
import { readKeyUsage } from '../usage/usage-api.js'
import { buildKeyRows, notificationBannerParams } from './access-view.js'
import {
  KEY_USAGE_DAYS,
  keySelectOf,
  keyUsageOf,
  selectedKeyOf,
  workingKeysOf
} from './key-usage-view.js'

const SECRET_NAME = 'key'
const TEAM_TIER = 'team'

// Only the credential's own model is looked up, so this stays a single call
// rather than fetching the whole catalogue for a one-row confirm page.
async function findModel (request, modelSlug) {
  return apiClient(request).get(`/v1/models/${modelSlug}`)
}

// A personal research key, or null when the id is not one of the person's
// keys. A team's client secret is the team's to manage, on the team's own
// routes, so it is not found here whatever the API would allow.
async function findResearchCredential (request, id) {
  let credential

  try {
    credential = await apiClient(request).get(`/v1/credentials/${id}`)
  } catch (error) {
    if (isNotFound(error)) {
      return null
    }
    throw error
  }

  return credential.tier === TEAM_TIER ? null : credential
}

// The words of the revoke confirmation: the key, and what revoking costs.
async function revokeContent (request, credential) {
  const model = await findModel(request, credential.modelSlug)

  return {
    heading: 'Are you sure you want to revoke this credential?',
    warning:
      `Revoking ${model.displayName} cannot be undone. You will need ` +
      'to connect again to get a new credential.',
    legend: 'Are you sure you want to revoke this credential?',
    yesText: 'Yes, revoke this credential',
    noText: 'No, take me back to personal access'
  }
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

// Each working key's use over the last `days` days. One that cannot be read is
// null, so the page says so for that key and still shows the rest.
// The use of the key shown, over the last `days` days. One that cannot be read
// is null, so the page says so and still shows the key's limits and time.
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

// The address of a page of the keys table, keeping the key and period chosen
// for the usage below it.
function keysPageHref ({ selected, days }) {
  return (page) => {
    const query = new URLSearchParams()

    if (selected) {
      query.set('key', selected._id)
    }

    if (days !== KEY_USAGE_DAYS) {
      query.set('days', String(days))
    }

    query.set('page', String(page))

    return `/manage?${query}`
  }
}

function isNotFound (error) {
  return error instanceof ApiError && error.statusCode === statusCodes.notFound
}

const manageController = {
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
        const days = usageDaysOf(request.query.days, KEY_USAGE_DAYS)
        // Only a key that still works has use to show, so only those are in
        // the key drop-down; a revoked or expired one drops out of it.
        const working = workingKeysOf(keyRows)
        const selected = selectedKeyOf(working, request.query.key)
        const usage = await readSelectedKeyUsage(request, selected, days)
        const keysPage = pageOfRows(keyRows, {
          page: request.query.page,
          href: keysPageHref({ selected, days })
        })

        return h.view('manage/index', {
          pageTitle: 'Personal access',
          heading: 'Personal access',
          researchDays: credentialDays,
          renewalCap,
          keysPage,
          keyUsage: keyUsageOf({
            keyRows,
            selected,
            usage,
            limits: models.allowances,
            renewalCap,
            credentialDays,
            days
          }),
          filterBar: selected
            ? filterBarOf({
              action: '/manage#your-usage',
              hidden:
                  keysPage.page > 1
                    ? [{ name: 'page', value: String(keysPage.page) }]
                    : [],
              selects: [
                ...(working.length > 1
                  ? [keySelectOf(working, selected._id)]
                  : []),
                periodSelectOf(days)
              ],
              hint:
                  'Choosing a key or a period updates the usage. With a ' +
                  'keyboard, press Enter after choosing.'
            })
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
          return h
            .view('error/index', {
              pageTitle: 'Credential not found',
              heading: 'Credential not found',
              message:
                'This credential does not exist, or you do not have ' +
                'access to it.',
              actionHref: '/manage',
              actionText: 'Go to personal access'
            })
            .code(statusCodes.notFound)
        }

        const model = await findModel(request, credential.modelSlug)
        const heading = model.displayName

        return h.view('manage/credential', {
          pageTitle: heading,
          heading,
          credential,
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
        // Back to the key renewed, so the usage below shows it, with its new
        // time left; a key that is gone has none to show.
        let returnTo = `/manage?key=${encodeURIComponent(id)}`

        try {
          const credential = await apiClient(request).post(
            `/v1/credentials/${id}/renew`
          )

          setAccountNotification(request, {
            type: 'success',
            message: `Credential renewed. New expiry: ${credential.expiresAt}`
          })
        } catch (error) {
          if (!(error instanceof ApiError)) {
            throw error
          }

          if (isNotFound(error)) {
            returnTo = '/manage'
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
          return h.redirect('/manage').code(statusCodes.seeOther)
        }

        return h.view('manage/revoke', {
          pageTitle: 'Confirm revoke',
          ...(await revokeContent(request, credential)),
          errorSummary: null,
          fieldErrors: {}
        })
      }
    },

    post: {
      options: {
        validate: {
          payload: revokeConfirmSchema,
          failAction: async (request, h, error) => {
            const credential = await findResearchCredential(
              request,
              request.params.id
            )

            if (!credential) {
              return h.redirect('/manage').code(statusCodes.seeOther).takeover()
            }

            return h
              .view('manage/revoke', {
                pageTitle: 'Error: Confirm revoke',
                ...(await revokeContent(request, credential)),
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

        if (request.payload.confirmRevoke === 'yes') {
          if (!(await findResearchCredential(request, id))) {
            return h.redirect('/manage').code(statusCodes.seeOther)
          }

          try {
            await apiClient(request).del(`/v1/credentials/${id}`)

            setAccountNotification(request, {
              type: 'success',
              message: 'Credential revoked.'
            })
          } catch (error) {
            if (!(error instanceof ApiError) || !isNotFound(error)) {
              throw error
            }
          }
        }

        return h.redirect('/manage').code(statusCodes.seeOther)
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
          return h.redirect('/manage').code(statusCodes.seeOther)
        }

        const model = await findModel(request, credential.modelSlug)

        return h.view('manage/reveal', {
          pageTitle: `View the full ${SECRET_NAME}`,
          heading: `View the full ${SECRET_NAME} for ${model.displayName}`,
          secretName: SECRET_NAME,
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
          payload: validateWithLimits(revealSchema),
          failAction: async (request, h, error) => {
            const credential = await findResearchCredential(
              request,
              request.params.id
            )

            if (!credential) {
              return h.redirect('/manage').code(statusCodes.seeOther).takeover()
            }

            const model = await findModel(request, credential.modelSlug)

            return h
              .view('manage/reveal', {
                pageTitle: `Error: View the full ${SECRET_NAME}`,
                heading:
                  `View the full ${SECRET_NAME} for ` + `${model.displayName}`,
                secretName: SECRET_NAME,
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
          return h.redirect('/manage').code(statusCodes.seeOther)
        }

        try {
          const { secret } = await apiClient(request).post(
            `/v1/credentials/${id}/reveal`,
            { reason: request.payload.reason }
          )

          setIssuedCredential(request, {
            secret,
            credentialId: id,
            secretName: SECRET_NAME
          })

          return h
            .redirect(`/manage/credentials/${id}/revealed`)
            .code(statusCodes.seeOther)
        } catch (error) {
          if (!(error instanceof ApiError)) {
            throw error
          }

          setAccountNotification(request, {
            type: 'error',
            message:
              error.code === 'credential-revoked'
                ? 'This credential has been revoked.'
                : 'This credential could not be found.'
          })

          return h.redirect('/manage').code(statusCodes.seeOther)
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
          return h.redirect('/manage').code(statusCodes.seeOther)
        }

        return h
          .view('manage/revealed', {
            pageTitle: `Your ${issued.secretName}`,
            heading: `Your ${issued.secretName}`,
            secretName: issued.secretName,
            secret: issued.secret,
            returnHref: `/manage/credentials/${issued.credentialId}`,
            returnText: 'Back to this credential'
          })
          .header('cache-control', 'no-store')
      }
    }
  }
}

export {
  manageController
}
