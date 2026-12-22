import { differenceInCalendarDays } from 'date-fns'

import { apiClient } from '../../common/helpers/api-client.js'
import { datedListDate } from '../../common/helpers/dated-list-date.js'
import { pageOfRows } from '../../common/helpers/pagination.js'
import { buildKeyRows } from '../keys/access-view.js'
import { failedModelItems } from '../teams/attention.js'
import { sortTeamsByName, summariseModels } from '../teams/team-list.js'
import { teamUrl } from '../teams/team-view.js'
import { homeUsageOf } from '../usage/home-usage.js'
import { readUsageSummary } from '../usage/usage-api.js'

// A personal key this close to running out is called out on the page.
const RENEWAL_WARNING_DAYS = 7

// A page of "Your teams", which keeps its place on the home page.
function homeTeamsPageUrl (page) {
  return `/?page=${page}#your-teams`
}

function failedItems ({ team, deployments }, modelNames) {
  return failedModelItems(
    team,
    deployments,
    modelNames,
    (environment) => `${team.name}, ${environment}`
  )
}

function expiringKeyItems (keyRows) {
  return keyRows
    .filter(
      ({ expired, expiresAt }) =>
        !expired &&
        Boolean(expiresAt) &&
        differenceInCalendarDays(new Date(expiresAt), new Date()) <=
          RENEWAL_WARNING_DAYS
    )
    .map((key) => ({
      date: datedListDate(key.expiresAt),
      text: `Your ${key.modelDisplayName} key expires`,
      href: '/keys',
      context: 'Renew it to keep using it'
    }))
}

/**
 * What needs the person's attention (spec 01), as a dated list: a model that
 * could not be set up, calls refused for going over a limit (`refused`, from
 * usage), and a personal key that expires within 7 days. Empty when nothing
 * does, and the page then leaves the section out.
 * @param {Array<{team: object, deployments: object[]}>} teamReads - Each of
 *   the person's teams with its deployments.
 * @param {object[]} keyRows - The person's own keys, as on Your keys.
 * @param {Record<string, string>} modelNames - Display names by slug.
 * @param {object[]} [refused] - Items for refused calls.
 * @returns {Array<{date: string, text: string, href: string, context:
 *   string}>}
 */
function buildAttention (teamReads, keyRows, modelNames, refused = []) {
  return [
    ...teamReads.flatMap((read) => failedItems(read, modelNames)),
    ...refused,
    ...expiringKeyItems(keyRows)
  ]
}

/**
 * One row of "Your teams": the team, linked to its page, what the person is in
 * it, the models it has and the tokens it used this month. What could not be
 * read is null, so the page says so rather than claiming none.
 * @param {{team: object, deployments: object[] | null}} teamRead
 * @param {Record<string, string>} modelNames - Display names by slug.
 * @param {{value: string, isMock: boolean} | null} tokenInfo - Tokens this
 *   month, as text, and whether that usage is made-up test data.
 * @returns {{name: string, slug: string, href: string, role: string, models:
 *   object[] | null, tokens: string | null, tokensAreMock: boolean}}
 */
function buildTeamRow ({ team, deployments }, modelNames, tokenInfo) {
  return {
    name: team.name,
    // Kept only to break a tie in `sortTeamsByName`; the page does not show it.
    slug: team.slug,
    href: teamUrl(team),
    role: team.role === 'admin' ? 'Admin' : 'Member',
    models: deployments ? summariseModels(deployments, modelNames) : null,
    tokens: tokenInfo?.value ?? null,
    tokensAreMock: tokenInfo?.isMock ?? false
  }
}

function modelNamesFrom (catalogue) {
  return Object.fromEntries(
    (catalogue?.items ?? []).map((model) => [model.slug, model.displayName])
  )
}

function logFailed (request, read, message) {
  if (read.status === 'rejected') {
    request.logger.warn({ err: read.reason }, message)
  }
}

// The four first reads, together; each one that fails is logged and left
// as a rejected read for the caller to leave out.
async function readHomeBasics (request, client) {
  const [teamsRead, credentialsRead, catalogueRead, usageRead] =
    await Promise.allSettled([
      client.get('/v1/teams'),
      client.get('/v1/credentials'),
      client.get('/v1/models?includeIneligible=true'),
      readUsageSummary(request)
    ])

  logFailed(request, teamsRead, 'Could not read the teams for the home page')
  logFailed(
    request,
    credentialsRead,
    'Could not read the keys for the home page'
  )
  logFailed(
    request,
    catalogueRead,
    'Could not read the model names for the home page'
  )
  logFailed(request, usageRead, 'Could not read the usage for the home page')

  return { teamsRead, credentialsRead, catalogueRead, usageRead }
}

// Every team is read (what needs attention looks across all of them); the
// table shows 10 to a page, A to Z.
function teamsPageOf (request, teamReads, modelNames, tokensBySlug) {
  const rows = sortTeamsByName(
    teamReads.map((teamRead) =>
      buildTeamRow(
        teamRead,
        modelNames,
        tokensBySlug.get(teamRead.team.slug) ?? null
      )
    )
  )

  return pageOfRows(rows, {
    page: request.query?.page,
    href: homeTeamsPageUrl
  })
}

/**
 * Everything the signed-in home page shows, from the person's teams (one read
 * of each team's deployments, D9), their credentials, the catalogue for names
 * and their usage this month. Each part is best-effort: one that cannot be
 * read says so, and the rest still shows, so a backend hiccup never takes the
 * front door down.
 * @param {import('@hapi/hapi').Request} request
 * @returns {Promise<{attention: object[], teams: object[] | null, teamsPage:
 *   object | null}>}
 */
async function loadHomeView (request) {
  const client = apiClient(request)
  const { teamsRead, credentialsRead, catalogueRead, usageRead } =
    await readHomeBasics(request, client)
  const modelNames = modelNamesFrom(catalogueRead.value)
  const usage = usageRead.value
    ? homeUsageOf(usageRead.value)
    : { attention: [], tokensBySlug: new Map() }
  const teams = teamsRead.value?.items ?? null
  const deploymentReads = await Promise.allSettled(
    (teams ?? []).map((team) =>
      client.get(`/v1/teams/${encodeURIComponent(team.slug)}/deployments`)
    )
  )

  deploymentReads.forEach((read) =>
    logFailed(request, read, 'Could not read a team’s models for the home page')
  )

  const teamReads = (teams ?? []).map((team, index) => ({
    team,
    deployments: deploymentReads[index].value?.items ?? null
  }))
  const keyRows = credentialsRead.value
    ? buildKeyRows(credentialsRead.value.items, modelNames)
    : []
  const teamsPage = teams
    ? teamsPageOf(request, teamReads, modelNames, usage.tokensBySlug)
    : null

  return {
    attention: buildAttention(
      teamReads.filter(({ deployments }) => deployments),
      keyRows,
      modelNames,
      usage.attention
    ),
    teams: teamsPage?.rows ?? null,
    teamsPage
  }
}

export {
  buildAttention,
  buildTeamRow,
  loadHomeView
}
