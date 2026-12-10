const statusCodes = {
  ok: 200,
  noContent: 204,
  movedPermanently: 301,
  found: 302,
  seeOther: 303,
  notModified: 304,
  badRequest: 400,
  unauthorized: 401,
  forbidden: 403,
  notFound: 404,
  imATeapot: 418,
  conflict: 409,
  unprocessableEntity: 422,
  internalServerError: 500,
  notImplemented: 501,
  badGateway: 502,
  serviceUnavailable: 503
}

export {
  statusCodes
}
