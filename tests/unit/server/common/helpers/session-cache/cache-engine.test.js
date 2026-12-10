import { Engine as CatboxMemory } from '@hapi/catbox-memory'
import { Engine as CatboxRedis } from '@hapi/catbox-redis'
import { vi } from 'vitest'

import { config } from '../../../../../../src/config/config.js'
import { getCacheEngine } from
  '../../../../../../src/server/common/helpers/session-cache/cache-engine.js'

const mockLoggerInfo = vi.fn()
const mockLoggerError = vi.fn()

vi.mock('ioredis', () => ({
  ...vi.importActual('ioredis'),
  Cluster: vi.fn(function () {
    return { on: () => ({}) }
  }),
  Redis: vi.fn(function () {
    return { on: () => ({}) }
  })
}))
vi.mock('@hapi/catbox-redis')
vi.mock('@hapi/catbox-memory')
vi.mock(
  '../../../../../../src/server/common/helpers/logging/logger.js',
  () => ({
    createLogger: () => ({
      info: (...args) => mockLoggerInfo(...args),
      error: (...args) => mockLoggerError(...args)
    })
  })
)

describe('getting the cache engine', () => {
  const isProduction = config.get('isProduction')

  afterEach(() => {
    config.set('isProduction', isProduction)
  })
  describe('When Redis cache engine has been requested', () => {
    beforeEach(() => {
      getCacheEngine('redis')
    })

    test('sets up the Redis cache', () => {
      expect(CatboxRedis).toHaveBeenCalledWith(expect.any(Object))
    })

    test('logs the expected Redis message', () => {
      expect(mockLoggerInfo).toHaveBeenCalledWith('Using Redis session cache')
    })
  })

  describe('When In memory cache engine has been requested', () => {
    beforeEach(() => {
      getCacheEngine()
    })

    test('sets up the in-memory cache', () => {
      expect(CatboxMemory).toHaveBeenCalledTimes(1)
    })

    test('logs the expected CatBox memory message', () => {
      expect(mockLoggerInfo).toHaveBeenCalledWith(
        'Using Catbox Memory session cache'
      )
    })
  })

  describe(
    'When In memory cache engine ' + 'has been requested in Production',
    () => {
      beforeEach(() => {
        config.set('isProduction', true)
        getCacheEngine()
      })

      test('logs the production warning', () => {
        expect(mockLoggerError).toHaveBeenCalledWith(
          'Catbox Memory is for local development only, it should not ' +
            'be used in production!'
        )
      })

      test('sets up the in-memory cache', () => {
        expect(CatboxMemory).toHaveBeenCalledTimes(1)
      })

      test('logs the expected message', () => {
        expect(mockLoggerInfo).toHaveBeenCalledWith(
          'Using Catbox Memory session cache'
        )
      })
    }
  )
})
