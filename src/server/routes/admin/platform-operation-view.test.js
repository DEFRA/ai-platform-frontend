import { steps } from '#/test-helpers/environments-helpers.js'
import {
  deployedOperation,
  failedPlatformOperation,
  platformOperation
} from '#/test-helpers/platform-helpers.js'
import {
  buildOperationPage,
  needsEnvironment
} from './platform-operation-view.js'

const NOW = new Date('2026-11-26T12:00:00.000Z')

function build(response, context = {}) {
  return buildOperationPage(response.operation, { now: NOW, ...context })
}

function failed(code, overrides = {}) {
  const response = failedPlatformOperation(code, overrides)

  // A stale pin ends as a refused check: its state is `checks-failed`.
  if (code === 'stale-revision') {
    response.operation.state = 'checks-failed'
  }

  return response
}

describe('buildOperationPage: in progress (06, 14, 14b)', () => {
  test('is headed Deploying {release} to {environment} and says where it is, with the steps and who asked', () => {
    const page = build(platformOperation())

    expect(page).toMatchObject({
      phase: 'progress',
      inProgress: true,
      heading: 'Deploying v0.15.0 to Infradev',
      pageTitle: 'Deploying v0.15.0 to Infradev - Admin',
      stepText: 'Step 3 of 5',
      askedBy: 'Asked for by Jo Bloggs at 11:24',
      failure: null,
      retry: null,
      lead: 'You can leave this page and come back. Progress also shows on the Platform deployments tab.'
    })
    expect(page.env).toEqual({ code: 'infradev', name: 'Infradev' })
    expect(page.steps.map(({ text, state }) => [text, state])).toEqual([
      ['Request received', 'done'],
      ['Checks passed', 'done'],
      ['Deploying', 'current'],
      ['Deployed', 'waiting'],
      ['Ready to use', 'waiting']
    ])
  })

  test('links to the run only when it is an https address', () => {
    expect(build(platformOperation()).runUrl).toBe(
      'https://github.com/DEFRA/ai-platform-deployments/actions/runs/7'
    )
    expect(
      build(platformOperation({ runUrl: 'javascript:alert(1)' })).runUrl
    ).toBeNull()
    expect(build(platformOperation({ runUrl: null })).runUrl).toBeNull()
  })

  test('still reads as in progress between Deployed and Ready to use, when the last step is not yet done', () => {
    const page = build(
      platformOperation({
        state: 'deployed',
        steps: steps(['done', 'done', 'done', 'current', 'todo'])
      })
    )

    expect(page.phase).toBe('progress')
    expect(page.stepText).toBe('Step 4 of 5')
  })

  test('has no order tag for a release in order', () => {
    expect(build(platformOperation()).order).toBeNull()
  })

  test('tags an out of order deployment orange and says which environment has not run the release', () => {
    const page = build(
      platformOperation({
        environment: 'qa',
        platform: {
          release: 'v0.15.0',
          previousRelease: 'v0.13.2',
          order: 'out-of-order',
          reason: 'Needed for QA testing this week.'
        }
      }),
      { promotesFrom: 'infradev' }
    )

    expect(page.order).toEqual({
      tag: { text: 'Out of order', tagClass: 'govuk-tag--orange' },
      text: 'Infradev has not run v0.15.0.'
    })
  })

  test('says "The environment before it" when the environment before is not known', () => {
    const page = build(
      platformOperation({
        environment: 'qa',
        platform: {
          release: 'v0.15.0',
          previousRelease: 'v0.13.2',
          order: 'out-of-order',
          reason: 'Needed.'
        }
      })
    )

    expect(page.order.text).toBe(
      'The environment before it has not run v0.15.0.'
    )
  })

  test('tags a rollback and explains it against the release when it was asked for, naming no release (P2-F9)', () => {
    const page = build(
      platformOperation({
        platform: {
          release: 'v0.13.2',
          previousRelease: 'v0.14.0',
          order: 'rollback',
          reason: 'v0.14.0 broke the queue.'
        }
      })
    )

    expect(page.order).toEqual({
      tag: { text: 'Rollback', tagClass: 'govuk-tag--blue' },
      text: 'Earlier than Infradev’s release when this deployment was asked for.'
    })
    expect(page.order.text).not.toContain('v0.14.0')
  })

  test('says the same of a rollback when no previous release is recorded (P2-F9)', () => {
    const page = build(
      platformOperation({
        platform: {
          release: 'v0.13.2',
          previousRelease: null,
          order: 'rollback',
          reason: 'Needed.'
        }
      })
    )

    expect(page.order.text).toBe(
      'Earlier than Infradev’s release when this deployment was asked for.'
    )
  })
})

describe('buildOperationPage: deployed (07, 15, 15b)', () => {
  test('is a Deployed panel with release, previous release, who asked, when it finished and the run (AC1)', () => {
    const page = build(deployedOperation())

    expect(page).toMatchObject({
      phase: 'done',
      inProgress: false,
      heading: 'v0.15.0 deployed to Infradev',
      pageTitle: 'v0.15.0 deployed to Infradev - Admin',
      panelTitle: 'v0.15.0 deployed',
      panelText: 'to Infradev',
      rollbackText: 'Deploy v0.14.0 to Infradev to roll it back.'
    })
    expect(page.rows).toEqual([
      { key: 'Release', value: 'v0.15.0' },
      { key: 'Previous release', value: 'v0.14.0' },
      { key: 'Asked for', value: 'By Jo Bloggs at 11:24' },
      { key: 'Finished', value: 'Today at 11:58' },
      {
        key: 'Run report',
        runUrl:
          'https://github.com/DEFRA/ai-platform-deployments/actions/runs/7'
      }
    ])
  })

  test('leaves out the previous release, the roll back words and the run when there is none', () => {
    const page = build(
      deployedOperation({
        runUrl: null,
        platform: {
          release: 'v0.15.0',
          previousRelease: null,
          order: 'in-order',
          reason: null
        }
      })
    )

    expect(page.rows.map(({ key }) => key)).toEqual([
      'Release',
      'Asked for',
      'Finished'
    ])
    expect(page.rollbackText).toBeNull()
  })

  test('shows the Order tag and the reason of an out of order deployment (15)', () => {
    const page = build(
      deployedOperation({
        environment: 'qa',
        platform: {
          release: 'v0.15.0',
          previousRelease: 'v0.13.2',
          order: 'out-of-order',
          reason: 'A fix is needed for QA testing this week.'
        }
      }),
      { promotesFrom: 'infradev' }
    )
    const order = page.rows.find(({ key }) => key === 'Order')
    const reason = page.rows.find(({ key }) => key === 'Reason')

    expect(order.tag.text).toBe('Out of order')
    expect(order.text).toBe('Infradev has not run v0.15.0.')
    expect(reason.value).toBe('A fix is needed for QA testing this week.')
  })

  test('shows the order Rollback and the reason of a rollback (AC2)', () => {
    const page = build(
      deployedOperation({
        platform: {
          release: 'v0.13.2',
          previousRelease: 'v0.14.0',
          order: 'rollback',
          reason: 'v0.14.0 broke the queue.'
        }
      })
    )

    expect(page.rows.find(({ key }) => key === 'Order').tag.text).toBe(
      'Rollback'
    )
    expect(page.rows.find(({ key }) => key === 'Reason').value).toBe(
      'v0.14.0 broke the queue.'
    )
  })

  test('masks a requester whose name is an email address', () => {
    const page = build(
      deployedOperation({ requestedByName: 'jo@defra.gov.uk' })
    )

    expect(
      page.rows.find(({ key }) => key === 'Asked for').value
    ).not.toContain('jo@defra.gov.uk')
  })

  test('says Asked for with no name when the backend gives none', () => {
    const page = build(deployedOperation({ requestedByName: null }))

    expect(page.rows.find(({ key }) => key === 'Asked for').value).toBe(
      'At 11:24'
    )
  })

  test('leaves out Finished when the backend gives no time', () => {
    const page = build(deployedOperation({ finishedAt: null }))

    expect(page.rows.map(({ key }) => key)).not.toContain('Finished')
  })
})

describe('buildOperationPage: failed', () => {
  test('a checks refusal says nothing changed and offers Choose another release only, no Try again (08, AC7a)', () => {
    const page = build(failed('checks-failed'), { runsNow: 'v0.14.0' })

    expect(page).toMatchObject({
      phase: 'failed',
      kind: 'checks',
      inProgress: false,
      heading: 'v0.15.0 was not deployed to Infradev',
      pageTitle: 'v0.15.0 was not deployed to Infradev - Admin',
      lead: 'Nothing changed in Infradev. It still runs v0.14.0.',
      retry: null,
      chooseUrl: '/admin/platform/infradev/deploy',
      actionText: null
    })
    expect(page.failure).toEqual({
      reason: 'The plan would remove resources this release may not remove.',
      runUrl: 'https://github.com/DEFRA/ai-platform-deployments/actions/runs/8',
      reference: 'AIP-9C2D1'
    })
    expect(page.steps.map(({ state }) => state)).toEqual([
      'done',
      'failed',
      'waiting',
      'waiting',
      'waiting'
    ])
  })

  test('a checks refusal says only that nothing changed where what the environment runs is not known, whatever pin it carries (P2-F1)', () => {
    const page = build(failed('checks-failed'))

    expect(page.lead).toBe('Nothing changed in Infradev.')
  })

  test('a checks refusal names what the environment runs, not the pin the operation replaced (P2-F1)', () => {
    const page = build(
      failed('checks-failed', {
        platform: {
          release: 'v0.16.0',
          previousRelease: 'v0.15.0',
          order: 'in-order',
          reason: null
        }
      }),
      { runsNow: 'v0.14.0' }
    )

    expect(page.lead).toBe(
      'Nothing changed in Infradev. It still runs v0.14.0.'
    )
  })

  test('never offers Try again for a checks refusal, even if the backend said it could be retried', () => {
    expect(build(failed('checks-failed', { retryable: true })).retry).toBeNull()
  })

  test('a stale pin says the release changed after the choice, that nothing changed, and offers Choose another release only (AC6)', () => {
    const page = build(failed('stale-revision'))

    expect(page).toMatchObject({
      phase: 'failed',
      kind: 'stale',
      heading: 'v0.15.0 was not deployed to Infradev',
      lead: 'Infradev’s release changed after you chose v0.15.0, so this deployment was not made. Nothing changed in Infradev.',
      retry: null
    })
  })

  test('a failed apply says it may be partly done, in the words the user chose (08b, AC7b, Q3 A)', () => {
    const page = build(failed('deploy-failed'), { runsNow: 'v0.14.0' })

    expect(page).toMatchObject({
      phase: 'failed',
      kind: 'apply',
      heading: 'v0.15.0 was not deployed to Infradev',
      lead: 'Infradev may now be partly on v0.15.0. The apply may have changed some resources before it stopped. View the run to see what changed.',
      actionText:
        'Try again, or choose another release, such as v0.14.0, to put it back.',
      retry: {
        url: '/admin/platform/operations/op-platform-1/retry',
        text: 'Try again'
      }
    })
  })

  test('a failed apply names what the environment runs to put it back, not the pin the operation replaced (P2-F1)', () => {
    const page = build(
      failed('deploy-failed', {
        platform: {
          release: 'v0.16.0',
          previousRelease: 'v0.15.0',
          order: 'in-order',
          reason: null
        }
      }),
      { runsNow: 'v0.14.0' }
    )

    expect(page.actionText).toBe(
      'Try again, or choose another release, such as v0.14.0, to put it back.'
    )
  })

  test('a failed apply does not name a release to put it back to where what the environment runs is not known, whatever pin it carries (P2-F1)', () => {
    const page = build(failed('deploy-failed'))

    expect(page.actionText).toBe('Try again, or choose another release.')
  })

  test('a failed apply offers no Try again when the backend says it cannot be retried', () => {
    const page = build(failed('deploy-failed', { retryable: false }), {
      runsNow: 'v0.14.0'
    })

    expect(page.retry).toBeNull()
    expect(page.actionText).toBe(
      'Choose another release, such as v0.14.0, to put it back.'
    )
  })

  test('a timed-out deployment the backend says cannot be retried offers Choose another release only', () => {
    const page = build(failed('timed-out', { retryable: false }))

    expect(page.retry).toBeNull()
    expect(page.actionText).toBe('Choose another release.')
  })

  test('a timed-out deployment shows its reference and offers Try again to resume it (AC7c)', () => {
    const page = build(failed('timed-out'))

    expect(page).toMatchObject({
      phase: 'failed',
      kind: 'timed-out',
      heading: 'v0.15.0 did not finish deploying to Infradev',
      pageTitle: 'v0.15.0 did not finish deploying to Infradev - Admin',
      lead: 'We stopped waiting for this deployment to finish, so we cannot say whether Infradev is on v0.15.0. View the run to see what changed.',
      actionText:
        'Try again to carry on from where it stopped, or choose another release.',
      retry: {
        url: '/admin/platform/operations/op-platform-1/retry',
        text: 'Try again'
      }
    })
  })

  test('a timed-out deployment with no reason from the backend says it did not finish in time', () => {
    const response = failed('timed-out')

    response.operation.failure.reason = null

    expect(build(response).failure.reason).toBe(
      'It did not finish in the time allowed.'
    )
  })

  test('a failure of another kind is shown with its reason and offers Choose another release only', () => {
    const response = failed('something-new')

    response.operation.retryable = true

    const page = build(response)

    expect(page).toMatchObject({
      phase: 'failed',
      kind: 'other',
      heading: 'v0.15.0 did not finish deploying to Infradev',
      lead: 'This deployment did not go through. Read why below.',
      retry: null
    })
  })

  test('a failed step with no failure from the backend is still a failure, shown without a reason', () => {
    const page = build(
      platformOperation({
        state: 'deploy-failed',
        steps: steps(['done', 'done', 'failed', 'todo', 'todo']),
        failure: null
      })
    )

    expect(page.phase).toBe('failed')
    expect(page.kind).toBe('other')
    expect(page.failure).toBeNull()
  })

  test('shows no run when the failure names an address that is not https', () => {
    const response = failed('deploy-failed')

    response.operation.failure.runUrl = 'http://example.test/run'

    expect(build(response).failure.runUrl).toBeNull()
  })
})

describe('needsEnvironment', () => {
  test.each([
    ['a refused check', failed('checks-failed')],
    ['a failed apply', failed('deploy-failed')],
    [
      'an out of order deployment in progress',
      platformOperation({
        platform: {
          release: 'v0.15.0',
          previousRelease: 'v0.13.2',
          order: 'out-of-order',
          reason: 'A fix is needed.'
        }
      })
    ]
  ])('is true for %s, whose words name an environment', (_name, response) => {
    expect(needsEnvironment(response.operation)).toBe(true)
  })

  test.each([
    ['a deployment in order in progress', platformOperation()],
    ['a deployment in order that is done', deployedOperation()],
    ['a pin that moved', failed('stale-revision')],
    ['a timed-out deployment', failed('timed-out')],
    ['a failure of another kind', failed('something-new')]
  ])('is false for %s, whose words name none', (_name, response) => {
    expect(needsEnvironment(response.operation)).toBe(false)
  })
})
