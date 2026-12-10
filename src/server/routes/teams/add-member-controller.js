import { statusCodes } from '../../common/constants/status-codes.js'
import { ApiError } from '../../common/helpers/api-client.js'
import {
  limitsExt,
  validateWithLimits
} from '../../common/helpers/limits-validation.js'
import { getLimits } from '../../common/helpers/limits.js'
import { setAccountNotification } from '../../common/helpers/session.js'
import {
  carryAddKey,
  issueAddKey,
  keyForAdd,
  nextAddKeyGeneration,
  voidAddKey
} from './add-member-keys.js'
import {
  errorOn,
  joiErrors,
  noErrors,
  teamMemberScope
} from './member-pages.js'
import { addMemberSchema, isGuid, selectPerson } from './members-schemas.js'
import {
  addTeamMember,
  personProblem,
  searchTeamPeople
} from './team-people.js'

// What an admin is doing, as the page says it when they may not.
const ADD_PEOPLE = 'add people'

// A person the admin can choose, as the select list shows them. A person the
// matches no longer hold has only the label the field showed.
function personItems (people, chosenOid) {
  return [
    { value: '', text: selectPerson },
    ...people.map(({ oid, displayName, email, label }) => ({
      value: oid,
      text: label ?? `${displayName} - ${email}`,
      selected: oid === chosenOid
    }))
  ]
}

// The error for "no person" belongs on the select list when there is one to
// choose from, and otherwise on the text field, which is where the person
// is looked for.
function placeErrors (errors, hasList) {
  if (hasList || !errors.fieldErrors.oid) {
    return errors
  }

  const { oid, ...fieldErrors } = errors.fieldErrors

  return {
    errorSummary: errors.errorSummary.map((item) =>
      item.href === '#oid' ? { ...item, href: '#search' } : item
    ),
    fieldErrors: { ...fieldErrors, search: fieldErrors.search ?? oid }
  }
}

// `people` is the matches to choose from, or null when nobody has searched
// (or the search could not be made again). `searched` is for a page that is
// the answer to a search: only then does an empty list mean "no one found".
// `idempotencyKey` is the key of the add this form is for (see
// add-member-keys.js), carried in the form.
function addMemberView (
  h,
  scope,
  {
    team,
    values,
    idempotencyKey,
    people = null,
    searched = false,
    errors = noErrors()
  }
) {
  const hasList = Boolean(people?.length)
  const placed = placeErrors(errors, hasList)

  return h.view('teams/add-member', {
    pageTitle: `${placed.errorSummary ? 'Error: ' : ''}Add a member`,
    heading: 'Add a member',
    team,
    backUrl: scope.listUrl(team),
    searchUrl: scope.searchUrl(team),
    searchMin: h.request.app.limits.search.min,
    values,
    idempotencyKey,
    personItems: hasList ? personItems(people, values.oid) : null,
    personCount: people?.length,
    noMatches: searched && people?.length === 0,
    ...placed
  })
}

function asText (value) {
  return typeof value === 'string' ? value : ''
}

// What the form shows again: what was sent (which may not have passed
// validation), or, with nothing sent, the empty form with Member chosen.
// `query` is sent only by the form with script.
function submittedValues (payload) {
  return {
    action: payload?.action,
    search: asText(payload?.search),
    query: typeof payload?.query === 'string' ? payload.query : undefined,
    oid: asText(payload?.oid),
    role: payload ? asText(payload.role) : 'user'
  }
}

async function findAgain (request, scope, team, search) {
  const query = search.trim()
  const { min, max } = (await getLimits(request)).search

  if (query.length < min || query.length > max) {
    return null
  }

  try {
    return await searchTeamPeople(request, scope.ref(team), query, scope.pathOf)
  } catch (error) {
    if (error instanceof ApiError) {
      return null
    }

    throw error
  }
}

// The matches for a page that goes back to the admin after an add that was
// not made, so that the person chosen is still there to choose. It is no more
// than a convenience: with no text to search for, or a directory that does
// not answer, the page shows the error without the list.
//
// With script, the field holds the person's label and `query` what was typed,
// which is what is searched for. If the matches do not hold the person chosen
// (or there are none), the person is kept, as the label the field showed.
async function matchesAgain (request, scope, team, values) {
  const { oid, search, query } = values
  const scripted = typeof query === 'string'
  const people = await findAgain(
    request,
    scope,
    team,
    scripted ? query : search
  )

  if (
    !scripted ||
    !isGuid(oid) ||
    !search ||
    people?.some((person) => person.oid === oid)
  ) {
    return people
  }

  return [{ oid, label: search }, ...(people ?? [])]
}

async function searchPeople (request, h, scope, team, values) {
  const shown = { ...values, oid: '' }
  const idempotencyKey = carryAddKey(
    request,
    scope.ref(team),
    values.idempotencyKey
  )

  try {
    const people = await searchTeamPeople(
      request,
      scope.ref(team),
      values.search,
      scope.pathOf
    )

    return addMemberView(h, scope, {
      team,
      values: shown,
      idempotencyKey,
      people,
      searched: true
    })
  } catch (error) {
    const problem = personProblem(error)

    if (!problem) {
      return scope.refusalView(request, h, team, error, ADD_PEOPLE)
    }

    return addMemberView(h, scope, {
      team,
      values: shown,
      idempotencyKey,
      errors: errorOn('search', problem.text)
    }).code(problem.statusCode)
  }
}

async function addPerson (request, h, scope, team, values) {
  const { oid, role } = values
  const teamRef = scope.ref(team)
  const sentKey = keyForAdd(
    request,
    teamRef,
    { oid, role },
    values.idempotencyKey
  )
  let member

  try {
    member = await addTeamMember(
      request,
      teamRef,
      { oid, role },
      sentKey,
      scope.pathOf
    )
  } catch (error) {
    const problem = personProblem(error)

    if (!problem) {
      return scope.refusalView(request, h, team, error, ADD_PEOPLE)
    }

    // The form comes back with its own key, not the one sent, so the key is
    // always one this session issued and a retry is recognised. The backend
    // knows the key sent for another choice: the next try is a new add, with
    // a new form key (and, with no form key, a new generation).
    const reused = error.code === 'idempotency-key-reused'

    if (reused) {
      voidAddKey(request, values.idempotencyKey)
      nextAddKeyGeneration(request)
    }

    return addMemberView(h, scope, {
      team,
      values,
      idempotencyKey: reused
        ? issueAddKey(request, teamRef)
        : carryAddKey(request, teamRef, values.idempotencyKey),
      people: await matchesAgain(request, scope, team, values),
      errors: errorOn('oid', problem.text)
    }).code(problem.statusCode)
  }

  // The form's key is kept: the same form sent again (a double click, the
  // back button) is the same add, and the backend answers it as it did the
  // first. A later add of the same person and role without a form key is a
  // new one.
  nextAddKeyGeneration(request)
  setAccountNotification(request, {
    type: 'success',
    heading: `${member.displayName ?? 'This person'} has been added`,
    message: 'They can use the team straight away.'
  })

  return h.redirect(scope.listUrl(team)).code(statusCodes.seeOther)
}

/**
 * The add-member page and its form posts, for the pages of `scope`: a team's
 * own, for its admins (screen 14), or a Platform Admin's. The page searches as
 * the person types when it has script; without script, the Search button
 * posts the text and the page comes back with the matches.
 * @param {import('./member-pages.js').MemberScope} scope
 */
function createAddMemberController (scope) {
  return {
    get: {
      options: { ext: limitsExt },
      async handler (request, h) {
        const { loaded, page } = await scope.load(request, h, ADD_PEOPLE)

        return (
          page ??
          addMemberView(h, scope, {
            team: loaded.team,
            values: submittedValues(),
            idempotencyKey: issueAddKey(request, scope.ref(loaded.team))
          })
        )
      }
    },
    post: {
      options: {
        ext: limitsExt,
        validate: {
          payload: validateWithLimits(addMemberSchema),
          async failAction (request, h, error) {
            const { loaded, page } = await scope.load(request, h, ADD_PEOPLE)

            if (page) {
              return page.takeover()
            }

            const values = submittedValues(request.payload)
            const people =
              values.action === 'add'
                ? await matchesAgain(request, scope, loaded.team, values)
                : null

            return addMemberView(h, scope, {
              team: loaded.team,
              values,
              idempotencyKey: carryAddKey(
                request,
                scope.ref(loaded.team),
                request.payload?.idempotencyKey
              ),
              people,
              errors: joiErrors(error)
            })
              .code(statusCodes.badRequest)
              .takeover()
          }
        }
      },
      async handler (request, h) {
        const { loaded, page } = await scope.load(request, h, ADD_PEOPLE)

        if (page) {
          return page
        }

        const { action, ...values } = request.payload

        return action === 'add'
          ? addPerson(request, h, scope, loaded.team, values)
          : searchPeople(request, h, scope, loaded.team, values)
      }
    }
  }
}

/** An admin of a team adds people to it, from the team's own pages. */
const addMemberController = createAddMemberController(teamMemberScope)

export {
  createAddMemberController,
  addMemberController
}
