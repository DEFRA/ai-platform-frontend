// The platform team's changes to a team's status (disable and enable) in a
// team's words, for Recent changes. A status change reads the same to every
// member: no reason and no name, because the team is never told why or by
// whom.
import { environmentName } from
  '../../common/helpers/environment-names.js'

/** The most rows Recent changes shows, and the most each read asks for. */
const RECENT_CHANGES = 10

const STATUS_CHANGE_TEXT = {
  disabled: 'Team disabled by the platform team',
  enabled: 'Team enabled by the platform team'
}

function environmentsText (environments) {
  const names = (environments ?? []).map((code) => environmentName(code))

  return names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/**
 * The rows for the team's status changes: when, what and where. A change the
 * page does not know the words for is left out, so nothing unexplained is
 * shown.
 * @param {Array<{change: string, environments?: string[], at: string}>} changes
 * @returns {Array<{createdAt: string, change: string, environmentName: string |
 *   null}>}
 */
function buildStatusChangeRows (changes) {
  return changes
    .filter(({ change }) => Object.hasOwn(STATUS_CHANGE_TEXT, change))
    .map(({ change, environments, at }) => ({
      createdAt: at,
      change: STATUS_CHANGE_TEXT[change],
      environmentName: environmentsText(environments) || null
    }))
}

export {
  RECENT_CHANGES,
  buildStatusChangeRows
}
