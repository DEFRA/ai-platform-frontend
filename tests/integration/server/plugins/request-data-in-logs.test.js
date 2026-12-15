import { tracing } from '@defra/hapi-tracing'
import { ecsFormat } from '@elastic/ecs-pino-format'
import Hapi from '@hapi/hapi'
import hapiPino from 'hapi-pino'

import { config } from '../../../../src/config/config.js'
import { observe } from
  '../../../../src/server/common/helpers/observability/observe.js'
import { loggerOptions } from '../../../../src/server/plugins/logger-options.js'
import { requestSummary } from
  '../../../../src/server/plugins/request-summary.js'

const TRACE_ID = 'trace-for-this-request'
const SUMMARY = 'request.summary'
const CALLBACK =
  '/auth/callback?code=the-oauth-code&state=the-state&session_state=a-session'
const FORBIDDEN = [
  'the-oauth-code',
  'the-state',
  'a-session',
  '/auth/callback',
  '?code=',
  'localhost'
]

// The request logger as the service configures it (ECS format, its mixin and
// redaction), over the real tracing and request summary plugins, with the log
// kept in memory. The route makes a call that `observe` times.
async function pageServer () {
  const lines = []
  const server = Hapi.server()

  await server.register({
    plugin: tracing.plugin,
    options: { tracingHeader: 'x-cdp-request-id' }
  })
  await server.register({
    plugin: hapiPino,
    options: {
      ...ecsFormat({
        serviceName: config.get('serviceName'),
        serviceVersion: config.get('serviceVersion')
      }),
      mixin: loggerOptions.mixin,
      redact: loggerOptions.redact,
      level: 'debug',
      stream: { write: (line) => lines.push(JSON.parse(line)) }
    }
  })
  await server.register(requestSummary)
  server.route({
    method: 'GET',
    path: '/auth/callback',
    handler: async () => {
      await observe('entra', 'authorization_code', async () => ({
        status: 200
      }))
      await observe('backend', 'get', async () => ({ status: 200 }))

      return 'signed in'
    }
  })
  await server.initialize()

  return { server, lines }
}

const callAndSummaryLines = (lines) =>
  lines.filter(
    ({ event }) =>
      event?.action === SUMMARY || /^(entra|backend)\./.test(event?.action)
  )

function expectOnlyTheRequestId (line) {
  const text = JSON.stringify(line)

  expect(line.url).toBeUndefined()
  expect(line.http?.request).toBeUndefined()
  expect(line.req).toEqual({ id: expect.any(String) })
  FORBIDDEN.forEach((forbidden) => expect(text).not.toContain(forbidden))
}

describe('call and summary lines of a request with data in its URL', () => {
  let page
  let lines

  beforeAll(async () => {
    page = await pageServer()
    await page.server.inject({
      url: CALLBACK,
      headers: { 'x-cdp-request-id': TRACE_ID }
    })
    lines = callAndSummaryLines(page.lines)
  })

  afterAll(async () => {
    await page.server.stop({ timeout: 0 })
  })

  test('writes the call lines and the summary line', () => {
    expect(lines.map(({ event }) => event.action)).toEqual([
      'entra.authorization_code',
      'backend.get',
      'request.summary'
    ])
  })

  test('carries no URL, query string or callback code on a call line', () => {
    const calls = lines.filter(({ event }) => event.action !== SUMMARY)

    for (const line of calls) {
      expectOnlyTheRequestId(line)
    }
  })

  test('carries no URL, query string or code on the summary line', () => {
    expectOnlyTheRequestId(lines.find(({ event }) => event.action === SUMMARY))
  })

  test('keeps the trace id and one request id on every line', () => {
    const ids = new Set(lines.map(({ req }) => req.id))

    expect(lines.map(({ trace }) => trace?.id)).toEqual([
      TRACE_ID,
      TRACE_ID,
      TRACE_ID
    ])
    expect(ids.size).toBe(1)
  })
})
