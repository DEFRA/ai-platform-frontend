import { addDays } from 'date-fns'
import Joi from 'joi'
import { randomUUID } from 'node:crypto'

import { formatDate } from '../../../config/nunjucks/filters/format-date.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import {
  credentialEnvironment,
  credentialEnvironmentName,
  environmentName,
  researchEnvironment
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
import {
  getSessionUser,
  getPendingAccess,
  setPendingAccess,
  setIssuedCredential,
  takeIssuedCredential
} from '../../common/helpers/session.js'
import { listTryableModels } from './research-models.js'

const selectModelSchema = Joi.object({
  modelSlug: Joi.string()
    .required()
    .messages({ 'any.required': 'Select a model' })
})

const MODEL_PLACEHOLDER = '{model}'
const THIS_MODEL = 'this model'
const CHOOSE_MODEL_TITLE = 'Choose a model'
const CHECK_ANSWERS_TITLE = 'Check your answers'

function detailsSchema ({ purposeMax }) {
  return Joi.object({
    purpose: Joi.string()
      .trim()
      .max(purposeMax)
      .required()
      .messages({
        'string.empty': `Enter what you will use ${MODEL_PLACEHOLDER} for`,
        'any.required': `Enter what you will use ${MODEL_PLACEHOLDER} for`,
        'string.max': `Purpose must be ${purposeMax} characters or fewer`
      }),
    agreeToTerms: Joi.string().valid('true').required().messages({
      'any.required': 'Confirm that you understand the limits',
      'any.only': 'Confirm that you understand the limits'
    })
  })
}

function redirectToStart (h) {
  return h.redirect('/models').takeover()
}

function substituteModelPlaceholder (text, modelDisplayName) {
  return text.replaceAll(MODEL_PLACEHOLDER, modelDisplayName ?? THIS_MODEL)
}

function detailsHeading (modelDisplayName) {
  return `What will you use ${modelDisplayName ?? THIS_MODEL} for?`
}

function buildDetailsErrorSummary (error, modelDisplayName) {
  return buildErrorSummary(error).map((item) => ({
    ...item,
    text: substituteModelPlaceholder(item.text, modelDisplayName)
  }))
}

function buildDetailsFieldErrors (error, modelDisplayName) {
  const fieldErrors = buildFieldErrors(error)

  return Object.fromEntries(
    Object.entries(fieldErrors).map(([key, fieldError]) => [
      key,
      { text: substituteModelPlaceholder(fieldError.text, modelDisplayName) }
    ])
  )
}

function buildModelItems (models, selectedModelSlug) {
  return models.map((model) => ({
    value: model.slug,
    text: model.displayName,
    hint: { text: model.description },
    checked: model.slug === selectedModelSlug
  }))
}

// Best-effort lookup for the model's name in headings - the page must still
// render if the model can't be looked up.
async function getModelDisplayName (request, modelSlug) {
  if (!modelSlug) {
    return undefined
  }

  try {
    const model = await apiClient(request).get(`/v1/models/${modelSlug}`)
    return model.displayName
  } catch {
    return undefined
  }
}

function buildCheckAnswersRows (model, purpose, credentialDays) {
  const rows = [
    {
      key: { text: 'Model' },
      value: { text: model.displayName },
      actions: {
        items: [
          {
            href: '/connect/shared/model',
            text: 'Change',
            visuallyHiddenText: 'model'
          }
        ]
      }
    },
    {
      key: { text: 'Access for' },
      value: { text: 'Just me, on your own' }
    },
    {
      key: { text: 'What you will use it for' },
      value: { text: purpose },
      actions: {
        items: [
          {
            href: '/connect/shared/details',
            text: 'Change',
            visuallyHiddenText: 'what you will use it for'
          }
        ]
      }
    },
    {
      key: { text: 'Environment' },
      value: { text: environmentName(researchEnvironment()) }
    }
  ]

  if (model.limitsDefault?.requestsPerMinute) {
    rows.push({
      key: { text: 'Rate limit' },
      value: {
        text: `${model.limitsDefault.requestsPerMinute} requests a minute`
      }
    })
  }

  if (model.limitsDefault?.tokensPerDay) {
    rows.push({
      key: { text: 'Daily allowance' },
      value: { text: `${model.limitsDefault.tokensPerDay} tokens` }
    })
  }

  rows.push({
    key: { text: 'Runs out' },
    value: {
      text: formatDate(addDays(new Date(), credentialDays))
    }
  })

  return rows
}

const connectController = {
  selectModel: {
    get: {
      async handler (request, h) {
        const pendingAccess = getPendingAccess(request)

        if (!pendingAccess?.accessType) {
          return redirectToStart(h)
        }

        const items = await listTryableModels(request)

        return h.view('connect/shared/model', {
          pageTitle: CHOOSE_MODEL_TITLE,
          heading: CHOOSE_MODEL_TITLE,
          modelItems: buildModelItems(items, pendingAccess.modelSlug),
          errorSummary: null,
          fieldErrors: {}
        })
      }
    },
    post: {
      options: {
        validate: {
          payload: selectModelSchema,
          failAction: async (request, h, error) => {
            const items = await listTryableModels(request)

            return h
              .view('connect/shared/model', {
                pageTitle: `Error: ${CHOOSE_MODEL_TITLE}`,
                heading: CHOOSE_MODEL_TITLE,
                modelItems: buildModelItems(items, request.payload.modelSlug),
                errorSummary: buildErrorSummary(error),
                fieldErrors: buildFieldErrors(error)
              })
              .code(statusCodes.badRequest)
              .takeover()
          }
        }
      },
      handler (request, h) {
        const pendingAccess = getPendingAccess(request)

        if (!pendingAccess?.accessType) {
          return redirectToStart(h)
        }

        setPendingAccess(request, {
          ...pendingAccess,
          modelSlug: request.payload.modelSlug
        })

        return h.redirect('/connect/shared/details').code(statusCodes.seeOther)
      }
    }
  },

  details: {
    get: {
      options: { ext: limitsExt },
      async handler (request, h) {
        const pendingAccess = getPendingAccess(request)

        if (!pendingAccess?.modelSlug) {
          return redirectToStart(h)
        }

        const modelDisplayName = await getModelDisplayName(
          request,
          pendingAccess.modelSlug
        )
        const heading = detailsHeading(modelDisplayName)

        return h.view('connect/shared/details', {
          pageTitle: heading,
          heading,
          values: { purpose: pendingAccess.purpose ?? '' },
          errorSummary: null,
          fieldErrors: {}
        })
      }
    },
    post: {
      options: {
        ext: limitsExt,
        validate: {
          payload: validateWithLimits(detailsSchema),
          failAction: async (request, h, error) => {
            const pendingAccess = getPendingAccess(request)
            const modelDisplayName = await getModelDisplayName(
              request,
              pendingAccess?.modelSlug
            )
            const heading = detailsHeading(modelDisplayName)

            return h
              .view('connect/shared/details', {
                pageTitle: `Error: ${heading}`,
                heading,
                values: request.payload,
                errorSummary: buildDetailsErrorSummary(error, modelDisplayName),
                fieldErrors: buildDetailsFieldErrors(error, modelDisplayName)
              })
              .code(statusCodes.badRequest)
              .takeover()
          }
        }
      },
      handler (request, h) {
        const pendingAccess = getPendingAccess(request)

        if (!pendingAccess?.modelSlug) {
          return redirectToStart(h)
        }

        setPendingAccess(request, {
          ...pendingAccess,
          purpose: request.payload.purpose ?? ''
        })

        return h.redirect('/connect/shared/check').code(statusCodes.seeOther)
      }
    }
  },

  check: {
    get: {
      async handler (request, h) {
        const pendingAccess = getPendingAccess(request)

        if (!pendingAccess?.modelSlug) {
          return redirectToStart(h)
        }

        const model = await apiClient(request).get(
          `/v1/models/${pendingAccess.modelSlug}`
        )

        return h.view('connect/shared/check', {
          pageTitle: CHECK_ANSWERS_TITLE,
          heading: CHECK_ANSWERS_TITLE,
          model,
          summaryRows: buildCheckAnswersRows(
            model,
            pendingAccess.purpose,
            (await getLimits(request)).research.credentialDays
          ),
          purpose: pendingAccess.purpose,
          errorMessage: null,
          errorAction: null
        })
      }
    },
    post: {
      async handler (request, h) {
        const pendingAccess = getPendingAccess(request)
        const sessionUser = getSessionUser(request)

        if (!pendingAccess?.modelSlug) {
          return redirectToStart(h)
        }

        // Session can legitimately expire mid-journey (B06 acceptance
        // criteria): send the person back to the start of the flow.
        if (!sessionUser) {
          return redirectToStart(h)
        }

        try {
          const { credential, secret } = await apiClient(request).post(
            '/v1/credentials',
            {
              modelSlug: pendingAccess.modelSlug,
              tier: 'research',
              purpose: pendingAccess.purpose || undefined
            },
            { idempotencyKey: randomUUID() }
          )

          const model = await apiClient(request).get(
            `/v1/models/${pendingAccess.modelSlug}`
          )

          setIssuedCredential(request, { credential, secret, model })

          return h
            .redirect('/connect/shared/credential')
            .code(statusCodes.seeOther)
        } catch (error) {
          if (error instanceof ApiError) {
            const model = await apiClient(request).get(
              `/v1/models/${pendingAccess.modelSlug}`
            )

            return h
              .view('connect/shared/check', {
                pageTitle: CHECK_ANSWERS_TITLE,
                heading: CHECK_ANSWERS_TITLE,
                model,
                summaryRows: buildCheckAnswersRows(
                  model,
                  pendingAccess.purpose,
                  (await getLimits(request)).research.credentialDays
                ),
                purpose: pendingAccess.purpose,
                errorMessage: errorMessageForCode(error, model),
                errorAction:
                  error.code === 'active-credential-exists' ||
                  error.code === 'credential-expired-use-renew'
              })
              .code(error.statusCode)
          }

          throw error
        }
      }
    }
  },

  credential: {
    get: {
      handler (request, h) {
        const issued = takeIssuedCredential(request)

        if (!issued) {
          return h.redirect('/models')
        }

        return h
          .view('connect/shared/credential', {
            pageTitle: 'Your connection details',
            heading: 'Your connection details',
            ...issued,
            ...buildGatewayRequest(
              issued.model,
              credentialEnvironment(issued.credential)
            ),
            environmentName: credentialEnvironmentName(issued.credential)
          })
          .header('cache-control', 'no-store')
      }
    }
  }
}

function errorMessageForCode (error, model) {
  if (error.code === 'active-credential-exists') {
    return 'You already have an active credential for this model.'
  }

  if (error.code === 'credential-expired-use-renew') {
    return (
      'Your credential for this model has expired. Renew it instead of ' +
      'requesting a new one.'
    )
  }

  if (error.code === 'model-not-eligible') {
    return 'This model is not available to try on your own.'
  }

  if (error.code === 'model-not-deployed') {
    return `${model.displayName} is not available to try on your own yet.`
  }

  if (error.code === 'model-not-granted') {
    return 'You do not have access to this model.'
  }

  if (
    error.code === 'upstream-unavailable' ||
    error.code === 'research-deployments-unavailable'
  ) {
    return 'We could not issue a credential right now. Please try again.'
  }

  return error.message
}

export {
  connectController
}
