import createFetchMock from 'vitest-fetch-mock'

import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { ApiError } from
  '../../../../../src/server/common/helpers/api-client.js'
import {
  isForbidden,
  isNotFound,
  isNotYours,
  loadTeamForView,
  teamNotFoundView,
  teamTabs,
  teamUrl,
  teamUsageUrl
} from '../../../../../src/server/routes/teams/team-view.js'

const fetchMock = createFetchMock(vi)
fetchMock.enableMocks()

const team = { _id: 'team-1', slug: 'flood-risk-team', name: 'Flood Risk Team' }

function requestFor (userId) {
  const session = {
    user: { id: userId },
    tokens: {
      accessToken: 'user-access-token',
      refreshToken: 'user-refresh-token',
      expiresAt: Date.now() + 60 * 60 * 1000
    }
  }

  return {
    headers: {},
    yar: { get: (key) => session[key] }
  }
}

describe('the team URL', () => {
  test('is the team’s slug, never its id', () => {
    expect(teamUrl(team)).toBe('/teams/flood-risk-team')
  })

  test('escapes a slug that is not safe in an address', () => {
    expect(teamUrl({ slug: 'a/b?c' })).toBe('/teams/a%2Fb%3Fc')
  })
})

describe('the team’s Usage URL', () => {
  test('is under the team itself, not one environment', () => {
    expect(teamUsageUrl('flood-risk-team')).toBe(
      '/teams/flood-risk-team/usage'
    )
  })
})

describe('the team menu', () => {
  test.each(['overview', 'environments', 'usage', 'members', 'details'])(
    'lists Overview, Environments, Usage, Members and Details, with ' +
      'only %s current',
    (current) => {
      const tabs = teamTabs(team, current)

      expect(tabs.map(({ text }) => text)).toEqual([
        'Overview',
        'Environments',
        'Usage',
        'Members',
        'Details'
      ])
      expect(tabs.map(({ href }) => href)).toEqual([
        '/teams/flood-risk-team',
        '/teams/flood-risk-team/environments',
        '/teams/flood-risk-team/usage',
        '/teams/flood-risk-team/members',
        '/teams/flood-risk-team/details'
      ])
      expect(tabs.filter((tab) => tab.current).map(({ text }) => text)).toEqual(
        [current[0].toUpperCase() + current.slice(1)]
      )
    }
  )

  test('keeps a slug that is not safe in an address safe', () => {
    expect(teamTabs({ slug: 'a/b?c' }, 'overview')[1].href).toBe(
      '/teams/a%2Fb%3Fc/environments'
    )
  })

  test.each(['overview', 'environments', 'usage', 'members', 'details'])(
    'marks %s active, not current, for a page inside it',
    (key) => {
      const tabs = teamTabs(team, key, { within: true })

      expect(tabs.filter((tab) => tab.current)).toEqual([])
      expect(
        tabs.filter((tab) => tab.active).map(({ text }) => text)
      ).toEqual([key[0].toUpperCase() + key.slice(1)])
    }
  )

  test('marks nothing active for the page itself', () => {
    expect(teamTabs(team, 'members').filter((tab) => tab.active)).toEqual([])
  })
})

describe('the team not found view', () => {
  test('is a 404 that does not say whether the team exists', () => {
    const code = vi.fn()
    const h = { view: vi.fn(() => ({ code })) }

    teamNotFoundView(h)

    expect(h.view).toHaveBeenCalledWith(
      'error/index',
      {
        pageTitle: 'Page not found',
        heading: 'Page not found',
        errorKind: 'not-found'
      }
    )
    expect(code).toHaveBeenCalledWith(statusCodes.notFound)
  })
})

describe('recognising forbidden and not found errors', () => {
  test('read the status of an API error, and nothing else', () => {
    const forbidden = new ApiError({ statusCode: 403, code: 'admin-required' })
    const missing = new ApiError({ statusCode: 404, code: 'not-found' })

    expect(isForbidden(forbidden)).toBe(true)
    expect(isForbidden(missing)).toBe(false)
    expect(isNotFound(missing)).toBe(true)
    expect(isNotFound(forbidden)).toBe(false)
    expect(isNotFound(new Error('404'))).toBe(false)
  })
})

describe('a team that is not the person’s to see', () => {
  test('is a 403 or a 404 from the backend, the same answer to them', () => {
    expect(isNotYours(new ApiError({ statusCode: 403, code: 'x' }))).toBe(true)
    expect(isNotYours(new ApiError({ statusCode: 404, code: 'x' }))).toBe(true)
  })

  test('is not any other failure', () => {
    expect(isNotYours(new ApiError({ statusCode: 500, code: 'x' }))).toBe(false)
    expect(isNotYours(new Error('404'))).toBe(false)
  })
})

describe('loading a team for a view', () => {
  beforeEach(() => {
    fetchMock.resetMocks()
  })

  function respondWith (members, extra = {}) {
    fetchMock.mockResponseOnce(JSON.stringify({ team, members, ...extra }))
  }

  const admin = (overrides) => ({
    userId: 'user-1',
    role: 'admin',
    status: 'active',
    ...overrides
  })
  const colleague = (overrides) => ({
    userId: 'user-2',
    email: 'colleague@defra.gov.uk',
    role: 'user',
    status: 'active',
    ...overrides
  })

  test('reads the team by the slug it is given, as the person', async () => {
    respondWith([admin()])

    await loadTeamForView(requestFor('user-1'), 'flood-risk-team')

    const [url, init] = fetchMock.mock.calls.at(-1)

    expect(url).toContain('/v1/teams/flood-risk-team')
    expect(init.headers).not.toHaveProperty('x-user-id')
  })

  test(
    'keeps the environments the ' + 'backend gives with their limits',
    async () => {
      const environments = [{ environment: 'infradev', limits: {} }]

      respondWith([admin()], { environments })

      const result = await loadTeamForView(
        requestFor('user-1'),
        'flood-risk-team'
      )

      expect(result.environments).toEqual(environments)
    }
  )

  test(
    'says what is locked: nothing for a team with no lock fields, the ' +
      'team and its environments for a disabled one',
    async () => {
      respondWith([admin()])
      expect((await loadTeamForView(requestFor('user-1'), 'x')).lock).toEqual({
        teamDisabled: false,
        disabledEnvironments: []
      })

      fetchMock.mockResponseOnce(
        JSON.stringify({
          team: {
            ...team,
            status: 'disabled',
            disabledEnvironments: ['infradev']
          },
          members: [admin()]
        })
      )
      expect((await loadTeamForView(requestFor('user-1'), 'x')).lock).toEqual({
        teamDisabled: true,
        disabledEnvironments: ['infradev']
      })
    }
  )

  test(
    'says an active admin is one, and a member or a removed admin is ' + 'not',
    async () => {
      respondWith([admin()])
      expect((await loadTeamForView(requestFor('user-1'), 'x')).isAdmin).toBe(
        true
      )

      respondWith([admin({ role: 'user' })])
      expect((await loadTeamForView(requestFor('user-1'), 'x')).isAdmin).toBe(
        false
      )

      respondWith([admin({ status: 'removed' })])
      expect((await loadTeamForView(requestFor('user-1'), 'x')).isAdmin).toBe(
        false
      )

      respondWith([colleague()])
      expect((await loadTeamForView(requestFor('user-1'), 'x')).isAdmin).toBe(
        false
      )
    }
  )

  test('leaves out removed members', async () => {
    respondWith([admin(), colleague({ status: 'removed' })])

    const { members } = await loadTeamForView(requestFor('user-1'), 'x')

    expect(members).toHaveLength(1)
  })

  test(
    'masks colleagues’ addresses from ' + 'a member, and shows their own',
    async () => {
      respondWith([
        admin({ userId: 'user-1', role: 'user', email: 'me@defra.gov.uk' }),
        colleague(),
        colleague({ userId: 'user-3', email: 'not-an-address' })
      ])

      const { members } = await loadTeamForView(requestFor('user-1'), 'x')

      expect(members.map(({ email }) => email)).toEqual([
        'me@defra.gov.uk',
        'c********@defra.gov.uk',
        'Hidden'
      ])
    }
  )

  test(
    'masks a colleague’s name that is an address, but not a name or ' +
      'one’s own',
    async () => {
      respondWith([
        admin({
          userId: 'user-1',
          role: 'user',
          displayName: 'me@defra.gov.uk'
        }),
        colleague({ displayName: 'colleague@defra.gov.uk' }),
        colleague({ userId: 'user-3', displayName: 'Priya Raman' }),
        colleague({ userId: 'user-4', displayName: null })
      ])

      const { members } = await loadTeamForView(requestFor('user-1'), 'x')

      expect(members.map(({ displayName }) => displayName)).toEqual([
        'me@defra.gov.uk',
        'c********@defra.gov.uk',
        'Priya Raman',
        null
      ])
    }
  )

  test('shows an admin every name as it is', async () => {
    respondWith([admin(), colleague({ displayName: 'colleague@defra.gov.uk' })])

    const { members } = await loadTeamForView(requestFor('user-1'), 'x')

    expect(members[1].displayName).toBe('colleague@defra.gov.uk')
  })
  test('shows every address to an admin', async () => {
    respondWith([admin(), colleague()])

    const { members } = await loadTeamForView(requestFor('user-1'), 'x')

    expect(members[1].email).toBe('colleague@defra.gov.uk')
  })

  test('says which member is the person', async () => {
    respondWith([admin({ _id: 'm-1' }), colleague({ _id: 'm-2' })])

    const [self, other] = (await loadTeamForView(requestFor('user-1'), 'x'))
      .members

    expect(self.isYou).toBe(true)
    expect(other.isYou).toBe(false)
  })
})
