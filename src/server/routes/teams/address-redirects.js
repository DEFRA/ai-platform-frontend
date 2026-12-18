import { statusCodes } from '../../common/constants/status-codes.js'
import {
  environmentCodeFromSlug,
  environmentSetUpUrl,
  teamEnvironmentsUrl
} from '../../common/helpers/environment-names.js'
import { environmentNotFound } from '../environments/error-views.js'

/**
 * Where the team's environment pages used to be: the set-up page was at
 * `/teams/{slug}/{environment name}` and the Models tab at
 * `/teams/{slug}/models`.
 * Both now belong to the team's environments, so each answers
 * with a permanent redirect rather than a page of its own.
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
  }
}

export {
  addressRedirects
}
