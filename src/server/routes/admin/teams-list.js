import { apiClient } from '../../common/helpers/api-client.js'
import { environmentName } from '../../common/helpers/environment-names.js'
import {
  buildPagination as buildPages,
  isBadPage
} from '../../common/helpers/pagination.js'
import { teamStatusTag } from '../../common/helpers/team-status.js'
import { ADMIN_TEAMS_URL, adminTeamUrl } from './admin-page.js'

// What the backend accepts in the list's query, so the page can say which
// part it refused.
const STATUS_FILTERS = [
  { value: '', text: 'All statuses' },
  { value: 'active', text: 'Active' },
  { value: 'disabled', text: 'Disabled' },
  { value: 'pending-removal', text: 'Pending removal' }
]

const FIELDS = ['search', 'status', 'page']

/**
 * What the person asked for, as the backend is to be asked: only the three
 * things the list takes, and only when each is given as one value. The
 * backend checks them; nothing is decided here.
 * @param {Record<string, unknown>} query - The request's query.
 * @returns {{search?: string, status?: string, page?: string}}
 */
function listQuery (query) {
  return Object.fromEntries(
    FIELDS.flatMap((field) => {
      const value = typeof query[field] === 'string' ? query[field].trim() : ''

      return value ? [[field, value]] : []
    })
  )
}

/**
 * The address of a page of the list with the filters given.
 * @param {{search?: string, status?: string}} filters
 * @param {number} [page]
 * @returns {string}
 */
function listUrl ({ search, status }, page = 1) {
  const params = new URLSearchParams()

  if (search) {
    params.set('search', search)
  }

  if (status) {
    params.set('status', status)
  }

  if (page > 1) {
    params.set('page', String(page))
  }

  const text = params.toString()

  return text ? `${ADMIN_TEAMS_URL}?${text}` : ADMIN_TEAMS_URL
}

/**
 * The GOV.UK pagination for the list, or null when one page holds everything.
 * @param {{page: number, pageSize: number, total: number}} result
 * @param {{search?: string, status?: string}} filters
 * @returns {object | null}
 */
function buildPagination (result, filters) {
  return buildPages(result, (number) => listUrl(filters, number))
}

/**
 * One row of the list.
 * @param {{id: string, name: string, status?: string, environments: string[],
 *   memberCount: number}} team
 * @returns {object}
 */
function buildTeamRow (team) {
  return {
    name: team.name,
    href: adminTeamUrl(team),
    status: teamStatusTag(team.status),
    environments:
      team.environments.length > 0
        ? team.environments.map(environmentName).join(', ')
        : 'None',
    memberCount: team.memberCount
  }
}

/**
 * Reads a page of the teams for a Platform Admin.
 * @param {import('@hapi/hapi').Request} request
 * @param {{search?: string, status?: string, page?: string}} query
 * @returns {Promise<{rows: object[], page: number, pageSize: number, total:
 *   number}>}
 */
async function loadAdminTeamList (request, query) {
  const params = new URLSearchParams(query).toString()
  const apiUrl = params ? `/v1/admin/teams?${params}` : '/v1/admin/teams'
  const { teams, page, pageSize, total } = await apiClient(request).get(apiUrl)

  return { rows: teams.map(buildTeamRow), page, pageSize, total }
}

/**
 * What to tell the person when the backend refused the query, on the field it
 * is about. The backend decided; this only says which part is likely wrong.
 * @param {{search?: string, status?: string}} query
 * @param {{search: {min: number, max: number}}} limits - The backend's limits.
 * @returns {{errorSummary: object[], fieldErrors: object}}
 */
function queryErrors ({ search, status, page }, limits) {
  const { min, max } = limits.search
  const searchWrongLength =
    search && (search.length < min || search.length > max)
  const statusUnknown =
    status && !STATUS_FILTERS.some(({ value }) => value === status)

  if (!searchWrongLength && !statusUnknown && isBadPage(page)) {
    // The page is not a field on the form, so the message links to the search
    // field: searching again starts from the first page.
    return {
      errorSummary: [{ text: BAD_PAGE_MESSAGE, href: '#search' }],
      fieldErrors: {}
    }
  }

  if (statusUnknown && !searchWrongLength) {
    const statusText = 'Choose a status from the list'

    return {
      errorSummary: [{ text: statusText, href: '#status' }],
      fieldErrors: { status: { text: statusText } }
    }
  }

  const text = `Search must be ${min} to ${max} characters`

  return {
    errorSummary: [{ text, href: '#search' }],
    fieldErrors: { search: { text } }
  }
}

const BAD_PAGE_MESSAGE =
  'The page number must be a whole number, 1 or more. Search again ' +
  'to start from the first page'

export {
  STATUS_FILTERS,
  listQuery,
  listUrl,
  buildPagination,
  buildTeamRow,
  loadAdminTeamList,
  queryErrors
}
