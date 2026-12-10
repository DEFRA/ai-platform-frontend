import Joi from 'joi'

import { formatLabel } from '../../../config/nunjucks/filters/format-label.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient, ApiError } from '../../common/helpers/api-client.js'
import { researchEnvironment } from '../../common/helpers/environment-names.js'
import { buildGatewayRequest } from '../../common/helpers/gateway-request.js'
import { getResearchDays } from '../../common/helpers/limits.js'
import { pageOfRows } from '../../common/helpers/pagination.js'
import {
  SHOW_OPTIONS,
  TEAM_AVAILABILITY,
  canTry,
  filterByShow,
  groupModels,
  isEligible,
  teamAvailability,
  teamRegion,
  unavailableReason,
  useCasesList,
  useCasesSentence
} from './model-availability.js'

// Anything else in the address (for example an old provider or tier filter)
// is ignored rather than refused.
const listQuerySchema = Joi.object({
  show: Joi.string()
    .valid(...Object.keys(SHOW_OPTIONS))
    .default('all')
}).unknown(true)

const slugParamSchema = Joi.object({
  slug: Joi.string()
    .pattern(/^[a-z0-9-]+$/)
    .required()
}).unknown(false)

function sharedStartUrl (slug) {
  return `/connect/shared/start?modelSlug=${encodeURIComponent(slug)}`
}

function teamStartUrl (slug) {
  return `/connect/team/start?modelSlug=${encodeURIComponent(slug)}`
}

function buildShowItems (selected) {
  return Object.entries(SHOW_OPTIONS).map(([value, text]) => ({
    value,
    text,
    selected: value === selected
  }))
}

function buildModelRow (model) {
  return {
    slug: model.slug,
    displayName: model.displayName,
    goodFor: useCasesList(model.useCases),
    canTry: model.canTry,
    tryUrl: sharedStartUrl(model.slug),
    teamAvailability: model.teamAvailability,
    canAddToTeam: model.teamAvailability === TEAM_AVAILABILITY.inRegions,
    addToTeamUrl: teamStartUrl(model.slug)
  }
}

function forATeamText (model) {
  if (!isEligible(model)) {
    return 'Not available to add to a team yet.'
  }

  const region = teamRegion(model)

  return region
    ? 'A deployment just for your team, in ' +
        `${formatLabel(region.toLowerCase())}. Shared by the team ` +
        'through one client secret.'
    : teamAvailability(model)
}

function onYourOwnText (model, researchDays) {
  return canTry(model)
    ? `A personal key for ${researchDays} days. Requests can be ` +
        'processed in the UK or the EU, so do not use OFFICIAL-SENSITIVE ' +
        'data.'
    : 'Not available to try on your own yet.'
}

function versionText (model) {
  const pinned = 'Pinned, so it will not change under you.'

  return model.version ? `${model.version}. ${pinned}` : pinned
}

function buildUseRows (model, researchDays) {
  return [
    { key: { text: 'For a team' }, value: { text: forATeamText(model) } },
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

// The address of a page of one of the two lists, keeping the choice in "Show"
// and the page of the other list.
function listUrl ({ show, page, notAvailablePage }, changes) {
  const query = new URLSearchParams({
    show,
    page,
    notAvailablePage,
    ...changes
  })

  for (const [name, value] of [...query]) {
    if (
      value === '1' ||
      value === 'undefined' ||
      (name === 'show' && value === 'all')
    ) {
      query.delete(name)
    }
  }

  const text = query.toString()

  return text ? `/models?${text}` : '/models'
}

const modelsController = {
  list: {
    get: {
      options: {
        validate: { query: listQuerySchema }
      },
      async handler (request, h) {
        const { show } = request.query
        const { items } = await apiClient(request).get(
          '/v1/models?includeIneligible=true'
        )
        const { available, notAvailable } = groupModels(items)
        const asked = {
          show,
          page: request.query.page,
          notAvailablePage: request.query.notAvailablePage
        }
        const modelsPage = pageOfRows(
          filterByShow(available, show).map(buildModelRow),
          {
            page: asked.page,
            href: (page) =>
              `${listUrl(asked, { page: String(page) })}#models-table`
          }
        )
        const notAvailablePageOfRows = pageOfRows(
          show === 'all'
            ? notAvailable.map((model) => ({
              key: { text: model.displayName },
              value: { text: model.reason }
            }))
            : [],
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
          researchDays: await getResearchDays(request),
          showItems: buildShowItems(show),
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
              .view('error/index', {
                pageTitle: 'Model not found',
                heading: 'Model not found',
                message: 'This model does not exist or is no longer offered.',
                actionHref: '/models',
                actionText: 'Browse models'
              })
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
