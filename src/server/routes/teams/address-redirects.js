import { statusCodes } from '../../common/constants/status-codes.js'
import {
  credentialEnvironment,
  environmentCodeFromSlug,
  environmentSetUpUrl,
  environmentSlug,
  teamEnvironmentsUrl
} from '../../common/helpers/environment-names.js'
import { movedPermanently } from '../../common/helpers/redirects.js'
import { clientSecretUrl } from '../environments/client-secrets-view.js'
import { environmentNotFound } from '../environments/error-views.js'
import {
  clientSecretNotFound,
  readClientSecret
} from './client-secret-access.js'

// A client secret's page, which used to be under the team alone. Which
// environment it is in is for the secret to say, so the redirect reads it, for
// an admin of the team only: anyone else is told it is not found, as on the
// page itself.
function clientSecretMovedTo (step) {
  return {
    async handler (request, h) {
      const { slug, credentialId } = request.params
      const found = await readClientSecret(request)

      if (!found) {
        return clientSecretNotFound(h, slug)
      }

      const environment = credentialEnvironment(found.credential)

      return environmentSlug(environment)
        ? movedPermanently(
          h,
          request,
          clientSecretUrl(slug, environment, credentialId, step)
        )
        : environmentNotFound(h)
    }
  }
}

/**
 * Where the team's environment pages used to be: the set-up page was at
 * `/teams/{slug}/{environment name}`, the Models tab at `/teams/{slug}/models`
 * and a client secret's pages at `/teams/{slug}/client-secrets/{id}/{step}`.
 * All now belong to the team's environments, so each answers with a permanent
 * redirect rather than a page of its own.
 */
const addressRedirects = {
  environmentSetUp: {
    handler (request, h) {
      const { slug, environment: name } = request.params
      const environment = environmentCodeFromSlug(name)

      if (!environment) {
        return environmentNotFound(h)
      }

      return h
        .redirect(
          `${environmentSetUpUrl(slug, environment)}${request.url.search}`
        )
        .code(statusCodes.movedPermanently)
    }
  },

  modelsTab: {
    handler (request, h) {
      return h
        .redirect(
          `${teamEnvironmentsUrl(request.params.slug)}${request.url.search}`
        )
        .code(statusCodes.movedPermanently)
    }
  },

  clientSecretView: clientSecretMovedTo('view'),
  clientSecretRevealed: clientSecretMovedTo('revealed'),
  // The page that said a rotation was done is gone: the new secret is shown on
  // "Your client secret", after the confirmation.
  clientSecretRotate: clientSecretMovedTo('rotate'),
  clientSecretRotated: clientSecretMovedTo('rotate'),
  clientSecretRevoke: clientSecretMovedTo('revoke')
}

export {
  addressRedirects
}
