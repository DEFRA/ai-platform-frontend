import { startController } from './start-controller.js'

/**
 * Sets up Get started (spec 01b): `/start` asks what the person wants to do,
 * and `/start/team` which team a model is added for (or goes straight on when
 * there is one, or to create one when there is none). Protected by the global
 * sign-in gate (src/server/plugins/require-sign-in-globally.js). Registered in
 * src/server/plugins/router.js.
 */
const start = {
  plugin: {
    name: 'start',
    register (server) {
      server.route([
        {
          method: 'GET',
          path: '/start',
          handler: startController.what.get.handler
        },
        {
          method: 'POST',
          path: '/start',
          options: startController.what.post.options,
          handler: startController.what.post.handler
        },
        {
          method: 'GET',
          path: '/start/team',
          options: startController.team.get.options,
          handler: startController.team.get.handler
        },
        {
          method: 'POST',
          path: '/start/team',
          options: startController.team.post.options,
          handler: startController.team.post.handler
        }
      ])
    }
  }
}

export {
  start
}
