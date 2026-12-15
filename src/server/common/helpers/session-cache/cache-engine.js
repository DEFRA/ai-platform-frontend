import { Engine as CatboxMemory } from '@hapi/catbox-memory'
import { Engine as CatboxRedis } from '@hapi/catbox-redis'

import { config } from '../../../../config/config.js'
import { createLogger } from '../logging/logger.js'
import { buildRedisClient } from '../redis-client.js'
import { ObservedEngine } from './observed-engine.js'

function getCacheEngine (engine) {
  const logger = createLogger()

  if (engine === 'redis') {
    logger.info('Using Redis session cache')
    const redisClient = buildRedisClient(config.get('redis'))
    return new ObservedEngine(new CatboxRedis({ client: redisClient }))
  }

  if (config.get('isProduction')) {
    logger.error(
      'Catbox Memory is for local development only, it should not be ' +
        'used in production!'
    )
  }

  logger.info('Using Catbox Memory session cache')
  return new CatboxMemory()
}

export {
  getCacheEngine
}
