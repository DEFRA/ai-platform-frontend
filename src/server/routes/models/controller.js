import Joi from 'joi'

import { formatLabel } from '../../../config/nunjucks/filters/format-label.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import { researchEnvironment } from '../../common/helpers/environment-names.js'
import { buildGatewayRequest } from '../../common/helpers/gateway-request.js'
import { getResearchDays } from '../../common/helpers/limits.js'
import { notFoundPage } from '../../common/helpers/not-found-page.js'
import { pageOfRows } from '../../common/helpers/pagination.js'
import { NEW_KEY_URL } from '../keys/key-urls.js'
import {
  TEAM_AVAILABILITY,
  canTry,
  groupModels,
  isEligible,
  teamAvailability,
  teamRegion,
  unavailableReason,
  useCasesList,
  useCasesSentence
} from './model-availability.js'

const slugParamSchema = Joi.object({
  slug: Joi.string()
    .pattern(/^[a-z0-9-]+$/)
    .required()
}).unknown(false)

const YES = 'Yes'
const NOT_YET = 'Not yet'

function sharedStartUrl (slug) {
  return `${NEW_KEY_URL}?modelSlug=${encodeURIComponent(slug)}`
}

function teamStartUrl (slug) {
  return `/connect/team/start?modelSlug=${encodeURIComponent(slug)}`
}

// A row of the catalogue: the model, what it is good for, and whether a team
// or a person on their own can have it.
function buildModelRow (model) {
  return {
    slug: model.slug,
    displayName: model.displayName,
    goodFor: useCasesList(model.useCases),
    forATeam:
      model.teamAvailability === TEAM_AVAILABILITY.inRegions ? YES : NOT_YET,
    onYourOwn: model.canTry ? YES : NOT_YET
  }
}

function inATeamText (model) {
  if (!isEligible(model)) {
    return 'Not available to add to a team yet.'
  }

  const region = teamRegion(model)

  return region
    ? `A deployment for your team, in ${formatLabel(region.toLowerCase())}.`
    : teamAvailability(model)
}

function onYourOwnText (model, researchDays) {
  return canTry(model)
    ? `A key for ${researchDays} days. Calls may run in the UK or the EU, ` +
        'so do not send OFFICIAL-SENSITIVE data.'
    : 'Not available to try on your own yet.'
}

function versionText (model) {
  const unchanging = 'It will not change.'

  return model.version ? `${model.version}. ${unchanging}` : unchanging
}

function buildUseRows (model, researchDays) {
  return [
    { key: { text: 'In a team' }, value: { text: inATeamText(model) } },
    {
      key: { text: 'On your own' },
      value: { text: onYourOwnText(model, researchDays) }
    },
    { key: { text: 'Version' }, value: { text: versionText(model) } }
  ]
}

// The model's page reads one model, which does not say whether it can be tried
// on your own; the list does, so ask it for the same model.
async function researchAvailableOf (request, slug) {
  const { items } = await apiClient(request).get(
    '/v1/models?includeIneligible=true'
  )

  return items.find((item) => item.slug === slug)?.researchAvailable
}

// The address of a page of one of the two lists, keeping the page of the
// other list.
function listUrl ({ page, notAvailablePage }, changes) {
  const query = new URLSearchParams({ page, notAvailablePage, ...changes })

  for (const [name, value] of [...query]) {
    if (value === '1' || value === 'undefined') {
      query.delete(name)
    }
  }

  const text = query.toString()

  return text ? `/models?${text}` : '/models'
}

const modelsController = {
  list: {
    get: {
      async handler (request, h) {
        const { items } = await apiClient(request).get(
          '/v1/models?includeIneligible=true'
        )
        const { available, notAvailable } = groupModels(items)
        const asked = {
          page: request.query.page,
          notAvailablePage: request.query.notAvailablePage
        }
        const modelsPage = pageOfRows(available.map(buildModelRow), {
          page: asked.page,
          href: (page) =>
            `${listUrl(asked, { page: String(page) })}#models-table`
        })
        const notAvailablePageOfRows = pageOfRows(
          notAvailable.map((model) => ({
            key: { text: model.displayName },
            value: { text: model.reason }
          })),
          {
            page: asked.notAvailablePage,
            href: (page) =>
              `${listUrl(asked, { notAvailablePage: String(page) })}` +
              '#models-not-available-heading'
          }
        )

        return h.view('models/index', {
          pageTitle: 'Model catalogue',
          heading: 'Model catalogue',
          models: modelsPage.rows,
          modelsPage,
          notAvailableRows: notAvailablePageOfRows.rows,
          notAvailablePage: notAvailablePageOfRows
        })
      }
    }
  },

  detail: {
    get: {
      options: {
        validate: { params: slugParamSchema }
      },
      async handler (request, h) {
        const { slug } = request.params

        let model
        try {
          model = await apiClient(request).get(`/v1/models/${slug}`)
        } catch (error) {
          if (
            error instanceof ApiError &&
            error.statusCode === statusCodes.notFound
          ) {
            return h
              .view('error/index', notFoundPage())
              .code(statusCodes.notFound)
          }

          throw error
        }

        const eligible = isEligible(model)
        const tryable = {
          ...model,
          researchAvailable: await researchAvailableOf(request, slug)
        }

        return h.view('models/detail', {
          pageTitle: model.displayName,
          heading: model.displayName,
          provider: formatLabel(model.provider),
          goodFor: useCasesSentence(model.useCases),
          eligible,
          statusReason: eligible ? undefined : unavailableReason(model),
          canAddToTeam:
            eligible && teamAvailability(model) === TEAM_AVAILABILITY.inRegions,
          addToTeamUrl: teamStartUrl(model.slug),
          canTry: canTry(tryable),
          tryUrl: sharedStartUrl(model.slug),
          useRows: buildUseRows(tryable, await getResearchDays(request)),
          ...buildGatewayRequest(model, researchEnvironment())
        })
      }
    }
  }
}

export {
  modelsController
}
