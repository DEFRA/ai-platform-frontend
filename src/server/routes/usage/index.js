import { usageController } from './controller.js'

const routes = [
  { method: 'GET', path: '/usage', handler: usageController.chooser },
  {
    method: 'GET',
    path: '/usage/{slug}',
    handler: usageController.overview.handler
  },
  {
    method: 'GET',
    path: '/usage/{slug}/costs',
    handler: usageController.costs.handler
  },
  {
    method: 'GET',
    path: '/usage/{slug}/costs.csv',
    handler: usageController.costsCsv
  },
  {
    method: 'GET',
    path: '/usage/{slug}/carbon',
    handler: usageController.carbon.handler
  }
]

/**
 * The old addresses of a team's usage, what it costs and its carbon: each
 * redirects permanently to the team's one Usage page
 * (`src/server/routes/teams/usage-controller.js`, sheet 06), except the CSV
 * export, which is not yet part of it (an open item). Protected by the
 * global sign-in gate (src/server/plugins/require-sign-in-globally.js).
 * Registered in src/server/plugins/router.js.
 */
const usage = {
  plugin: {
    name: 'usage',
    register (server) {
      server.route(routes)
    }
  }
}

export {
  usage
}
