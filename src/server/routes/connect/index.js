import { connectMovedAddresses } from './address-redirects.js'
import { teamConnectController } from './team-controller.js'
import { teamRequestController } from './team-request-controller.js'

const addModel = '/teams/{slug}/environments/{environment}/add-model'

/**
 * Sets up the routes used in adding a model to a team, in one of its
 * environments: `/teams/{slug}/environments/{environment}/add-model`: which
 * models, what they are for, check, then the pages that follow the set-up to
 * its end (B09): the wait, the model is ready, or it could not be set up. The
 * way in is Get started (src/server/routes/start), the environment's own page
 * and a model's page. Getting a key of your own is in `/keys/new`
 * (src/server/routes/keys). The old `/connect/team/*` addresses redirect
 * (address-redirects.js). Every route here is protected by the global sign-in
 * gate (src/server/plugins/require-sign-in-globally.js), which brings a
 * signed-out person back to the same address after they sign in. These routes
 * are registered in src/server/plugins/router.js.
 */
const connect = {
  plugin: {
    // Named 'connect-routes' (not 'connect') to avoid colliding with the
    // @defra/hapi-connect plugin, which registers itself as 'connect'.
    name: 'connect-routes',
    register (server) {
      server.route([...movedRoutes(), ...teamRoutes()])
    }
  }
}

// Where each of these used to be: GETs only, which move permanently.
function movedRoutes () {
  return [
    ['/connect/team/start', connectMovedAddresses.start],
    ['/connect/team/select', connectMovedAddresses.select],
    ['/connect/team/model', connectMovedAddresses.model],
    ['/connect/team/details', connectMovedAddresses.details],
    ['/connect/team/check', connectMovedAddresses.check],
    ['/connect/team/request/{team}/{id}', connectMovedAddresses.request]
  ].map(([path, { options, handler }]) => ({
    method: 'GET',
    path,
    options,
    handler
  }))
}

// A step of the journey: the page, and the form it posts when it has one.
function step (path, { get, post }) {
  return [
    { method: 'GET', path, options: get.options, handler: get.handler },
    ...(post
      ? [
          {
            method: 'POST',
            path,
            options: post.options,
            handler: post.handler
          }
        ]
      : [])
  ]
}

function teamRoutes () {
  return [
    ...step(addModel, teamConnectController.selectModels),
    ...step(`${addModel}/details`, teamConnectController.details),
    ...step(`${addModel}/check`, teamConnectController.check),
    ...step(`${addModel}/progress/{id}`, teamRequestController.progress),
    ...step(`${addModel}/ready`, teamRequestController.ready),
    ...step(`${addModel}/failed`, teamRequestController.failed)
  ]
}

export {
  connect
}
