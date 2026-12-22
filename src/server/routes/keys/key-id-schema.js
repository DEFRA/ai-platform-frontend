import Joi from 'joi'

import { statusCodes } from '../../common/constants/status-codes.js'
import { notFoundPage } from '../../common/helpers/not-found-page.js'

// A key's id is a MongoDB ObjectId: 24 hexadecimal characters. Anything else
// cannot be one of the person's keys, and a `/`, `?` or `..` in it would send
// the call made on the person's behalf to another address of the API, so it is
// refused here before any call is made.
const KEY_ID = /^[a-f0-9]{24}$/i

const keyParamsSchema = Joi.object({
  id: Joi.string().pattern(KEY_ID).required()
}).unknown(false)

// The shared Page not found, for a key that is not there or not the person's.
function keyNotFound (h) {
  return h.view('error/index', notFoundPage()).code(statusCodes.notFound)
}

// An id that cannot be a key's is Page not found, the same page as a key that
// does not exist: nothing is read from the API for it.
function keyIdNotFound (_request, h) {
  return keyNotFound(h).takeover()
}

// The validation of every route that has a key in its path.
const keyRouteValidation = {
  params: keyParamsSchema,
  failAction: keyIdNotFound
}

export {
  keyNotFound,
  keyParamsSchema,
  keyRouteValidation
}
