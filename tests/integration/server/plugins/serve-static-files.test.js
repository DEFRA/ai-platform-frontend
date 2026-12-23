import { statusCodes } from
  '../../../../src/server/common/constants/status-codes.js'
import { startServer } from
  '../../../../src/server/common/helpers/start-server.js'

// The configuration reads the port when it is first imported, so this is set
// before the imports above, which are loaded with the file. A dedicated port
// stops this suite clashing with a developer's own server or other test
// files started on the default port.
vi.hoisted(() => vi.stubEnv('PORT', '3098'))

describe('serving static files', () => {
  let server

  describe('When secure context is disabled', () => {
    beforeEach(async () => {
      server = await startServer()
    })

    afterEach(async () => {
      await server.stop({ timeout: 0 })
    })

    test('serves the favicon', async () => {
      const { statusCode } = await server.inject({
        method: 'GET',
        url: '/favicon.ico'
      })

      expect(statusCode).toBe(statusCodes.noContent)
    })
  })
})
