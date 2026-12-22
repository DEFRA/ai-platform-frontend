import inert from '@hapi/inert'

import { config } from '../../config/config.js'
import { admin } from '../routes/admin/index.js'
import { auth } from '../routes/auth/index.js'
import { connect } from '../routes/connect/index.js'
import { environments } from '../routes/environments/index.js'
import { health } from '../routes/health/index.js'
import { help } from '../routes/help/index.js'
import { home } from '../routes/home/index.js'
import { keys } from '../routes/keys/index.js'
import { models } from '../routes/models/index.js'
import { session } from '../routes/session/index.js'
import { signIn } from '../routes/sign-in/index.js'
import { signOut } from '../routes/sign-out/index.js'
import { signedOut } from '../routes/signed-out/index.js'
import { start } from '../routes/start/index.js'
import { teams } from '../routes/teams/index.js'
import { usage } from '../routes/usage/index.js'
import { serveStaticFiles } from './serve-static-files.js'
import { registerViteAssets } from './vite-assets.js'

const router = {
  plugin: {
    name: 'router',
    async register (server) {
      await server.register([inert])

      // Health-check route. Used by platform to check if service is running, do
      // not remove!
      await server.register([health])

      // Application specific routes, add your own routes here
      await server.register([
        home,
        help,
        signIn,
        signOut,
        signedOut,
        session,
        auth,
        models,
        start,
        connect,
        keys,
        teams,
        environments,
        usage,
        admin
      ])

      // Static assets
      if (!config.get('isProduction') && !config.get('isTest')) {
        await registerViteAssets(server)
      } else {
        server.register(serveStaticFiles)
      }
    }
  }
}

export {
  router
}
