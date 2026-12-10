import { getLimits } from './limits.js'

/**
 * Reads the limits for the request and keeps them on it, where a page's view
 * finds them as `businessLimits`. A page that is not validated by a schema
 * calls this itself; one that is gets it from {@link limitsExt}.
 * @param {import('@hapi/hapi').Request} request
 * @returns {Promise<object>}
 */
async function useLimits (request) {
  request.app.limits = await getLimits(request)

  return request.app.limits
}

/**
 * Route `ext` for a route whose validation depends on the backend's limits:
 * reads them before validation runs, where an error is the usual ApiError.
 * Use it with {@link validateWithLimits}.
 */
const limitsExt = {
  onPostAuth: {
    async method (request, h) {
      await useLimits(request)

      return h.continue
    }
  }
}

/**
 * A Hapi `validate` function that builds its Joi schema from the limits
 * `limitsExt` read, so the form is checked as the backend will check it.
 * @param {(limits: object) => import('joi').Schema} buildSchema
 */
function validateWithLimits (buildSchema) {
  return (value, options) =>
    buildSchema(options.context.app.request.limits).validateAsync(
      value,
      options
    )
}

export {
  useLimits,
  limitsExt,
  validateWithLimits
}
