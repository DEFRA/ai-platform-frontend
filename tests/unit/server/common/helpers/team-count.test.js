import { apiClient } from
  '../../../../../src/server/common/helpers/api-client.js'
import { getSessionUser } from
  '../../../../../src/server/common/helpers/session.js'
import { countTeamsForTeamBar } from
  '../../../../../src/server/common/helpers/team-count.js'

vi.mock('../../../../../src/server/common/helpers/api-client.js', () => ({
  apiClient: vi.fn()
}))
vi.mock('../../../../../src/server/common/helpers/session.js', () => ({
  getSessionUser: vi.fn()
}))

const CONTINUE = Symbol('continue')
const h = { continue: CONTINUE }

function requestFor ({
  variety = 'view',
  context = { team: { name: 'Flood risk mapping' } },
  path = '/teams/flood-risk-mapping'
} = {}) {
  return {
    path,
    app: {},
    logger: { warn: vi.fn() },
    response: { variety, source: { context } }
  }
}

describe('counting the teams for the team bar', () => {
  let get

  beforeEach(() => {
    get = vi.fn().mockResolvedValue({ items: [{}, {}] })
    apiClient.mockReturnValue({ get })
    getSessionUser.mockReturnValue({ displayName: 'Test User' })
  })

  test('counts the person\'s teams for a team page', async () => {
    const request = requestFor()

    expect(await countTeamsForTeamBar(request, h)).toBe(CONTINUE)
    expect(get).toHaveBeenCalledWith('/v1/teams')
    expect(request.app.teamCount).toBe(2)
  })

  test.each([
    ['a response that is not a view', { variety: 'plain' }],
    ['a view with no team', { context: {} }],
    ['a view with no context', { context: null }],
    ['an admin page', { path: '/admin/teams/team-1' }]
  ])('does not read the teams for %s', async (_, options) => {
    const request = requestFor(options)

    expect(await countTeamsForTeamBar(request, h)).toBe(CONTINUE)
    expect(get).not.toHaveBeenCalled()
    expect(request.app.teamCount).toBeUndefined()
  })

  test('does not read the teams for someone not signed in', async () => {
    getSessionUser.mockReturnValue(undefined)
    const request = requestFor()

    await countTeamsForTeamBar(request, h)

    expect(get).not.toHaveBeenCalled()
  })

  test('logs and leaves the count out when teams fail', async () => {
    get.mockRejectedValue(new Error('down'))
    const request = requestFor()

    expect(await countTeamsForTeamBar(request, h)).toBe(CONTINUE)
    expect(request.app.teamCount).toBeUndefined()
    expect(request.logger.warn).toHaveBeenCalledOnce()
  })
})
