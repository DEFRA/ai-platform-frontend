import hapi from '@hapi/hapi'
import { vi } from 'vitest'

import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { startServer } from
  '../../../../../src/server/common/helpers/start-server.js'
import * as createServerImport from '../../../../../src/server/server.js'

// The configuration reads the port when it is first imported, so this is set
// before the imports above, which are loaded with the file. Importing the
// whole server inside `beforeAll` put its load time (seconds, and more with
// coverage and many test files at once) inside the hook's 30 second limit.
vi.hoisted(() => vi.stubEnv('PORT', '3097'))

describe('starting the server', () => {
  let createServerSpy
  let hapiServerSpy

  beforeAll(() => {
    createServerSpy = vi.spyOn(createServerImport, 'createServer')
    hapiServerSpy = vi.spyOn(hapi, 'server')
  })

  afterAll(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  describe('When server starts', () => {
    let server

    afterAll(async () => {
      await server.stop({ timeout: 0 })
    })

    test('starts the server', async () => {
      server = await startServer()

      expect(createServerSpy).toHaveBeenCalled()
      expect(hapiServerSpy).toHaveBeenCalled()

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: '/health'
      })

      expect(result).toEqual({ message: 'success' })
      expect(statusCode).toBe(statusCodes.ok)
    })
  })

  describe('When server start fails', () => {
    test('logs failed startup message', async () => {
      createServerSpy.mockRejectedValue(new Error('Server failed to start'))

      await expect(startServer()).rejects.toThrow('Server failed to start')
    })
  })
})
