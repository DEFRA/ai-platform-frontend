import Boom from '@hapi/boom'
import { vi } from 'vitest'

import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { ApiError } from '../../../../../src/server/common/helpers/api-error.js'
import { catchAll } from '../../../../../src/server/common/helpers/errors.js'
import { createServer } from '../../../../../src/server/server.js'

describe('error pages', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  test('provides the expected Not Found page', async () => {
    const { result, statusCode } = await server.inject({
      method: 'GET',
      url: '/non-existent-path'
    })

    expect(result).toEqual(
      expect.stringContaining('Page not found | AI Platform Portal')
    )
    expect(statusCode).toBe(statusCodes.notFound)
  })
})

describe('catching an API call the backend refused as unauthorised', () => {
  test(
    'ends the session of a signed-in person even when the page ' +
      'rendered normally, if a call on the request was refused',
    () => {
      const request = {
        response: { statusCode: 200, source: 'page' },
        app: { unauthorised: true },
        path: '/',
        method: 'get',
        url: { search: '' },
        yar: { get: () => ({ id: 'user-1' }), reset: vi.fn() }
      }
      const h = { redirect: vi.fn(() => 'redirected'), continue: 'continue' }

      expect(catchAll(request, h)).toBe('redirected')

      expect(request.yar.reset).toHaveBeenCalledTimes(1)
      expect(h.redirect).toHaveBeenCalledWith('/sign-in?returnTo=%2F')
    }
  )

  test(
    'leaves a visitor who is not signed ' + 'in alone, whatever was refused',
    () => {
      const request = {
        response: { statusCode: 200 },
        app: { unauthorised: true },
        yar: { get: () => undefined, reset: vi.fn() }
      }
      const h = { redirect: vi.fn(), continue: 'continue' }

      expect(catchAll(request, h)).toBe('continue')
      expect(request.yar.reset).not.toHaveBeenCalled()
    }
  )

  const boomified = (statusCode = statusCodes.unauthorized) =>
    Boom.boomify(new ApiError({ statusCode, code: 'invalid-token' }))
  const signedInRequest = (overrides = {}) => ({
    response: boomified(),
    path: '/manage',
    method: 'get',
    url: { search: '?tab=models' },
    yar: { get: () => ({ id: 'user-1' }), reset: vi.fn() },
    logger: { error: vi.fn() },
    ...overrides
  })
  const toolkit = () => ({
    redirect: vi.fn(() => 'redirected'),
    view: vi.fn().mockReturnThis(),
    code: vi.fn().mockReturnThis()
  })

  test(
    'ends the session and sends a signed-in person to sign in, back to ' +
      'the page they wanted',
    () => {
      const request = signedInRequest()
      const h = toolkit()

      expect(catchAll(request, h)).toBe('redirected')

      expect(request.yar.reset).toHaveBeenCalledTimes(1)
      expect(h.redirect).toHaveBeenCalledWith(
        '/sign-in?returnTo=%2Fmanage%3Ftab%3Dmodels'
      )
    }
  )

  test('has no page to come back to after a POST', () => {
    const h = toolkit()

    catchAll(signedInRequest({ method: 'post' }), h)

    expect(h.redirect).toHaveBeenCalledWith('/sign-in')
  })

  test(
    'shows the error page, and does not sign in again, for a visitor ' +
      'who had not signed in',
    () => {
      const request = signedInRequest({ yar: { get: () => undefined } })
      const h = toolkit()

      catchAll(request, h)

      expect(h.redirect).not.toHaveBeenCalled()
      expect(h.view).toHaveBeenCalledWith(
        'error/index',
        expect.objectContaining({ message: 'Something went wrong' })
      )
    }
  )

  test('does not treat any other failed call as an ended session', () => {
    const request = signedInRequest({
      response: Boom.boomify(
        new ApiError({ statusCode: statusCodes.forbidden, code: 'forbidden' })
      )
    })
    const h = toolkit()

    catchAll(request, h)

    expect(request.yar.reset).not.toHaveBeenCalled()
    expect(h.redirect).not.toHaveBeenCalled()
  })

  test('works for the error a thrown handler really makes', async () => {
    const server = await createServer()
    server.route({
      method: 'GET',
      path: '/test-unauthorised',
      options: { app: { public: true } },
      handler () {
        throw new ApiError({ statusCode: 401, code: 'invalid-token' })
      }
    })
    await server.initialize()

    const { statusCode } = await server.inject({
      method: 'GET',
      url: '/test-unauthorised'
    })
    await server.stop({ timeout: 0 })

    // Signed out: the error page, not a loop through sign-in.
    expect(statusCode).toBe(statusCodes.internalServerError)
  })
})

describe(
  'catching a change the backend ' + 'refused because the team is disabled',
  () => {
    const refusal = () =>
      Boom.boomify(
        new ApiError({
          statusCode: statusCodes.conflict,
          code: 'team-disabled',
          message: 'This team is disabled. You can view it but not change it.'
        })
      )

    test(
      'shows the "You cannot change this team" page with a 409 and a way ' +
        'back to the team in the address',
      () => {
        const request = {
          response: refusal(),
          path: '/teams/flood-risk-team/members/add',
          params: { slug: 'flood-risk-team' },
          method: 'post',
          yar: { get: () => ({ id: 'user-1' }) }
        }
        const h = {
          view: vi.fn().mockReturnThis(),
          code: vi.fn().mockReturnThis()
        }

        catchAll(request, h)

        expect(h.view).toHaveBeenCalledWith(
          'error/index',
          expect.objectContaining({
            heading: 'You cannot change this team',
            actionHref: '/teams/flood-risk-team'
          })
        )
        expect(h.code).toHaveBeenCalledWith(statusCodes.conflict)
      }
    )

    test(
      'is shown for the error a thrown handler really makes, never as a ' +
        '500',
      async () => {
        const server = await createServer()
        server.route({
          method: 'GET',
          path: '/test-disabled',
          options: { app: { public: true } },
          handler () {
            throw new ApiError({ statusCode: 409, code: 'team-disabled' })
          }
        })
        await server.initialize()

        const { statusCode, result } = await server.inject({
          method: 'GET',
          url: '/test-disabled'
        })
        await server.stop({ timeout: 0 })

        expect(statusCode).toBe(statusCodes.conflict)
        expect(result).toContain('You cannot change this team')
      }
    )
  }
)

describe(
  'catching a change the backend refused because credentials are ' + 'disabled',
  () => {
    test(
      'shows the "Credentials are disabled" page with a 409 and a way ' +
        'back to the environments of the team in the address',
      () => {
        const request = {
          response: Boom.boomify(
            new ApiError({
              statusCode: statusCodes.conflict,
              code: 'credentials-disabled',
              message: 'Credentials are disabled.'
            })
          ),
          path: '/teams/flood-risk-team/client-secrets/cred-1/rotate',
          params: { slug: 'flood-risk-team' },
          method: 'post',
          yar: { get: () => ({ id: 'user-1' }) }
        }
        const h = {
          view: vi.fn().mockReturnThis(),
          code: vi.fn().mockReturnThis()
        }

        catchAll(request, h)

        expect(h.view).toHaveBeenCalledWith(
          'error/index',
          expect.objectContaining({
            heading: 'Credentials are disabled',
            actionHref: '/environments/flood-risk-team'
          })
        )
        expect(h.code).toHaveBeenCalledWith(statusCodes.conflict)
      }
    )

    test(
      'is shown for the error a thrown handler really makes, never as a ' +
        '500',
      async () => {
        const server = await createServer()
        server.route({
          method: 'GET',
          path: '/test-credentials-disabled',
          options: { app: { public: true } },
          handler () {
            throw new ApiError({
              statusCode: 409,
              code: 'credentials-disabled'
            })
          }
        })
        await server.initialize()

        const { statusCode, result } = await server.inject({
          method: 'GET',
          url: '/test-credentials-disabled'
        })
        await server.stop({ timeout: 0 })

        expect(statusCode).toBe(statusCodes.conflict)
        expect(result).toContain('Credentials are disabled')
      }
    )
  }
)

describe('catching other errors', () => {
  const mockErrorLogger = vi.fn()
  const mockStack = 'Mock error stack'
  const errorPage = 'error/index'
  const mockRequest = (statusCode) => ({
    response: {
      isBoom: true,
      stack: mockStack,
      output: {
        statusCode
      }
    },
    logger: { error: mockErrorLogger }
  })
  const mockToolkitView = vi.fn()
  const mockToolkitCode = vi.fn()
  const mockToolkit = {
    view: mockToolkitView.mockReturnThis(),
    code: mockToolkitCode.mockReturnThis()
  }

  test('provides the expected "Not Found" page', () => {
    catchAll(mockRequest(statusCodes.notFound), mockToolkit)

    expect(mockErrorLogger).not.toHaveBeenCalledWith(mockStack)
    expect(mockToolkitView).toHaveBeenCalledWith(errorPage, {
      pageTitle: 'Page not found',
      heading: statusCodes.notFound,
      message: 'Page not found'
    })
    expect(mockToolkitCode).toHaveBeenCalledWith(statusCodes.notFound)
  })

  test('provides the expected "Forbidden" page', () => {
    catchAll(mockRequest(statusCodes.forbidden), mockToolkit)

    expect(mockErrorLogger).not.toHaveBeenCalledWith(mockStack)
    expect(mockToolkitView).toHaveBeenCalledWith(errorPage, {
      pageTitle: 'Forbidden',
      heading: statusCodes.forbidden,
      message: 'Forbidden'
    })
    expect(mockToolkitCode).toHaveBeenCalledWith(statusCodes.forbidden)
  })

  test('provides the expected "Unauthorized" page', () => {
    catchAll(mockRequest(statusCodes.unauthorized), mockToolkit)

    expect(mockErrorLogger).not.toHaveBeenCalledWith(mockStack)
    expect(mockToolkitView).toHaveBeenCalledWith(errorPage, {
      pageTitle: 'Unauthorized',
      heading: statusCodes.unauthorized,
      message: 'Unauthorized'
    })
    expect(mockToolkitCode).toHaveBeenCalledWith(statusCodes.unauthorized)
  })

  test('provides the expected "Bad Request" page', () => {
    catchAll(mockRequest(statusCodes.badRequest), mockToolkit)

    expect(mockErrorLogger).not.toHaveBeenCalledWith(mockStack)
    expect(mockToolkitView).toHaveBeenCalledWith(errorPage, {
      pageTitle: 'Bad Request',
      heading: statusCodes.badRequest,
      message: 'Bad Request'
    })
    expect(mockToolkitCode).toHaveBeenCalledWith(statusCodes.badRequest)
  })

  test('provides the expected default page', () => {
    catchAll(mockRequest(statusCodes.imATeapot), mockToolkit)

    expect(mockErrorLogger).not.toHaveBeenCalledWith(mockStack)
    expect(mockToolkitView).toHaveBeenCalledWith(errorPage, {
      pageTitle: 'Something went wrong',
      heading: statusCodes.imATeapot,
      message: 'Something went wrong'
    })
    expect(mockToolkitCode).toHaveBeenCalledWith(statusCodes.imATeapot)
  })

  test(
    'provides the expected "Something went wrong" page and logs error ' +
      'for internalServerError',
    () => {
      catchAll(mockRequest(statusCodes.internalServerError), mockToolkit)

      expect(mockErrorLogger).toHaveBeenCalledWith(mockStack)
      expect(mockToolkitView).toHaveBeenCalledWith(errorPage, {
        pageTitle: 'Something went wrong',
        heading: statusCodes.internalServerError,
        message: 'Something went wrong'
      })
      expect(mockToolkitCode).toHaveBeenCalledWith(
        statusCodes.internalServerError
      )
    }
  )
})
