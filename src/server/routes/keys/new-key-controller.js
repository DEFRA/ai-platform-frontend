import { addDays } from 'date-fns'
import Joi from 'joi'
import { randomUUID } from 'node:crypto'

import { formatDate } from '../../../config/nunjucks/filters/format-date.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import {
  credentialEnvironment,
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
  clearPendingAccess,
  getSessionUser,
  getPendingAccess,
  setPendingAccess,
  setIssuedCredential,
  takeIssuedCredentialIf
} from '../../common/helpers/session.js'
import { formatCount } from '../../common/helpers/usage-format.js'
import { keyNotFound } from './key-id-schema.js'
import {
  KEYS_URL,
  NEW_KEY_CHECK_URL,
  NEW_KEY_DETAILS_URL,
  NEW_KEY_READY_URL,
  NEW_KEY_URL
} from './key-urls.js'
import { findTryableModel, listTryableModels } from './research-models.js'

const SHARED = 'shared'
const SLUG = /^[a-z0-9-]+$/
const SELECT_A_MODEL = 'Select a model'

// The API address of a model: the slug is one segment of it, whatever it is.
function modelPath (slug) {
  return `/v1/models/${encodeURIComponent(slug)}`
}

const selectModelSchema = Joi.object({
  modelSlug: Joi.string()
    .pattern(SLUG)
    .required()
    .messages({
      'any.required': SELECT_A_MODEL,
      'string.empty': SELECT_A_MODEL,
      'string.pattern.base': SELECT_A_MODEL
    })
})

// The model a person came from on a model's page. A badly formed one is
// refused rather than carried into the journey.
const startQuerySchema = Joi.object({
  modelSlug: Joi.string().pattern(SLUG).optional()
}).unknown(false)

// Joi reads `{...}` in a message as a reference to a value and empties it, so
// the model's name is marked with a token it leaves alone, put in afterwards.
const MODEL_PLACEHOLDER = '<model name>'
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

// The journey to get a key, when that is the one under way: the session also
// holds a team's request, which is not this journey's to carry on.
function sharedJourney (request) {
  const pendingAccess = getPendingAccess(request)

  return pendingAccess?.accessType === SHARED ? pendingAccess : undefined
}

// The journey has no model (or no journey) to carry on from, so it starts
// again at the model step.
function redirectToStart (h) {
  return h.redirect(NEW_KEY_URL).takeover()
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
    const model = await apiClient(request).get(modelPath(modelSlug))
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
            href: NEW_KEY_URL,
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
            href: NEW_KEY_DETAILS_URL,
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
      key: { text: 'Limit' },
      value: {
        text: `${model.limitsDefault.requestsPerMinute} requests a minute`
      }
    })
  }

  if (model.limitsDefault?.tokensPerDay) {
    rows.push({
      key: { text: 'Daily allowance' },
      value: { text: `${formatCount(model.limitsDefault.tokensPerDay)} tokens` }
    })
  }

  rows.push({
    key: { text: 'Expires' },
    value: {
      text: formatDate(addDays(new Date(), credentialDays))
    }
  })

  return rows
}

// The first two steps of getting a key: choose the model, then say what it is
// for. `/keys/new` is also where a journey starts, from a model's page (which
// names the model, so the first step is skipped) or from anywhere that offers
// a key. A shared journey already under way carries on; anything else in the
// session (a team's request) is dropped.
const newKeyController = {
  selectModel: {
    get: {
      options: { validate: { query: startQuerySchema } },
      async handler (request, h) {
        const { modelSlug } = request.query

        // The backend decides what can be tried on your own, so a model it
        // does not offer is refused here rather than carried into the journey.
        if (modelSlug) {
          if (!(await findTryableModel(request, modelSlug))) {
            return keyNotFound(h)
          }

          setPendingAccess(request, { accessType: SHARED, modelSlug })

          return h.redirect(NEW_KEY_DETAILS_URL)
        }

        let pendingAccess = sharedJourney(request)

        if (!pendingAccess) {
          pendingAccess = { accessType: SHARED }
          setPendingAccess(request, pendingAccess)
        }

        const items = await listTryableModels(request)

        return h.view('keys/new/model', {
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
              .view('keys/new/model', {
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
      async handler (request, h) {
        const pendingAccess = sharedJourney(request)

        if (!pendingAccess) {
          return redirectToStart(h)
        }

        // A form can post any slug, so the backend's own list of what can be
        // tried on your own decides, as it does for a model's page.
        const { modelSlug } = request.payload

        if (!(await findTryableModel(request, modelSlug))) {
          return keyNotFound(h)
        }

        setPendingAccess(request, { ...pendingAccess, modelSlug })

        return h.redirect(NEW_KEY_DETAILS_URL).code(statusCodes.seeOther)
      }
    }
  },

  details: {
    get: {
      options: { ext: limitsExt },
      async handler (request, h) {
        const pendingAccess = sharedJourney(request)

        if (!pendingAccess?.modelSlug) {
          return redirectToStart(h)
        }

        const modelDisplayName = await getModelDisplayName(
          request,
          pendingAccess.modelSlug
        )
        const heading = detailsHeading(modelDisplayName)

        return h.view('keys/new/details', {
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
            const pendingAccess = sharedJourney(request)
            const modelDisplayName = await getModelDisplayName(
              request,
              pendingAccess?.modelSlug
            )
            const heading = detailsHeading(modelDisplayName)

            return h
              .view('keys/new/details', {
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
        const pendingAccess = sharedJourney(request)

        if (!pendingAccess?.modelSlug) {
          return redirectToStart(h)
        }

        setPendingAccess(request, {
          ...pendingAccess,
          purpose: request.payload.purpose ?? ''
        })

        return h.redirect(NEW_KEY_CHECK_URL).code(statusCodes.seeOther)
      }
    }
  },

  check: {
    get: {
      async handler (request, h) {
        const pendingAccess = sharedJourney(request)

        if (!pendingAccess?.modelSlug) {
          return redirectToStart(h)
        }

        const model = await apiClient(request).get(
          modelPath(pendingAccess.modelSlug)
        )

        return h.view('keys/new/check', {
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
        const pendingAccess = sharedJourney(request)
        const sessionUser = getSessionUser(request)

        if (!pendingAccess?.modelSlug) {
          return redirectToStart(h)
        }

        // Session can legitimately expire mid-journey (B06 acceptance
        // criteria): send the person back to the start of the flow.
        if (!sessionUser) {
          return redirectToStart(h)
        }

        // The model is read before the key is made: a model that cannot be
        // read must not leave a key whose secret is never shown.
        const model = await apiClient(request).get(
          modelPath(pendingAccess.modelSlug)
        )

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

          setIssuedCredential(request, { credential, secret, model })
          // The journey is done: the next one starts with nothing ticked.
          clearPendingAccess(request)

          return h.redirect(NEW_KEY_READY_URL).code(statusCodes.seeOther)
        } catch (error) {
          if (error instanceof ApiError) {
            return h
              .view('keys/new/check', {
                pageTitle: `Error: ${CHECK_ANSWERS_TITLE}`,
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

  ready: {
    get: {
      handler (request, h) {
        // The slot is shared with a key shown again (/keys/{id}/revealed) and a
        // team's secrets, which have their own pages; only a key just made,
        // with its model, is shown here.
        const issued = takeIssuedCredentialIf(
          request,
          (result) => Boolean(result.credential && result.model)
        )

        if (!issued) {
          return h.redirect(KEYS_URL)
        }

        const { endpoint, requestBody } = buildGatewayRequest(
          issued.model,
          credentialEnvironment(issued.credential)
        )

        return h
          .view('keys/ready', {
            pageTitle: 'Your key is ready',
            panelTitle: 'Your key is ready',
            model: issued.model,
            secret: issued.secret,
            summaryRows: buildReadyRows(
              issued.model,
              endpoint,
              issued.credential.expiresAt
            ),
            endpoint,
            requestBody
          })
          .header('cache-control', 'no-store')
      }
    }
  }
}

function buildReadyRows (model, endpoint, expiresAt) {
  const requestsPerMinute = model.limitsDefault?.requestsPerMinute

  return [
    { key: { text: 'Endpoint' }, value: { text: endpoint } },
    { key: { text: 'Deployment name' }, value: { text: model.deploymentName } },
    { key: { text: 'API version' }, value: { text: model.apiVersion } },
    ...(requestsPerMinute
      ? [
          {
            key: { text: 'Limit' },
            value: { text: `${requestsPerMinute} requests a minute` }
          }
        ]
      : []),
    ...(expiresAt
      ? [{ key: { text: 'Expires' }, value: { text: formatDate(expiresAt) } }]
      : [])
  ]
}

function errorMessageForCode (error, model) {
  if (error.code === 'active-credential-exists') {
    return 'You already have an active key for this model'
  }

  if (error.code === 'credential-expired-use-renew') {
    return (
      'Your key for this model has expired. Renew it instead of ' +
      'requesting a new one.'
    )
  }

  if (error.code === 'model-not-eligible') {
    return 'This model is not available to try on your own'
  }

  if (error.code === 'model-not-deployed') {
    return `${model.displayName} is not available to try on your own yet`
  }

  if (error.code === 'model-not-granted') {
    return 'You do not have access to this model'
  }

  if (
    error.code === 'upstream-unavailable' ||
    error.code === 'research-deployments-unavailable'
  ) {
    return 'We could not issue a key right now. Try again.'
  }

  return error.message
}

export {
  newKeyController
}
