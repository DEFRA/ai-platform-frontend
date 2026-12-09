import { renderComponent } from '../../../../../fixtures/component-helpers.js'

describe('Heading Component', () => {
  let $heading

  describe('With caption above', () => {
    beforeEach(() => {
      $heading = renderComponent('heading', {
        text: 'GPT-4o',
        caption: 'OpenAI',
        captionAbove: true
      })
    })

    test('puts the caption before the heading', () => {
      const $caption = $heading('[data-testid="app-heading-caption"]')

      expect($caption.text().trim()).toBe('OpenAI')
      expect($caption.hasClass('govuk-caption-xl')).toBe(true)
      expect(
        $caption.nextAll('[data-testid="app-heading-title"]')
      ).toHaveLength(1)
    })

    test('renders the caption once', () => {
      expect($heading('[data-testid="app-heading-caption"]')).toHaveLength(1)
    })
  })

  describe('With caption', () => {
    beforeEach(() => {
      $heading = renderComponent('heading', {
        text: 'Services',
        caption: 'A page showing available services'
      })
    })

    test('renders the app heading component', () => {
      expect($heading('[data-testid="app-heading"]')).toHaveLength(1)
    })

    test('contains the expected heading', () => {
      expect($heading('[data-testid="app-heading-title"]').text().trim()).toBe(
        'Services'
      )
    })

    test('has the expected heading caption', () => {
      expect(
        $heading('[data-testid="app-heading-caption"]').text().trim()
      ).toBe('A page showing available services')
    })
  })
})
