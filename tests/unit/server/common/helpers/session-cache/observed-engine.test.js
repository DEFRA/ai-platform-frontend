import { Client } from '@hapi/catbox'
import { Engine as CatboxMemory } from '@hapi/catbox-memory'

import {
  createCollector,
  runInScope
} from
  '../../../../../../src/server/common/helpers/observability/call-collector.js'
import { ObservedEngine } from
  '../../../../../../src/server/common/helpers/session-cache/observed-engine.js'

function fakeEngine () {
  return {
    start: vi.fn(async () => 'started'),
    stop: vi.fn(async () => 'stopped'),
    isReady: vi.fn(() => true),
    validateSegmentName: vi.fn(() => null),
    get: vi.fn(async () => ({ item: 'session' })),
    set: vi.fn(async () => undefined),
    drop: vi.fn(async () => undefined)
  }
}

const key = { segment: 'session', id: 'secret-session-id' }

describe('the observed session cache engine', () => {
  let engine
  let observed
  let logger
  let collector

  beforeEach(() => {
    engine = fakeEngine()
    observed = new ObservedEngine(engine)
    logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() }
    collector = createCollector({ logger })
  })

  test('passes lifecycle calls straight through', async () => {
    await expect(observed.start()).resolves.toBe('started')
    await expect(observed.stop()).resolves.toBe('stopped')
    expect(observed.isReady()).toBe(true)
    expect(observed.validateSegmentName('session')).toBeNull()
    expect(engine.validateSegmentName).toHaveBeenCalledWith('session')
  })

  test('answers a get with the engine\'s answer, as redis.get', async () => {
    const answer = await runInScope(collector, () => observed.get(key))

    expect(answer).toEqual({ item: 'session' })
    expect(engine.get).toHaveBeenCalledWith(key)
    expect(logger.debug).toHaveBeenCalledTimes(1)
    expect(logger.debug.mock.calls[0][0].event).toMatchObject({
      action: 'redis.get',
      outcome: 'success'
    })
  })

  test('passes a set its key, value and ttl, as redis.set', async () => {
    await runInScope(collector, () => observed.set(key, { a: 1 }, 5000))

    expect(engine.set).toHaveBeenCalledWith(key, { a: 1 }, 5000)
    expect(logger.debug.mock.calls[0][0].event.action).toBe('redis.set')
  })

  test('passes a drop its key, as redis.drop', async () => {
    await runInScope(collector, () => observed.drop(key))

    expect(engine.drop).toHaveBeenCalledWith(key)
    expect(logger.debug.mock.calls[0][0].event.action).toBe('redis.drop')
  })

  test('rethrows the engine\'s error unchanged after a warn line', async () => {
    const error = Object.assign(new Error('Connection is closed.'), {
      code: 'ECONNRESET'
    })
    engine.get.mockRejectedValue(error)

    await expect(
      runInScope(collector, () => observed.get(key))
    ).rejects.toBe(error)

    const [line] = logger.warn.mock.calls[0]
    expect(line.event).toMatchObject({
      action: 'redis.get',
      outcome: 'failure',
      reason: 'network'
    })
    expect(line.error).toEqual({ type: 'Error', code: 'ECONNRESET' })
  })

  test('never logs the session id or what the session holds', async () => {
    await runInScope(collector, () =>
      observed.set(key, { tokens: 'access-token-value' }, 5000)
    )

    const logged = JSON.stringify(logger.debug.mock.calls)
    expect(logged).not.toContain('secret-session-id')
    expect(logged).not.toContain('access-token-value')
    expect(logged).not.toContain('session"')
  })

  test('works as the engine of a real Catbox client', async () => {
    const client = new Client(new ObservedEngine(new CatboxMemory()))
    await client.start()

    await runInScope(collector, async () => {
      await client.set({ segment: 'session', id: 'a' }, { value: 1 }, 1000)
      const found = await client.get({ segment: 'session', id: 'a' })
      expect(found.item).toEqual({ value: 1 })
      await client.drop({ segment: 'session', id: 'a' })
    })
    await client.stop()

    expect(collector.summary().message).toMatch(
      /^Request summary: redis 3 calls \d+ ms$/
    )
  })

  test('counts the calls in the request summary', async () => {
    await runInScope(collector, async () => {
      await observed.get(key)
      await observed.set(key, {}, 1)
    })

    expect(collector.summary().message).toMatch(
      /^Request summary: redis 2 calls \d+ ms$/
    )
  })
})
