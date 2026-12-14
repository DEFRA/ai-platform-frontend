import { ecsFormat } from '@elastic/ecs-pino-format'
import { Engine as CatboxMemory } from '@hapi/catbox-memory'
import Hapi from '@hapi/hapi'
import inert from '@hapi/inert'
import hapiPino from 'hapi-pino'

import { config } from '../../../../src/config/config.js'
import { currentCollector } from
  '../../../../src/server/common/helpers/observability/call-collector.js'
import { observe } from
  '../../../../src/server/common/helpers/observability/observe.js'
import { ObservedEngine } from
  '../../../../src/server/common/helpers/session-cache/observed-engine.js'
import { requestSummary } from
  '../../../../src/server/plugins/request-summary.js'
import { serveStaticFiles } from
  '../../../../src/server/plugins/serve-static-files.js'
import { sessionCache } from
  '../../../../src/server/plugins/session-cache.js'
import { createServer } from '../../../../src/server/server.js'

const NS_PER_MS = 1_000_000

const answer = (value) => async () => value
const slowly = (ms) => () => new Promise((resolve) => setTimeout(resolve, ms))

async function pageServer () {
  const lines = []
  const server = Hapi.server()

  await server.register({
    plugin: hapiPino,
    options: {
      ...ecsFormat(),
      level: 'debug',
      logRequestComplete: false,
      stream: { write: (line) => lines.push(JSON.parse(line)) }
    }
  })
  await server.register(requestSummary)

  server.route([
    {
      method: 'GET',
      path: '/page',
      handler: async () => {
        await observe('backend', 'get', answer({ status: 200 }))
        await observe('backend', 'get', slowly(5))
        await observe('redis', 'get', answer())
        return 'page'
      }
    },
    {
      // Calls made after the handler's first await still belong to the request.
      method: 'GET',
      path: '/pages/{count}',
      handler: async (request) => {
        for (let call = 0; call < Number(request.params.count); call += 1) {
          await observe('backend', 'get', slowly(1 + call))
        }
        return 'page'
      }
    },
    { method: 'GET', path: '/health', handler: () => ({ message: 'success' }) },
    { method: 'GET', path: '/public/app.js', handler: () => 'js' },
    {
      method: 'GET',
      path: '/broken',
      handler: async () => {
        await observe('backend', 'get', async () => {
          throw new Error('nope')
        })
      }
    }
  ])
  await server.initialize()

  return {
    server,
    summaries: () =>
      lines.filter((line) => line.event?.action === 'request.summary'),
    callLines: () =>
      lines.filter((line) => /^(backend|redis)\./.test(line.event?.action))
  }
}

describe('the request summary plugin', () => {
  let page

  beforeEach(async () => {
    page = await pageServer()
  })

  afterEach(async () => {
    await page.server.stop({ timeout: 0 })
  })

  test('writes one summary for a page request with calls', async () => {
    await page.server.inject('/page')

    const [summary, ...others] = page.summaries()
    expect(others).toEqual([])
    expect(summary['log.level']).toBe('info')
    expect(summary.message).toMatch(
      /^Request summary: backend 2 calls \d+ ms; redis 1 call \d+ ms$/
    )
    expect(summary.event.outcome).toBe('success')
  })

  test('times the whole request in event.duration, in ns', async () => {
    await page.server.inject('/page')

    const [{ event }] = page.summaries()
    expect(Number.isInteger(event.duration)).toBe(true)
    // the page waits 5 ms in one call, so the request took at least that
    expect(event.duration).toBeGreaterThanOrEqual(4 * NS_PER_MS)
  })

  test('writes the page\'s call lines through the request logger', async () => {
    await page.server.inject('/page')

    const calls = page.callLines()
    expect(calls).toHaveLength(3)
    expect(calls.every((line) => line.req?.id)).toBe(true)
  })

  test('writes no summary for a health check or a static file', async () => {
    await page.server.inject('/health')
    await page.server.inject('/public/app.js')

    expect(page.summaries()).toEqual([])
  })

  test('writes a failure summary when a call failed', async () => {
    const response = await page.server.inject('/broken')

    expect(response.statusCode).toBe(500)
    const [summary] = page.summaries()
    expect(summary.event.outcome).toBe('failure')
    expect(summary.message).toMatch(/^Request summary: backend 1 call \d+ ms$/)
  })

  test('keeps requests that run at the same time apart', async () => {
    await Promise.all([
      page.server.inject('/pages/4'),
      page.server.inject('/pages/1'),
      page.server.inject('/pages/2')
    ])

    const counts = page
      .summaries()
      .map((line) => /backend (\d+) call/.exec(line.message)[1])
      .sort()
    expect(counts).toEqual(['1', '2', '4'])
  })
})

// The real session plugin over the wrapped session store, as production has
// it with Redis: a static file must not load the session, or its `redis.get`
// would make a summary line for every stylesheet, script and image.
describe('the request summary plugin with the real session store', () => {
  let server
  let lines
  let cookie

  const summaries = () =>
    lines.filter((line) => line.event?.action === 'request.summary')
  const withCookie = (url) => server.inject({ url, headers: { cookie } })

  beforeAll(async () => {
    lines = []
    server = Hapi.server({
      cache: [
        {
          name: config.get('session.cache.name'),
          engine: new ObservedEngine(new CatboxMemory())
        }
      ]
    })
    await server.register({
      plugin: hapiPino,
      options: {
        ...ecsFormat(),
        level: 'debug',
        logRequestComplete: false,
        stream: { write: (line) => lines.push(JSON.parse(line)) }
      }
    })
    await server.register([requestSummary, sessionCache, inert])
    await server.register(serveStaticFiles)
    server.route({
      method: 'GET',
      path: '/start-session',
      handler: (request) => {
        request.yar.set('user', { id: 'a-person' })

        return 'started'
      }
    })
    server.route({
      method: 'GET',
      path: '/a-page',
      handler: (request) => request.yar.get('user').id
    })
    await server.initialize()

    const started = await server.inject('/start-session')
    cookie = started.headers['set-cookie'][0].split(';')[0]
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  beforeEach(() => {
    lines.length = 0
  })

  test('writes a summary for a page that has the session cookie', async () => {
    await withCookie('/a-page')

    expect(summaries()).toHaveLength(1)
    expect(summaries()[0].message).toMatch(
      /^Request summary: redis 1 call \d+ ms$/
    )
  })

  test('writes no summary and no redis call for the favicon', async () => {
    await withCookie('/favicon.ico')

    expect(summaries()).toEqual([])
    expect(lines.filter((line) => /^redis\./.test(line.event?.action))).toEqual(
      []
    )
  })

  test('writes no summary and no redis call for an asset', async () => {
    await withCookie(`${config.get('assetPath')}/app.css`)
    await withCookie(`${config.get('assetPath')}/app.js`)

    expect(summaries()).toEqual([])
    expect(lines.filter((line) => /^redis\./.test(line.event?.action))).toEqual(
      []
    )
  })
})

describe('the request summary plugin when a request has no scope', () => {
  test('does not throw for a response with no scope', async () => {
    const server = Hapi.server()

    await server.register(requestSummary)
    await server.initialize()

    // What Hapi emits for a request it rejected before its extensions ran:
    // the plugin has no state for it, so there is nothing to summarise.
    expect(() =>
      server.events.emit('response', { plugins: {} })
    ).not.toThrow()

    await server.stop({ timeout: 0 })
  })
})

describe('the request summary plugin in the real server', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    server.route({
      method: 'GET',
      path: '/scope-probe',
      options: { app: { public: true } },
      handler: async (request) => {
        await new Promise((resolve) => setTimeout(resolve, 1))
        const { collector } = request.plugins.requestSummary

        return { inScope: currentCollector() === collector }
      }
    })
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  test('gives a handler its own request collector', async () => {
    const response = await server.inject('/scope-probe')

    expect(JSON.parse(response.payload)).toEqual({ inScope: true })
  })
})
