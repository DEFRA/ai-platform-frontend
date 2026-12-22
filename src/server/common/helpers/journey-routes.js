/**
 * The routes of one step of a journey: the page, and the form it posts when it
 * has one.
 * @param {string} path
 * @param {{get: {options?: object, handler: Function}, post?: {options?:
 *   object, handler: Function}}} step
 * @returns {import('@hapi/hapi').ServerRoute[]}
 */
function stepRoutes (path, { get, post }) {
  const routes = [
    { method: 'GET', path, options: get.options, handler: get.handler }
  ]

  if (post) {
    routes.push({
      method: 'POST',
      path,
      options: post.options,
      handler: post.handler
    })
  }

  return routes
}

/**
 * The address of a step of a journey: its base, the step (none for the first),
 * and the pairs that have a value as the query.
 * @param {string} base
 * @param {string} [step]
 * @param {Record<string, string | undefined | false>} [params]
 * @returns {string}
 */
function stepUrl (base, step = '', params = {}) {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value) {
      query.set(key, value)
    }
  }

  const stepSegment = step ? `/${step}` : ''
  const path = `${base}${stepSegment}`

  return query.size > 0 ? `${path}?${query}` : path
}

export {
  stepRoutes,
  stepUrl
}
