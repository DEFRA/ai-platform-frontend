import { vi } from 'vitest'

const mockReadFileSync = vi.fn()
const mockLoggerError = vi.fn()

vi.mock('node:fs', async () => {
  const nodeFs = await import('node:fs')

  return {
    ...nodeFs,
    readFileSync: () => mockReadFileSync()
  }
})
vi.mock('../../../../../src/server/common/helpers/logging/logger.js', () => ({
  createLogger: () => ({ error: (...args) => mockLoggerError(...args) })
}))
vi.mock(
  import('../../../../../src/config/config.js'),
  async (importOriginal) => {
    const originalModule = await importOriginal()
    return {
      config: {
        get (key) {
          if (key === 'isProduction') return true
          return originalModule.config.get(key)
        }
      }
    }
  }
)

describe('context and cache', () => {
  beforeEach(() => {
    mockReadFileSync.mockReset()
    mockLoggerError.mockReset()
    vi.resetModules()
  })

  describe('the template context', () => {
    const mockRequest = { path: '/' }

    describe('When Vite manifest file read succeeds', () => {
      let contextImport
      let contextResult

      beforeAll(async () => {
        contextImport =
          await import('../../../../../src/config/nunjucks/context/context.js')
      })

      beforeEach(() => {
        // Return JSON string
        mockReadFileSync.mockReturnValue(`{
        "application.js": "javascripts/application.js",
        "stylesheets/application.scss": "stylesheets/application.css"
      }`)

        contextResult = contextImport.context(mockRequest)
      })

      test('provides the expected context', () => {
        expect(contextResult).toEqual({
          assetPath: '/public/assets',
          breadcrumbs: [],
          currentPath: '/',
          getAssetPath: expect.any(Function),
          navigation: [
            {
              current: true,
              text: 'Home',
              href: '/'
            },
            {
              current: false,
              text: 'Model catalogue',
              href: '/models'
            },
            {
              current: false,
              text: 'Help',
              href: '/about'
            }
          ],
          serviceName: 'AI Platform Portal',
          serviceUrl: '/'
        })
      })

      describe('With valid asset path', () => {
        test('provides the expected asset path', () => {
          expect(contextResult.getAssetPath('application.js')).toBe(
            '/public/application.js'
          )
        })
      })

      describe('For a signed-in person', () => {
        const signedIn = (clock) => ({
          path: '/',
          yar: {
            get: (key) => ({ user: { id: 'user-1' }, sessionClock: clock })[key]
          }
        })

        test('gives the pages the time left on each session limit', () => {
          const now = Date.now()
          const { sessionTimeout } = contextImport.context(
            signedIn({ startedAt: now, lastSeenAt: now })
          )

          expect(sessionTimeout).toEqual({
            idleSeconds: 1800,
            maxAgeSeconds: 28800,
            warningSeconds: 120
          })
        })

        test('gives nothing to a signed-out visitor', () => {
          expect(contextResult.sessionTimeout).toBeUndefined()
        })
      })

      describe('With invalid asset path', () => {
        test('provides the expected asset', () => {
          expect(contextResult.getAssetPath('an-image.png')).toBe(
            '/public/an-image.png'
          )
        })
      })
    })

    describe('When Vite manifest file read fails', () => {
      let contextImport

      beforeAll(async () => {
        contextImport =
          await import('../../../../../src/config/nunjucks/context/context.js')
      })

      beforeEach(() => {
        mockReadFileSync.mockReturnValue(new Error('File not found'))

        contextImport.context(mockRequest)
      })

      test('logs that the Vite Manifest file is not available', () => {
        expect(mockLoggerError).toHaveBeenCalledWith(
          'Vite manifest.json not found'
        )
      })
    })
  })

  describe('the template context cache', () => {
    const mockRequest = { path: '/' }
    let contextResult

    describe('Vite manifest file cache', () => {
      let contextImport

      beforeAll(async () => {
        contextImport =
          await import('../../../../../src/config/nunjucks/context/context.js')
      })

      beforeEach(() => {
        // Return JSON string
        mockReadFileSync.mockReturnValue(`{
        "application.js": "javascripts/application.js",
        "stylesheets/application.scss": "stylesheets/application.css"
      }`)

        contextResult = contextImport.context(mockRequest)
      })

      test('reads the manifest file', () => {
        expect(mockReadFileSync).toHaveBeenCalled()
      })

      test('uses the cache', () => {
        expect(mockReadFileSync).not.toHaveBeenCalled()
      })

      test('provides the expected context', () => {
        expect(contextResult).toEqual({
          assetPath: '/public/assets',
          breadcrumbs: [],
          currentPath: '/',
          getAssetPath: expect.any(Function),
          navigation: [
            {
              current: true,
              text: 'Home',
              href: '/'
            },
            {
              current: false,
              text: 'Model catalogue',
              href: '/models'
            },
            {
              current: false,
              text: 'Help',
              href: '/about'
            }
          ],
          serviceName: 'AI Platform Portal',
          serviceUrl: '/'
        })
      })
    })
  })
})
