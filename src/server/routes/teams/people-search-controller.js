import Joi from 'joi'

import { statusCodes } from '../../common/constants/status-codes.js'
import { ApiError } from '../../common/helpers/api-client.js'
import {
  useLimits,
  validateWithLimits
} from '../../common/helpers/limits-validation.js'
import { getSessionUser } from '../../common/helpers/session.js'
import { searchTeamPeople } from './team-people.js'

function searchSchema ({ search }) {
  return Joi.object({
    search: Joi.string().trim().min(search.min).max(search.max).required()
  })
}

function invalidMessage ({ search }) {
  return (
    `Enter ${search.min} to ${search.max} characters of a name or ` +
    'email address'
  )
}

const MESSAGES = {
  signedOut: 'Sign in to search for people',
  forbidden: 'Only an admin of this team can search for people',
  notFound: 'This team does not exist, or you are not a member',
  unavailable: 'We could not search the directory. Try again in a few minutes'
}

// Names and addresses: never cached by the browser or anything between.
function json (h, statusCode, body) {
  return h.response(body).code(statusCode).header('cache-control', 'no-store')
}

function refusal (h, error, messages) {
  if (!(error instanceof ApiError)) {
    throw error
  }

  if (error.statusCode === statusCodes.forbidden) {
    return json(h, statusCodes.forbidden, { message: messages.forbidden })
  }

  if (error.statusCode === statusCodes.notFound) {
    return json(h, statusCodes.notFound, { message: messages.notFound })
  }

  // The directory is down, the backend cannot be reached, or it failed: the
  // box can do nothing more than say so.
  return json(h, statusCodes.serviceUnavailable, {
    message: MESSAGES.unavailable
  })
}

// Signed out is answered before the limits are read: the backend refuses the
// app-only token on them, and the page needs the 401 to send the person to sign
// in.
const signedOutOrLimits = {
  onPostAuth: {
    async method (request, h) {
      if (!getSessionUser(request)) {
        return json(h, statusCodes.unauthorized, {
          message: MESSAGES.signedOut
        }).takeover()
      }

      await useLimits(request)

      return h.continue
    }
  }
}

/**
 * The search behind the add-member page's combobox: the people an admin of
 * the team could add, as JSON. It is a POST so that what was typed is never
 * in an address, and nothing here logs it. The CSRF token comes in a header,
 * from the page's own form. Signed out is answered with a 401 the page can
 * act on, rather than the redirect to sign in that other pages get.
 * @param {object} scope
 * @param {(request: object) => string} scope.ref - The team, from the address.
 * @param {(teamRef: string) => string} [scope.pathOf] - The team's address on
 *   the backend.
 * @param {{forbidden: string, notFound: string}} scope.messages - What the
 *   box says when refused.
 */
function createPeopleSearchController ({ ref, pathOf, messages }) {
  return {
    options: {
      app: { public: true },
      plugins: { crumb: { restful: true } },
      ext: signedOutOrLimits,
      validate: {
        payload: validateWithLimits(searchSchema),
        failAction: (request, h) =>
          json(h, statusCodes.badRequest, {
            message: invalidMessage(request.app.limits)
          }).takeover()
      }
    },
    async handler (request, h) {
      try {
        const people = await searchTeamPeople(
          request,
          ref(request),
          request.payload.search,
          pathOf
        )

        return json(h, statusCodes.ok, {
          items: people.map(({ oid, displayName, email }) => ({
            oid,
            displayName,
            email
          }))
        })
      } catch (error) {
        return refusal(h, error, messages)
      }
    }
  }
}

/** The search for the admins of a team, on the team's own pages. */
const peopleSearchController = createPeopleSearchController({
  ref: (request) => request.params.slug,
  messages: {
    forbidden: MESSAGES.forbidden,
    notFound: MESSAGES.notFound
  }
})

export {
  createPeopleSearchController,
  peopleSearchController
}
