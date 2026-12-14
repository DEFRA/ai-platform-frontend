import { observe } from '../observability/observe.js'

/**
 * A Catbox engine that times every call it makes to its inner engine (the
 * session store in Redis): `redis.get`, `redis.set` and `redis.drop`. Catbox
 * and yar need nothing else changed; the key, the session id and what the
 * session holds are never logged.
 */
class ObservedEngine {
  constructor (engine) {
    this.engine = engine
  }

  start () {
    return this.engine.start()
  }

  stop () {
    return this.engine.stop()
  }

  isReady () {
    return this.engine.isReady()
  }

  validateSegmentName (name) {
    return this.engine.validateSegmentName(name)
  }

  get (key) {
    return observe('redis', 'get', () => this.engine.get(key))
  }

  set (key, value, ttl) {
    return observe('redis', 'set', () => this.engine.set(key, value, ttl))
  }

  drop (key) {
    return observe('redis', 'drop', () => this.engine.drop(key))
  }
}

export {
  ObservedEngine
}
