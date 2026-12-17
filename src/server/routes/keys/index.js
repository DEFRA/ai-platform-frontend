import { keysAddressRedirects } from './address-redirects.js'
import { keysController } from './controller.js'
import { keyRouteValidation } from './key-id-schema.js'
import { newKeyController } from './new-key-controller.js'

/**
 * Sets up the routes of a person's own keys: the list (B07) and each key at
 * `/keys`, and getting a new one (B06) at `/keys/new`: choose the model, say
 * what it is for, check, then the page that shows the key. The old `/manage`
 * and `/connect/shared/*` addresses redirect here (address-redirects.js).
 * Protected by the global sign-in gate
 * (src/server/plugins/require-sign-in-globally.js).
 * These routes are registered in src/server/plugins/router.js.
 */
const keys = {
  plugin: {
    name: 'keys',
    register (server) {
      server.route([
        ...keysAddressRedirects(),
        ...listRoutes(),
        ...keyRoutes(),
        ...newKeyRoutes()
      ])
    }
  }
}

function listRoutes () {
  return [
    {
      method: 'GET',
      path: '/keys',
      handler: keysController.list.get.handler
    }
  ]
}

// Every route with a key in its path checks the id first (key-id-schema.js).
function keyRoutes () {
  const options = { validate: keyRouteValidation }

  return [
    {
      method: 'GET',
      path: '/keys/{id}',
      options,
      handler: keysController.view.get.handler
    },
    {
      method: 'POST',
      path: '/keys/{id}/renew',
      options,
      handler: keysController.renew.post.handler
    },
    {
      method: 'GET',
      path: '/keys/{id}/revoke',
      options,
      handler: keysController.revoke.get.handler
    },
    {
      method: 'POST',
      path: '/keys/{id}/revoke',
      options,
      handler: keysController.revoke.post.handler
    },
    {
      method: 'GET',
      path: '/keys/{id}/view',
      options,
      handler: keysController.reveal.get.handler
    },
    {
      method: 'POST',
      path: '/keys/{id}/view',
      options: keysController.reveal.post.options,
      handler: keysController.reveal.post.handler
    },
    {
      method: 'GET',
      path: '/keys/{id}/revealed',
      options,
      handler: keysController.revealed.get.handler
    }
  ]
}

function newKeyRoutes () {
  return [
    {
      method: 'GET',
      path: '/keys/new',
      options: newKeyController.selectModel.get.options,
      handler: newKeyController.selectModel.get.handler
    },
    {
      method: 'POST',
      path: '/keys/new',
      options: {
        validate: newKeyController.selectModel.post.options.validate
      },
      handler: newKeyController.selectModel.post.handler
    },
    {
      method: 'GET',
      path: '/keys/new/details',
      options: newKeyController.details.get.options,
      handler: newKeyController.details.get.handler
    },
    {
      method: 'POST',
      path: '/keys/new/details',
      options: newKeyController.details.post.options,
      handler: newKeyController.details.post.handler
    },
    {
      method: 'GET',
      path: '/keys/new/check',
      handler: newKeyController.check.get.handler
    },
    {
      method: 'POST',
      path: '/keys/new/check',
      handler: newKeyController.check.post.handler
    },
    {
      method: 'GET',
      path: '/keys/new/ready',
      handler: newKeyController.ready.get.handler
    }
  ]
}

export {
  keys
}
