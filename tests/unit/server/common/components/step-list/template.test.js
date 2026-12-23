import { renderComponent } from '../../../../../fixtures/component-helpers.js'

const items = [
  { text: 'Request recorded', state: 'done', hint: '10:01' },
  { text: 'Setting up GPT-4o', state: 'current' },
  { text: 'Preparing your client secret', state: 'waiting', hint: 'Next' }
]

function labels ($steps) {
  return $steps('[data-testid="step-list-item"]')
    .map((_, element) => $steps(element).find('.app-step-list__label').text())
    .get()
}

describe('Step list component', () => {
  test('renders an ordered list with a step for each item, in order', () => {
    const $steps = renderComponent('step-list', { items })

    expect($steps('ol.app-step-list')).toHaveLength(1)
    // Kept as a list for VoiceOver, which drops it when list-style is none.
    expect($steps('ol').attr('role')).toBe('list')
    expect(labels($steps)).toEqual([
      'Done: Request recorded',
      'In progress: Setting up GPT-4o',
      'Not started: Preparing your client secret'
    ])
  })

  test('marks each step done, current or waiting for its look', () => {
    const $steps = renderComponent('step-list', { items })
    const $items = $steps('[data-testid="step-list-item"]')

    expect($items.eq(0).hasClass('app-step-list__item--done')).toBe(true)
    expect($items.eq(1).hasClass('app-step-list__item--current')).toBe(true)
    expect($items.eq(2).hasClass('app-step-list__item--waiting')).toBe(true)
  })

  test(
    'puts visually hidden state text before each label and hides the ' +
      'circle from assistive technology',
    () => {
      const $steps = renderComponent('step-list', { items })
      const $first = $steps('[data-testid="step-list-item"]').first()

      expect($first.find('.govuk-visually-hidden').text()).toBe('Done: ')
      expect($first.find('.app-step-list__marker').attr('aria-hidden')).toBe(
        'true'
      )
    }
  )

  test('marks only the current step with aria-current', () => {
    const $steps = renderComponent('step-list', { items })

    expect($steps('[aria-current="step"]')).toHaveLength(1)
    expect(
      $steps('[aria-current="step"]').hasClass('app-step-list__item--current')
    ).toBe(true)
  })

  test('shows a hint under a label only when the step has one', () => {
    const $steps = renderComponent('step-list', { items })
    const $hints = $steps('.app-step-list__hint')

    // The step in progress always says so, under its label.
    expect($hints.map((_, hint) => $steps(hint).text()).get()).toEqual([
      '10:01',
      'In progress',
      'Next'
    ])
  })

  test(
    'says In progress under the current step, in place of its hint, and ' +
      'hides that line from a screen reader that already hears it',
    () => {
      const $steps = renderComponent('step-list', {
        items: [{ text: 'Setting up', state: 'current', hint: 'Started 10:42' }]
      })
      const $hint = $steps('.app-step-list__hint')

      expect($hint).toHaveLength(1)
      expect($hint.text()).toBe('In progress')
      expect($hint.attr('aria-hidden')).toBe('true')
      expect($steps('.app-step-list__label').text()).toBe(
        'In progress: Setting up'
      )
    }
  )

  test('shows a step with an unknown state as not started', () => {
    const $steps = renderComponent('step-list', {
      items: [{ text: 'Odd', state: 'exploded' }]
    })

    expect(labels($steps)).toEqual(['Not started: Odd'])
  })

  test(
    'shows a failed step as failed, with its own look and no ' + 'aria-current',
    () => {
      const $steps = renderComponent('step-list', {
        items: [
          { text: 'Request received', state: 'done' },
          { text: 'Checks passed', state: 'failed', hint: 'Failed at 10:43' }
        ]
      })
      const $failed = $steps('[data-testid="step-list-item"]').eq(1)

      expect(labels($steps)[1]).toBe('Failed: Checks passed')
      expect($failed.hasClass('app-step-list__item--failed')).toBe(true)
      expect($steps('[aria-current="step"]')).toHaveLength(0)
      expect($failed.find('.app-step-list__hint').text()).toBe(
        'Failed at 10:43'
      )
    }
  )

  test('escapes text and hints and adds any extra classes', () => {
    const $steps = renderComponent('step-list', {
      classes: 'extra',
      items: [{ text: '<b>Bold</b>', state: 'done', hint: '<i>x</i>' }]
    })

    expect($steps('ol').hasClass('extra')).toBe(true)
    expect($steps('b')).toHaveLength(0)
    expect($steps('i')).toHaveLength(0)
  })

  test('renders an empty list when there are no steps', () => {
    const $steps = renderComponent('step-list', { items: [] })

    expect($steps('[data-testid="step-list-item"]')).toHaveLength(0)
  })
})
