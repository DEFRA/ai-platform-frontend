import { statusCodes } from '../../common/constants/status-codes.js'
import { ApiError, apiClient } from '../../common/helpers/api-client.js'
import {
  setAccountNotification,
  takeAccountNotification
} from '../../common/helpers/session.js'
import { lockContext } from '../../common/helpers/team-lock.js'
import {
  errorOn,
  joiErrors,
  lastAdminMessage,
  loadAdminTeam,
  memberNotFoundView,
  membersUrl,
  noErrors,
  refusalView,
  REMOVE_CHANGE
} from './member-pages.js'
import { memberRoleSchema } from './members-schemas.js'
import {
  isNotFound,
  loadTeamForView,
  teamNotFoundView,
  teamTabs
} from './team-view.js'

function roleText (role) {
  return role === 'admin' ? 'Admin' : 'Member'
}

const CHANGE_ROLES = 'change roles'
const REMOVE_PEOPLE = 'remove people'

// The member a page is about: `me` is the signed-in person.
async function loadAdminMember (request, h, action) {
  const result = await loadAdminTeam(request, h, action)

  if (result.page) {
    return result
  }

  const { memberId } = request.params
  const member = result.loaded.members.find((candidate) =>
    memberId === 'me' ? candidate.isYou : candidate._id === memberId
  )

  if (!member) {
    return { page: memberNotFoundView(h, result.loaded.team) }
  }

  return { ...result, member }
}

function memberUrl (request, suffix) {
  const { slug, memberId } = request.params

  return `${membersUrl({ slug })}/${encodeURIComponent(memberId)}/${suffix}`
}

function memberApiPath (team, member) {
  return (
    `/v1/teams/${encodeURIComponent(team.slug)}/members/` +
    `${encodeURIComponent(member._id)}`
  )
}

function roleView (h, request, { team, member, role, errors = noErrors() }) {
  const heading = member.isYou
    ? 'Change your role'
    : `Change ${member.displayName}’s role`

  return h.view('teams/member-role', {
    pageTitle: `${errors.errorSummary ? 'Error: ' : ''}${heading}`,
    heading,
    team,
    backUrl: membersUrl(team),
    role,
    removeUrl: memberUrl(request, 'remove'),
    removeText: member.isYou
      ? 'Remove yourself from this team'
      : `Remove ${member.displayName} from this team`,
    ...errors
  })
}

// The team's own page (spec 6.11, sheet 25); a Platform Admin's has its own. A
// removal the backend refused for leaving no admin is said in an error summary.
// A person removing themselves is asked in the second person, to leave.
const REMOVE_OTHER = {
  warningText: 'They can no longer use the team’s models.',
  line:
    'Removing someone does not change the client secret. Rotate it if they ' +
    'had a copy.',
  buttonText: 'Remove member'
}
const REMOVE_YOU = {
  warningText: 'You can no longer use the team’s models.',
  line:
    'Leaving does not change the client secret. Ask a team admin to rotate ' +
    'it if you had a copy.',
  buttonText: 'Leave team'
}

function removeView (h, request, { team, member, errorMessage }) {
  const heading = member.isYou
    ? `Leave ${team.name}?`
    : `Remove ${member.displayName} from the team?`

  return h.view('pages/confirm-action', {
    pageTitle: `${errorMessage ? 'Error: ' : ''}${heading}`,
    team,
    confirmAction: {
      caption: team.name,
      heading,
      ...(member.isYou ? REMOVE_YOU : REMOVE_OTHER),
      backHref: memberUrl(request, 'role'),
      cancelHref: membersUrl(team),
      errorSummary: errorMessage ? [{ text: errorMessage }] : null
    }
  })
}

const ROLE_CHANGE = {
  you: 'change your role',
  other: (name) => `change ${name}’s role`
}

function memberRow (member, { team, isAdmin, locked }) {
  const memberSegment = member.isYou ? 'me' : encodeURIComponent(member._id)
  const name = member.isYou ? `${member.displayName} (you)` : member.displayName

  return {
    name,
    email: member.email,
    role: roleText(member.role),
    actionUrl:
      isAdmin && !locked ? `${membersUrl(team)}/${memberSegment}/role` : null,
    actionLocked: isAdmin && locked,
    actionText: 'Change member',
    actionHidden: `role of ${name}`
  }
}

/**
 * The team's Members tab: who is in it, and for admins the way to add
 * people and to change a person's role or remove them (screen 13).
 */
const membersController = {
  list: {
    async handler (request, h) {
      let loaded

      try {
        loaded = await loadTeamForView(request, request.params.slug)
      } catch (error) {
        if (isNotFound(error)) {
          return teamNotFoundView(h)
        }

        throw error
      }

      const { team, isAdmin, members, lock } = loaded
      const locked = lock.teamDisabled

      return h.view('teams/members', {
        pageTitle: 'Members',
        heading: 'Members',
        team,
        teamMenu: teamTabs(team, 'members'),
        notification: takeAccountNotification(request),
        ...lockContext(lock),
        isAdmin,
        addMemberUrl: `${membersUrl(team)}/add`,
        members: members.map((member) =>
          memberRow(member, { team, isAdmin, locked })
        )
      })
    }
  }
}

/**
 * An admin changes a person's role, or goes on to remove them (screen 15).
 * A team always keeps an admin: the backend refuses the change that would
 * leave it with none, and the page says what to do instead.
 */
const memberRoleController = {
  get: {
    async handler (request, h) {
      const { loaded, member, page } = await loadAdminMember(
        request,
        h,
        CHANGE_ROLES
      )

      return (
        page ??
        roleView(h, request, {
          team: loaded.team,
          member,
          role: member.role
        })
      )
    }
  },
  post: {
    options: {
      validate: {
        payload: memberRoleSchema,
        async failAction (request, h, error) {
          const { loaded, member, page } = await loadAdminMember(
            request,
            h,
            CHANGE_ROLES
          )

          return (
            page ??
            roleView(h, request, {
              team: loaded.team,
              member,
              role: member.role,
              errors: joiErrors(error)
            }).code(statusCodes.badRequest)
          ).takeover()
        }
      }
    },
    async handler (request, h) {
      const { loaded, member, page } = await loadAdminMember(
        request,
        h,
        CHANGE_ROLES
      )

      if (page) {
        return page
      }

      const { team } = loaded
      const { role } = request.payload

      try {
        await apiClient(request).patch(memberApiPath(team, member), { role })
      } catch (error) {
        if (error instanceof ApiError && error.code === 'last-admin') {
          return roleView(h, request, {
            team,
            member,
            role,
            errors: errorOn('role', lastAdminMessage(member, ROLE_CHANGE))
          }).code(statusCodes.conflict)
        }

        return refusalView(h, team, error, CHANGE_ROLES)
      }

      const now = role === 'admin' ? 'an admin' : 'a member'

      setAccountNotification(request, {
        type: 'success',
        message: member.isYou
          ? `You are now ${now}.`
          : `${member.displayName} is now ${now}.`
      })

      return h.redirect(membersUrl(team)).code(statusCodes.seeOther)
    }
  }
}

/**
 * An admin removes a person from the team, or someone removes themselves:
 * a confirm page that says the client secret is not changed (screen 15).
 */
const removeMemberController = {
  get: {
    async handler (request, h) {
      const { loaded, member, page } = await loadAdminMember(
        request,
        h,
        REMOVE_PEOPLE
      )

      return page ?? removeView(h, request, { team: loaded.team, member })
    }
  },
  post: {
    async handler (request, h) {
      const { loaded, member, page } = await loadAdminMember(
        request,
        h,
        REMOVE_PEOPLE
      )

      if (page) {
        return page
      }

      const { team } = loaded

      try {
        await apiClient(request).del(memberApiPath(team, member))
      } catch (error) {
        if (error instanceof ApiError && error.code === 'last-admin') {
          return removeView(h, request, {
            team,
            member,
            errorMessage: lastAdminMessage(member, REMOVE_CHANGE)
          }).code(statusCodes.conflict)
        }

        return refusalView(h, team, error, REMOVE_PEOPLE)
      }

      setAccountNotification(request, {
        type: 'success',
        message: member.isYou
          ? `You have been removed from ${team.name}.`
          : `${member.displayName} has been removed from ${team.name}.`
      })

      // Someone who has removed themselves can no longer see the team.
      return h
        .redirect(member.isYou ? '/teams' : membersUrl(team))
        .code(statusCodes.seeOther)
    }
  }
}

export {
  membersController,
  memberRoleController,
  removeMemberController
}
