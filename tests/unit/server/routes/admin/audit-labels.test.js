import {
  ACTION_OPTIONS,
  ACTOR_TYPES,
  actionLabel,
  actorTypeLabel,
  outcomeTag
} from '../../../../../src/server/routes/admin/audit-labels.js'

describe('the action label', () => {
  test.each([
    ['user.signIn', 'Signed in'],
    ['team.create', 'Created a team'],
    ['team.setMemberRole', 'Changed a member’s role'],
    ['teamDeployment.request', 'Requested an environment'],
    ['credential.revoke', 'Revoked a credential'],
    ['operation.external', 'Platform operation']
  ])('says %s as "%s"', (action, label) => {
    expect(actionLabel({ action, code: null })).toBe(label)
  })

  test.each([
    ['not-a-member', 'Refused: not a member of the team'],
    ['admin-required', 'Refused: Team Admin role needed'],
    ['platform-admin-required', 'Refused: Platform Admin role needed'],
    ['self-add-refused', 'Refused: adding yourself to a team'],
    ['team-disabled', 'Refused: the team is disabled']
  ])('says an access refusal for %s as "%s"', (code, label) => {
    expect(actionLabel({ action: 'access.denied', code })).toBe(label)
  })

  test('says a refusal with a code it has no words for, with the code', () => {
    expect(actionLabel({ action: 'access.denied', code: 'odd-code' })).toBe(
      'Access refused (odd-code)'
    )
    expect(actionLabel({ action: 'access.denied', code: null })).toBe(
      'Access refused'
    )
  })

  test.each([
    ['admin.credentials.disable', 'Disabled a team’s credentials'],
    ['admin.credentials.enable', 'Enabled a team’s credentials'],
    ['admin.credential.revoke', 'Revoked a team’s secret'],
    ['admin.federation.remove', 'Removed a team’s federated application'],
    ['admin.operation.retry', 'Retried a team’s change'],
    ['admin.operation.reconcile', 'Reconciled a team’s change'],
    ['admin.team.disable', 'Disabled a team'],
    ['admin.team.enable', 'Enabled a team']
  ])('says the admin action %s as "%s"', (action, label) => {
    expect(actionLabel({ action, code: null })).toBe(label)
  })

  test(
    'offers the federation remove and the operation retry and ' +
      'reconcile to the Action filter, by their labels',
    () => {
      expect(
        ACTION_OPTIONS.filter(
          ({ value }) =>
            value === 'admin.federation.remove' ||
            value.startsWith('admin.operation.')
        ).map(({ value, text }) => [value, text])
      ).toEqual([
        ['admin.operation.reconcile', 'Reconciled a team’s change'],
        ['admin.federation.remove', 'Removed a team’s federated application'],
        ['admin.operation.retry', 'Retried a team’s change']
      ])
    }
  )

  test(
    'offers the team disable and enable actions to the Action filter, ' +
      'by their labels',
    () => {
      expect(
        ACTION_OPTIONS.filter(({ value }) =>
          value.startsWith('admin.team.')
        ).map(({ value, text }) => [value, text])
      ).toEqual([
        ['admin.team.disable', 'Disabled a team'],
        ['admin.team.enable', 'Enabled a team']
      ])
    }
  )

  test(
    'offers the two whole-environment credential actions to the Action ' +
      'filter, by their labels, and no whole-environment revoke',
    () => {
      expect(
        ACTION_OPTIONS.filter(({ value }) =>
          value.startsWith('admin.credentials.')
        ).map(({ text }) => text)
      ).toEqual([
        'Disabled a team’s credentials',
        'Enabled a team’s credentials'
      ])
    }
  )

  test('says a platform deployment, and offers it to the Action filter', () => {
    expect(actionLabel({ action: 'admin.platform.deploy', code: null })).toBe(
      'Deployed a platform release'
    )
    expect(
      ACTION_OPTIONS.find(({ value }) => value === 'admin.platform.deploy')
        ?.text
    ).toBe('Deployed a platform release')
  })

  test(
    'says how a platform deployment ended, and offers it to the Action ' +
      'filter',
    () => {
      expect(
        actionLabel({ action: 'platformPin.transition', code: 'deploy-failed' })
      ).toBe('Platform deployment changed state')
      expect(
        ACTION_OPTIONS.find(({ value }) => value === 'platformPin.transition')
          ?.text
      ).toBe('Platform deployment changed state')
    }
  )

  test(
    'shows the removed whole-environment revoke as its code, as for ' +
      'any action with no label',
    () => {
      expect(actionLabel({ action: 'admin.credentials.revoke' })).toBe(
        'admin.credentials.revoke'
      )
    }
  )

  test('shows the action as it is when it has no label yet', () => {
    expect(actionLabel({ action: 'admin.team.archive', code: null })).toBe(
      'admin.team.archive'
    )
  })
})

describe('the actor type label', () => {
  test.each([
    ['platform-admin', 'Platform Admin'],
    ['team-admin', 'Team Admin'],
    ['team-member', 'Team member'],
    ['person', 'Person with no team role'],
    ['system', 'System']
  ])('says the type %s as "%s"', (type, label) => {
    expect(actorTypeLabel(type)).toBe(label)
  })

  test('shows a type it does not know as it is', () => {
    expect(actorTypeLabel('robot')).toBe('robot')
  })

  test('offers the five types, in the order the filter shows them', () => {
    expect(ACTOR_TYPES.map(({ value }) => value)).toEqual([
      'platform-admin',
      'team-admin',
      'team-member',
      'person',
      'system'
    ])
  })
})

describe('the outcome tag', () => {
  test('says Done in green, Failed in red and Refused for a refusal', () => {
    expect(outcomeTag({ outcome: 'success', action: 'team.create' })).toEqual({
      text: 'Done',
      classes: 'govuk-tag--green'
    })
    expect(outcomeTag({ outcome: 'failure', action: 'team.create' })).toEqual({
      text: 'Failed',
      classes: 'govuk-tag--red'
    })
    expect(outcomeTag({ outcome: 'failure', action: 'access.denied' })).toEqual(
      { text: 'Refused', classes: 'govuk-tag--orange' }
    )
  })
})

describe('the action options', () => {
  test('offers each action once, by its plain label, in label order', () => {
    const labels = ACTION_OPTIONS.map(({ text }) => text)

    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)))
    expect(ACTION_OPTIONS.map(({ value }) => value)).toContain('access.denied')
    expect(
      ACTION_OPTIONS.find(({ value }) => value === 'access.denied').text
    ).toBe('Access refused')
    expect(new Set(ACTION_OPTIONS.map(({ value }) => value)).size).toBe(
      ACTION_OPTIONS.length
    )
  })
})
