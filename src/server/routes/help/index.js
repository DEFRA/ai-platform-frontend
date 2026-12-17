import { statusCodes } from '../../common/constants/status-codes.js'
import { helpController } from './controller.js'

/**
 * Sets up the Help page at `/help`, open to everyone. The old `/about`
 * address redirects to it, keeping any query.
 * These routes are registered in src/server/plugins/router.js.
 */
const help = {
  plugin: {
    name: 'help',
    register (server) {
      server.route([
        {
          method: 'GET',
          path: '/help',
          options: { app: { public: true } },
          ...helpController
        },
        {
          method: 'GET',
          path: '/about',
          options: { app: { public: true } },
          handler (request, h) {
            return h
              .redirect(`/help${request.url.search}`)
              .code(statusCodes.movedPermanently)
          }
        }
      ])
    }
  }
}

export {
  help
}
