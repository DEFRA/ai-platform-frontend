import { healthController } from './controller.js'

const health = {
  plugin: {
    name: 'health',
    register (server) {
      server.route({
        method: 'GET',
        path: '/health',
        options: { app: { public: true } },
        ...healthController
      })
    }
  }
}

export {
  health
}
