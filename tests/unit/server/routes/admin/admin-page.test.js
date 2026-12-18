import { ApiError } from
  '../../../../../src/server/common/helpers/api-client.js'
import {
  adminDeploymentUrl,
  adminTabs,
  isCallFailure
} from '../../../../../src/server/routes/admin/admin-page.js'

describe('whether a call failed', () => {
  test.each([
    [500, true],
    [502, true],
    [409, true],
    [400, false],
    [403, false],
    [404, false]
  ])(
    'says an ApiError with status %i is a failure to repeat: %s',
    (statusCode, expected) => {
      expect(isCallFailure(new ApiError({ statusCode, code: 'x' }))).toBe(
        expected
      )
    }
  )

  test('says an error that is not the backend’s is not', () => {
    expect(isCallFailure(new Error('boom'))).toBe(false)
  })
})

describe('the admin tabs', () => {
  test(
    'lists Teams, Team deployments, Platform deployments, Usage and ' +
      'Audit log, in that order',
    () => {
      expect(adminTabs('teams')).toEqual([
        { text: 'Teams', href: '/admin/teams', current: true, active: false },
        {
          text: 'Team deployments',
          href: '/admin/deployments',
          current: false,
          active: false
        },
        {
          text: 'Platform deployments',
          href: '/admin/platform',
          current: false,
          active: false
        },
        { text: 'Usage', href: '/admin/usage', current: false, active: false },
        {
          text: 'Audit log',
          href: '/admin/audit',
          current: false,
          active: false
        }
      ])
    }
  )

  test('marks the section active, not current, for a page inside it', () => {
    const tabs = adminTabs('teams', { within: true })

    expect(tabs.map(({ current }) => current)).toEqual(Array(5).fill(false))
    expect(tabs.map(({ active }) => active)).toEqual([
      true,
      false,
      false,
      false,
      false
    ])
  })

  test('marks Team deployments as the current one on its pages', () => {
    expect(adminTabs('deployments').map(({ current }) => current)).toEqual([
      false,
      true,
      false,
      false,
      false
    ])
  })

  test('marks Platform deployments as the current one on its pages', () => {
    expect(adminTabs('platform').map(({ current }) => current)).toEqual([
      false,
      false,
      true,
      false,
      false
    ])
  })

  test('marks Usage as the current one on its own page', () => {
    expect(adminTabs('usage').map(({ current }) => current)).toEqual([
      false,
      false,
      false,
      true,
      false
    ])
  })

  test('marks Audit log as the current one on its own page', () => {
    expect(adminTabs('audit').map(({ current }) => current)).toEqual([
      false,
      false,
      false,
      false,
      true
    ])
  })
})

describe('the admin deployment URL', () => {
  test('names the team and the environment, each escaped', () => {
    expect(adminDeploymentUrl('team-1', 'infradev')).toBe(
      '/admin/deployments/team-1/infradev'
    )
    expect(adminDeploymentUrl('team 1/x', 'a b')).toBe(
      '/admin/deployments/team%201%2Fx/a%20b'
    )
  })
})
