import { telemetryLogger } from
  '../../../../../../src/server/common/helpers/observability/telemetry.js'

const serviceLogger = vi.hoisted(() => ({ child: vi.fn(() => ({})) }))

vi.mock(
  '../../../../../../src/server/common/helpers/logging/logger.js',
  () => ({ createLogger: () => serviceLogger })
)

function requestWith (id) {
  const logger = { child: vi.fn(() => ({ bound: true })) }

  return { logger, request: { info: { id }, server: { logger } } }
}

describe('the telemetry logger', () => {
  test('is the server\'s logger bound to the request id only', () => {
    const { request, logger } = requestWith('request-1')

    const result = telemetryLogger(request)

    expect(logger.child).toHaveBeenCalledWith({ req: { id: 'request-1' } })
    expect(result).toEqual({ bound: true })
  })

  test('is made once for a request', () => {
    const { request, logger } = requestWith('request-2')

    expect(telemetryLogger(request)).toBe(telemetryLogger(request))
    expect(logger.child).toHaveBeenCalledTimes(1)
  })

  test('never uses the request\'s own logger, which carries its URL', () => {
    const { request } = requestWith('request-3')
    request.logger = { child: vi.fn(), info: vi.fn() }

    telemetryLogger(request)

    expect(request.logger.child).not.toHaveBeenCalled()
  })

  test('uses the service logger when the server has none', () => {
    telemetryLogger({ info: { id: 'request-4' } })

    expect(serviceLogger.child).toHaveBeenCalledWith({
      req: { id: 'request-4' }
    })
  })

  test('binds nothing for a request with no id', () => {
    const { request, logger } = requestWith(undefined)

    telemetryLogger(request)

    expect(logger.child).toHaveBeenCalledWith({})
  })

  test.each([undefined, null, 'request'])(
    'is undefined for %s, so observe uses the scope\'s logger',
    (request) => {
      expect(telemetryLogger(request)).toBeUndefined()
    }
  )
})
