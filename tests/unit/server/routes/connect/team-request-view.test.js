import {
  buildApplicationStepItems,
  buildPipelineLinks,
  buildStepItems,
  supportReference
} from '../../../../../src/server/routes/connect/team-request-view.js'

describe('team-request-view', () => {
  describe('the support reference', () => {
    test(
      'is AIP- and the last five characters of the operation id, in ' +
        'upper case',
      () => {
        expect(supportReference('op-1234567-7f3k2')).toBe('AIP-7F3K2')
      }
    )

    test('uses the whole id when it is shorter than five characters', () => {
      expect(supportReference('ab1')).toBe('AIP-AB1')
    })

    test.each([undefined, null, '', 42])('has none for %s', (operationId) => {
      expect(supportReference(operationId)).toBeNull()
    })
  })

  describe('the step items', () => {
    // The five steps the backend reports, in order: request recorded, change
    // committed, setting up, resource check, and the last step (a client
    // secret, which people are not shown).
    function backendSteps (states, times = {}) {
      return states.map((state, index) => ({
        label: `Backend step ${index}`,
        state,
        at: times[index] ?? null
      }))
    }

    const TIMES = {
      0: '2026-10-21T10:41:00Z',
      1: '2026-10-21T10:42:00Z',
      2: '2026-10-21T10:43:00Z',
      3: '2026-10-21T10:44:00Z',
      4: '2026-10-21T10:45:00Z'
    }

    test('folds the five steps into three, named for people', () => {
      expect(
        buildStepItems(backendSteps(Array(5).fill('pending'))).map(
          ({ text }) => text
        )
      ).toEqual([
        'Request received',
        'Setting up the model',
        'Checking it works'
      ])
    })

    test('never shows a client secret step, whatever it is called', () => {
      const steps = backendSteps(Array(5).fill('done'), TIMES).map((step) => ({
        ...step,
        label: 'Preparing your client secret'
      }))

      expect(JSON.stringify(buildStepItems(steps))).not.toContain('secret')
    })

    test('has every step waiting, with no times, before it starts', () => {
      expect(buildStepItems(backendSteps(Array(5).fill('pending')))).toEqual([
        { text: 'Request received', state: 'waiting', hint: undefined },
        { text: 'Setting up the model', state: 'waiting', hint: undefined },
        { text: 'Checking it works', state: 'waiting', hint: undefined }
      ])
    })

    test('has the request received once its two steps are done', () => {
      expect(
        buildStepItems(
          backendSteps(['done', 'done', 'current', 'pending', 'pending'], {
            0: TIMES[0],
            1: TIMES[1],
            2: TIMES[2]
          })
        )
      ).toEqual([
        { text: 'Request received', state: 'done', hint: '10:41' },
        {
          text: 'Setting up the model',
          state: 'current',
          hint: 'Started at 10:43'
        },
        { text: 'Checking it works', state: 'waiting', hint: undefined }
      ])
    })

    test('has the request in progress while one of its steps is done', () => {
      expect(
        buildStepItems(
          backendSteps(['done', 'current', 'pending', 'pending', 'pending'], {
            0: TIMES[0],
            1: TIMES[1]
          })
        )[0]
      ).toEqual({
        text: 'Request received',
        state: 'current',
        hint: 'Started at 10:41'
      })
    })

    test('has the check in progress while only its first step is done', () => {
      expect(
        buildStepItems(
          backendSteps(['done', 'done', 'done', 'done', 'pending'], TIMES)
        ).at(-1)
      ).toEqual({
        text: 'Checking it works',
        state: 'current',
        hint: 'Started at 10:44'
      })
    })

    test('has every step done, each with the time of its first step', () => {
      expect(
        buildStepItems(backendSteps(Array(5).fill('done'), TIMES))
      ).toEqual(
        [
          { text: 'Request received', state: 'done', hint: '10:41' },
          { text: 'Setting up the model', state: 'done', hint: '10:43' },
          { text: 'Checking it works', state: 'done', hint: '10:44' }
        ]
      )
    })

    test('takes the time of the first step in a group that has one', () => {
      expect(
        buildStepItems(
          backendSteps(['done', 'done', 'done', 'done', 'done'], {
            1: TIMES[1],
            4: TIMES[4]
          })
        ).map(({ hint }) => hint)
      ).toEqual(['10:42', undefined, '10:45'])
    })

    test('says a step failed, with when, and not that it started', () => {
      expect(
        buildStepItems(
          backendSteps(['done', 'done', 'failed', 'pending', 'pending'], TIMES)
        )[1]
      ).toEqual({
        text: 'Setting up the model',
        state: 'failed',
        hint: 'Failed at 10:43'
      })
    })

    test('says a group failed when any of its steps failed', () => {
      expect(
        buildStepItems(
          backendSteps(['done', 'done', 'done', 'done', 'failed'], TIMES)
        ).at(-1).state
      ).toBe('failed')
    })

    test(
      'says when the failed step itself failed, not an earlier step in ' +
        'the same group that had already finished',
      () => {
        expect(
          buildStepItems(
            backendSteps(['done', 'done', 'done', 'done', 'failed'], TIMES)
          ).at(-1)
        ).toEqual({
          text: 'Checking it works',
          state: 'failed',
          hint: 'Failed at 10:45'
        })
      }
    )

    test('shows only the steps the backend has reached', () => {
      expect(
        buildStepItems(backendSteps(['done'])).map(({ text }) => text)
      ).toEqual(['Request received'])
      expect(
        buildStepItems(backendSteps(['done', 'done', 'current'])).map(
          ({ text }) => text
        )
      ).toEqual(['Request received', 'Setting up the model'])
      expect(
        buildStepItems(backendSteps(['done', 'done', 'done', 'current'])).map(
          ({ text }) => text
        )
      ).toEqual([
        'Request received',
        'Setting up the model',
        'Checking it works'
      ])
    })

    test('folds a step the backend adds after the fifth into the check', () => {
      expect(
        buildStepItems(
          backendSteps([
            'done',
            'done',
            'done',
            'done',
            'done',
            'pending',
            'pending'
          ])
        ).at(-1)
      ).toEqual({
        text: 'Checking it works',
        state: 'current',
        hint: undefined
      })
      expect(
        buildStepItems(backendSteps(Array(7).fill('done'))).map(
          ({ state }) => state
        )
      ).toEqual(['done', 'done', 'done'])
    })

    test('has no steps when the backend sends none', () => {
      expect(buildStepItems(null)).toEqual([])
      expect(buildStepItems(undefined)).toEqual([])
      expect(buildStepItems([])).toEqual([])
    })
  })

  describe('the pipeline links', () => {
    test('labels the submit run and the apply run, https only', () => {
      expect(
        buildPipelineLinks({
          submitRun: 'https://github.com/o/r/actions/runs/1',
          pullRequest: 'https://github.com/o/r/pull/7',
          applyRun: 'http://github.com/o/r/actions/runs/2'
        })
      ).toEqual([
        {
          href: 'https://github.com/o/r/actions/runs/1',
          text: 'Submit run'
        }
      ])
    })

    test('shows both runs in that order, and no pull request link', () => {
      expect(
        buildPipelineLinks({
          applyRun: 'https://github.com/o/r/actions/runs/2',
          pullRequest: 'https://github.com/o/r/pull/7',
          submitRun: 'https://github.com/o/r/actions/runs/1'
        })
      ).toEqual([
        { href: 'https://github.com/o/r/actions/runs/1', text: 'Submit run' },
        { href: 'https://github.com/o/r/actions/runs/2', text: 'Apply run' }
      ])
    })

    test('has none by default', () => {
      expect(buildPipelineLinks()).toEqual([])
    })
  })
  describe('the step items of connecting an application', () => {
    // The five steps of an operation, in order, with the backend's own status
    // names and times.
    function operationSteps (statuses, times = {}) {
      return statuses.map((status, index) => ({
        label: `Backend step ${index}`,
        status,
        at: times[index] ?? null
      }))
    }

    const TIMES = {
      0: '2026-10-21T10:41:00Z',
      1: '2026-10-21T10:42:00Z',
      2: '2026-10-21T10:43:00Z',
      3: '2026-10-21T10:44:00Z',
      4: '2026-10-21T10:45:00Z'
    }

    test('folds the five steps into three, named for people', () => {
      expect(
        buildApplicationStepItems(
          operationSteps(Array(5).fill('todo'))
        ).map(({ text }) => text)
      ).toEqual([
        'Request received',
        'Setting up the application',
        'Checking it works'
      ])
    })

    test('never shows the backend’s own step names', () => {
      const items = buildApplicationStepItems(
        operationSteps(Array(5).fill('done'), TIMES)
      )

      expect(JSON.stringify(items)).not.toContain('Backend step')
    })

    test.each([
      ['current todo todo todo todo', 'current waiting waiting'],
      ['done current todo todo todo', 'current waiting waiting'],
      ['done done current todo todo', 'done current waiting'],
      ['done done done current todo', 'done done current'],
      ['done done done done current', 'done done current'],
      ['done done done done done', 'done done done'],
      ['done done done done failed', 'done done failed'],
      ['done done failed todo todo', 'done failed waiting']
    ])('gives the steps "%s" the states "%s"', (statuses, states) => {
      expect(
        buildApplicationStepItems(operationSteps(statuses.split(' '))).map(
          ({ state }) => state
        )
      ).toEqual(states.split(' '))
    })

    test('gives each step the time it was reached, as a hint', () => {
      expect(
        buildApplicationStepItems(
          operationSteps(['done', 'done', 'current', 'todo', 'todo'], TIMES)
        ).map(({ hint }) => hint)
      ).toEqual(['10:41', 'Started at 10:43', undefined])
    })

    test('says when the step that failed failed', () => {
      expect(
        buildApplicationStepItems(
          operationSteps(['done', 'done', 'done', 'failed', 'todo'], TIMES)
        ).at(-1)
      ).toEqual({
        text: 'Checking it works',
        state: 'failed',
        hint: 'Failed at 10:44'
      })
    })

    test('reads a status it does not know as not started', () => {
      expect(
        buildApplicationStepItems(operationSteps(['weird'])).map(
          ({ state }) => state
        )
      ).toEqual(['waiting'])
    })

    test.each([null, undefined, []])('has no steps for %j', (steps) => {
      expect(buildApplicationStepItems(steps)).toEqual([])
    })
  })
})
