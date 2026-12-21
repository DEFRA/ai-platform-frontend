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
    // The five steps the backend reports, in order, with its own words: the
    // page's original steps, every one shown (G-chunk-1d, Gx.6).
    const LABELS = [
      'Request recorded',
      'Change committed',
      'Setting up GPT-4o',
      'Checking your resources',
      'Preparing your client secret'
    ]

    function backendSteps (states, times = {}) {
      return states.map((state, index) => ({
        label: LABELS[index],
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

    test('shows every step the backend reports, in its own words', () => {
      expect(
        buildStepItems(backendSteps(Array(5).fill('pending'))).map(
          ({ text }) => text
        )
      ).toEqual(LABELS)
    })

    test('shows the client secret step too', () => {
      expect(
        buildStepItems(backendSteps(Array(5).fill('done'), TIMES)).at(-1).text
      ).toBe('Preparing your client secret')
    })

    test('has every step waiting, with no times, before it starts', () => {
      expect(
        buildStepItems(backendSteps(Array(5).fill('pending')))
      ).toEqual(
        LABELS.map((text) => ({ text, state: 'waiting', hint: undefined }))
      )
    })

    test('has done steps with times, one in progress, the rest waiting', () => {
      expect(
        buildStepItems(
          backendSteps(['done', 'done', 'current', 'pending', 'pending'], {
            0: TIMES[0],
            1: TIMES[1],
            2: TIMES[2]
          })
        )
      ).toEqual([
        { text: 'Request recorded', state: 'done', hint: '10:41' },
        { text: 'Change committed', state: 'done', hint: '10:42' },
        {
          text: 'Setting up GPT-4o',
          state: 'current',
          hint: 'Started at 10:43'
        },
        { text: 'Checking your resources', state: 'waiting', hint: undefined },
        {
          text: 'Preparing your client secret',
          state: 'waiting',
          hint: undefined
        }
      ])
    })

    test('has every step done, each with its own time', () => {
      expect(
        buildStepItems(backendSteps(Array(5).fill('done'), TIMES)).map(
          ({ state, hint }) => [state, hint]
        )
      ).toEqual([
        ['done', '10:41'],
        ['done', '10:42'],
        ['done', '10:43'],
        ['done', '10:44'],
        ['done', '10:45']
      ])
    })

    test('has a step with no time done, without one', () => {
      expect(
        buildStepItems(backendSteps(['done', 'current'])).map(
          ({ hint }) => hint
        )
      ).toEqual([undefined, undefined])
    })

    test('says a step failed, with when, and not that it started', () => {
      expect(
        buildStepItems(
          backendSteps(['done', 'done', 'failed', 'pending', 'pending'], TIMES)
        )[2]
      ).toEqual({
        text: 'Setting up GPT-4o',
        state: 'failed',
        hint: 'Failed at 10:43'
      })
    })

    test('keeps a step the backend adds after the fifth', () => {
      expect(buildStepItems(backendSteps(Array(7).fill('done')))).toHaveLength(
        7
      )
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
