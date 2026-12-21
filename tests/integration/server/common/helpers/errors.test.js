import Boom from '@hapi/boom'
import { load } from 'cheerio'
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

  test('says "Page not found" in the h1, with the GOV.UK lines', async () => {
    const { result } = await server.inject({
      method: 'GET',
      url: '/non-existent-path'
    })
    const $ = load(result)
    const lines = $('main p')
      .map((_, line) => $(line).text().replace(/\s+/g, ' ').trim())
      .get()

    expect($('h1').text().trim()).toBe('Page not found')
    expect(lines).toEqual([
      'If you typed the web address, check it is correct.',
      'If you pasted the web address, check you copied the entire address.',
      'If the web address is correct or you selected a link or button, ' +
        'contact the AI Platform team.'
    ])
    expect($('main p a').attr('href')).toBe(
      'mailto:AICapabilityAndEnablement@defra.gov.uk'
    )
    expect($('main p a').text()).toBe('contact the AI Platform team')
  })

  test('puts the Page not found text in the two-thirds column', async () => {
    const { result } = await server.inject({
      method: 'GET',
      url: '/non-existent-path'
    })

    expect(load(result)('main .govuk-grid-column-two-thirds p')).toHaveLength(3)
  })

  test('never shows a status code as the heading', async () => {
    const { result } = await server.inject({
      method: 'GET',
      url: '/non-existent-path'
    })

    expect(load(result)('h1').text()).not.toMatch(/\d{3}/)
  })

  test.each([
    ['a 400', statusCodes.badRequest],
    ['a 500', statusCodes.internalServerError]
  ])(
    'says the service has a problem for %s, never "Bad Request"',
    async (_, status) => {
      const failing = await createServer()
      failing.route({
        method: 'GET',
        path: '/test-failure',
        options: { app: { public: true } },
        handler () {
          throw Boom.boomify(new Error('mock failure'), {
            statusCode: status
          })
        }
      })
      await failing.initialize()

      const { result, statusCode } = await failing.inject({
        method: 'GET',
        url: '/test-failure'
      })
      await failing.stop({ timeout: 0 })
      const $ = load(result)

      expect(statusCode).toBe(status)
      expect($('h1').text().trim()).toBe(
        'Sorry, there is a problem with the service'
      )
      expect($('main').text()).toContain('Try again later.')
      expect($('main a').attr('href')).toBe(
        'mailto:AICapabilityAndEnablement@defra.gov.uk'
      )
      expect($.root().text()).not.toContain('Bad Request')
      expect($('title').text()).toContain(
        'Sorry, there is a problem with the service | AI Platform Portal'
      )
    }
  )

  test.each([
    ['a 401', statusCodes.unauthorized, 'Unauthorized'],
    ['a 403', statusCodes.forbidden, 'Forbidden'],
    ['a 409', statusCodes.conflict, 'Something went wrong'],
    ['a 418', statusCodes.imATeapot, 'Something went wrong']
  ])(
    'keeps a next step and the contact link on the page for %s',
    async (_, status, heading) => {
      const failing = await createServer()
      failing.route({
        method: 'GET',
        path: '/test-refusal',
        options: { app: { public: true } },
        handler () {
          throw Boom.boomify(new Error('mock refusal'), { statusCode: status })
        }
      })
      await failing.initialize()

      const { result, statusCode } = await failing.inject({
        method: 'GET',
        url: '/test-refusal'
      })
      await failing.stop({ timeout: 0 })
      const $ = load(result)

      expect(statusCode).toBe(status)
      expect($('h1').text().trim()).toBe(heading)
      expect($('main .govuk-grid-column-two-thirds p').first().text()).toBe(
        'Try again later.'
      )
      expect($('main a').attr('href')).toBe(
        'mailto:AICapabilityAndEnablement@defra.gov.uk'
      )
      expect($('main a').text()).toBe('Contact the AI Platform team')
    }
  )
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
        expect.objectContaining({
          heading: 'Sorry, there is a problem with the service'
        })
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
          path:
            '/teams/flood-risk-team/environments/development/client-secrets/' +
            'cred-1/rotate',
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
            actionHref: '/teams/flood-risk-team/environments'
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

  const serviceProblem = {
    pageTitle: 'Sorry, there is a problem with the service',
    heading: 'Sorry, there is a problem with the service',
    errorKind: 'service-problem'
  }

  test('provides the expected "Page not found" page', () => {
    catchAll(mockRequest(statusCodes.notFound), mockToolkit)

    expect(mockErrorLogger).not.toHaveBeenCalledWith(mockStack)
    expect(mockToolkitView).toHaveBeenCalledWith(errorPage, {
      pageTitle: 'Page not found',
      heading: 'Page not found',
      errorKind: 'not-found'
    })
    expect(mockToolkitCode).toHaveBeenCalledWith(statusCodes.notFound)
  })

  test('provides the expected "Forbidden" page, in words', () => {
    catchAll(mockRequest(statusCodes.forbidden), mockToolkit)

    expect(mockErrorLogger).not.toHaveBeenCalledWith(mockStack)
    expect(mockToolkitView).toHaveBeenCalledWith(errorPage, {
      pageTitle: 'Forbidden',
      heading: 'Forbidden',
      errorKind: 'service-problem'
    })
    expect(mockToolkitCode).toHaveBeenCalledWith(statusCodes.forbidden)
  })

  test('provides the expected "Unauthorized" page, in words', () => {
    catchAll(mockRequest(statusCodes.unauthorized), mockToolkit)

    expect(mockErrorLogger).not.toHaveBeenCalledWith(mockStack)
    expect(mockToolkitView).toHaveBeenCalledWith(errorPage, {
      pageTitle: 'Unauthorized',
      heading: 'Unauthorized',
      errorKind: 'service-problem'
    })
    expect(mockToolkitCode).toHaveBeenCalledWith(statusCodes.unauthorized)
  })

  test('says the service has a problem for a "Bad Request"', () => {
    catchAll(mockRequest(statusCodes.badRequest), mockToolkit)

    expect(mockErrorLogger).not.toHaveBeenCalledWith(mockStack)
    expect(mockToolkitView).toHaveBeenCalledWith(errorPage, serviceProblem)
    expect(mockToolkitCode).toHaveBeenCalledWith(statusCodes.badRequest)
  })

  test('provides the expected default page, in words', () => {
    catchAll(mockRequest(statusCodes.imATeapot), mockToolkit)

    expect(mockErrorLogger).not.toHaveBeenCalledWith(mockStack)
    expect(mockToolkitView).toHaveBeenCalledWith(errorPage, {
      pageTitle: 'Something went wrong',
      heading: 'Something went wrong',
      errorKind: 'service-problem'
    })
    expect(mockToolkitCode).toHaveBeenCalledWith(statusCodes.imATeapot)
  })

  test.each([
    statusCodes.internalServerError,
    statusCodes.notImplemented,
    statusCodes.badGateway,
    statusCodes.serviceUnavailable
  ])(
    'says the service has a problem, and logs the error, for a %i',
    (statusCode) => {
      mockErrorLogger.mockClear()

      catchAll(mockRequest(statusCode), mockToolkit)

      expect(mockErrorLogger).toHaveBeenCalledWith(mockStack)
      expect(mockToolkitView).toHaveBeenCalledWith(errorPage, serviceProblem)
      expect(mockToolkitCode).toHaveBeenCalledWith(statusCode)
    }
  )
})
