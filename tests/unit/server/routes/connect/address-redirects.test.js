import { config } from '../../../../../src/config/config.js'
import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { connectMovedAddresses } from
  '../../../../../src/server/routes/connect/address-redirects.js'

describe('old team question redirects', () => {
  const configured = config.get('teamEnvironments')

  afterEach(() => {
    config.set('teamEnvironments', configured)
  })

  test.each([
    ['another person', { userId: 'user-2' }],
    ['another journey', { accessType: 'research' }],
    ['no team', { teamSlug: undefined }],
    ['no environment', { environment: undefined }]
  ])('falls back for %s', (_description, overrides) => {
    config.set('teamEnvironments', ['infradev'])
    const pendingAccess = {
      userId: 'user-1',
      accessType: 'team',
      teamSlug: 'flood-risk-team',
      environment: 'infradev',
      ...overrides
    }
    const request = {
      url: { search: '?source=mail' },
      yar: {
        get: (key) => ({ user: { id: 'user-1' }, pendingAccess })[key],
        clear: vi.fn()
      }
    }
    const response = { code: vi.fn() }
    const h = { redirect: vi.fn(() => response) }

    connectMovedAddresses.check.handler(request, h)

    expect(h.redirect).toHaveBeenCalledWith('/start/team?source=mail')
    expect(response.code).toHaveBeenCalledWith(statusCodes.movedPermanently)
  })
})
