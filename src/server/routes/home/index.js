import { homeController } from './controller.js'

/**
 * Sets up the routes used in the home page.
 * These routes are registered in src/server/router.js.
 */
const home = {
  plugin: {
    name: 'home',
    register (server) {
      server.route([
        {
          method: 'GET',
          path: '/',
          options: { app: { public: true } },
          ...homeController
        }
      ])
    }
  }
}

export {
  home
}
