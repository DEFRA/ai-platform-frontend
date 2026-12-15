import { config } from '../../config/config.js'
import { statusCodes } from '../common/constants/status-codes.js'

// Static files never use the session: skipping it keeps the session store
// (Redis) out of every asset request, so it makes no `redis.get` call and no
// request summary.
const noSession = { yar: { skip: true } }

const serveStaticFiles = {
  plugin: {
    name: 'staticFiles',
    register (server) {
      server.route([
        {
          options: {
            auth: false,
            plugins: noSession,
            cache: {
              expiresIn: config.get('staticCacheTimeout'),
              privacy: 'private'
            }
          },
          method: 'GET',
          path: '/favicon.ico',
          handler (_request, h) {
            return h.response().code(statusCodes.noContent).type('image/x-icon')
          }
        },
        {
          options: {
            auth: false,
            plugins: noSession,
            cache: {
              expiresIn: config.get('staticCacheTimeout'),
              privacy: 'private'
            }
          },
          method: 'GET',
          path: `${config.get('assetPath')}/{param*}`,
          handler: {
            directory: {
              path: '.',
              redirectToSlash: true
            }
          }
        }
      ])
    }
  }
}

export {
  serveStaticFiles
}
