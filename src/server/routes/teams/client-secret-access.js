import { statusCodes } from '../../common/constants/status-codes.js'
import { apiClient } from '../../common/helpers/api-client.js'
import { teamEnvironmentsUrl } from '../../common/helpers/environment-names.js'
import { setIssuedClientSecret } from '../../common/helpers/session.js'
import { isNotFound, loadTeamForView } from './team-view.js'

const SECRET_NAME = 'client secret'

/**
 * Keeps a new, rotated or viewed client secret for its own page, which shows
 * it once. It is held under its credential id, apart from the result of a
 * personal key, so finishing another journey first does not lose it.
 * @param {import('@hapi/hapi').Request} request
 * @param {{credentialId: string, secret: string, expiresAt?: string | null}}
 *   result
 */
function issueClientSecret (request, { credentialId, secret, expiresAt }) {
  setIssuedClientSecret(request, credentialId, {
    secret,
    credentialId,
    secretName: SECRET_NAME,
    expiresAt
  })
}

/**
 * The page for a client secret that is not one of the person's to see or
 * change: the same 404 for another team's, a personal key, one that does not
 * exist and a person who is not an admin.
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {string} slug - The team's slug.
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function clientSecretNotFound (h, slug) {
  return h
    .view('error/index', {
      pageTitle: 'Client secret not found',
      heading: 'Client secret not found',
      message:
        'This client secret is not one of this team’s, or you are ' +
        'not an admin of the team.',
      actionHref: teamEnvironmentsUrl(slug),
      actionText: 'Back to all environments'
    })
    .code(statusCodes.notFound)
}

/**
 * The team and its client secret, when the secret is the team's and the person
 * is one of its admins (only an admin can view, rotate or revoke it);
 * otherwise null, which reads as not found. A fault of the backend is thrown.
 * @param {import('@hapi/hapi').Request} request - With `slug` and
 *   `credentialId` in its params.
 * @returns {Promise<{team: object, credential: object, lock: object} | null>}
 */
async function readClientSecret (request) {
  const { slug, credentialId } = request.params
  let loaded
  let credential

  try {
    loaded = await loadTeamForView(request, slug)
    credential = await apiClient(request).get(
      `/v1/credentials/${encodeURIComponent(credentialId)}`
    )
  } catch (error) {
    if (isNotFound(error)) {
      return null
    }

    throw error
  }

  const { team, isAdmin } = loaded

  if (
    !isAdmin ||
    credential.tier !== 'team' ||
    credential.teamId !== team._id
  ) {
    return null
  }

  return { team, credential, lock: loaded.lock }
}

export {
  SECRET_NAME,
  clientSecretNotFound,
  issueClientSecret,
  readClientSecret
}
