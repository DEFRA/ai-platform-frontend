import { renderComponent } from '../../../../../fixtures/component-helpers.js'

const params = {
  caption: 'Development',
  heading: 'Rotate the client secret ending 6e14?',
  line: 'You’ll get a new secret on the next page.',
  warningText: 'Anything using the old secret stops working straight away.',
  buttonText: 'Rotate client secret',
  cancelHref: '/teams/flood-risk-mapping/environments/development',
  crumb: 'crumb-token'
}

function text ($element) {
  return $element.text().replace(/\s+/g, ' ').trim()
}

describe('Confirm action component', () => {
  test('sits in the one-half column', () => {
    const $page = renderComponent('confirm-action', params)

    expect($page('.govuk-grid-column-one-half')).toHaveLength(1)
    expect($page('.govuk-grid-column-two-thirds')).toHaveLength(0)
  })

  test('has the Back link, caption, h1, line, warning, button, Cancel', () => {
    const $page = renderComponent('confirm-action', params)
    const parts = [
      '.govuk-back-link',
      '.govuk-caption-l',
      'h1',
      '[data-testid="confirm-action-line"]',
      '.govuk-warning-text',
      'form button',
      '[data-testid="confirm-action-cancel"]'
    ]
    const order = $page(parts.join(', '))
      .map((_, element) =>
        element.name === 'h1' ? 'h1' : element.attribs.class
      )
      .get()

    expect(order).toEqual([
      expect.stringContaining('govuk-back-link'),
      'govuk-caption-l',
      'h1',
      'govuk-body',
      'govuk-warning-text',
      expect.stringContaining('govuk-button--warning'),
      'govuk-link'
    ])
  })

  test('asks the question in the one h1, with no "Are you sure"', () => {
    const $page = renderComponent('confirm-action', params)

    expect($page('h1')).toHaveLength(1)
    expect(text($page('h1'))).toBe('Rotate the client secret ending 6e14?')
    expect($page.root().text()).not.toMatch(/are you sure/i)
  })

  test('names what stops working in a warning', () => {
    const $page = renderComponent('confirm-action', params)

    expect(text($page('.govuk-warning-text__text'))).toBe(
      'Warning Anything using the old secret stops working straight away.'
    )
  })

  test('has one red button whose text is the action, and nothing green', () => {
    const $page = renderComponent('confirm-action', params)

    expect($page('button')).toHaveLength(1)
    expect($page('button').hasClass('govuk-button--warning')).toBe(true)
    expect(text($page('button'))).toBe('Rotate client secret')
  })

  test('posts with the crumb, and any hidden fields', () => {
    const $page = renderComponent('confirm-action', {
      ...params,
      hiddenFields: [{ name: 'credentialId', value: 'cred-1' }]
    })

    expect($page('form').attr('method')).toBe('post')
    expect($page('input[name="crumb"]').val()).toBe('crumb-token')
    expect($page('input[name="credentialId"]').val()).toBe('cred-1')
  })

  test('posts to this page unless told where', () => {
    expect(renderComponent('confirm-action', params)('form').attr('action'))
      .toBeUndefined()
    expect(
      renderComponent('confirm-action', { ...params, action: '/x' })('form')
        .attr('action')
    ).toBe('/x')
  })

  test('has a Cancel link back to where the person came from', () => {
    const $page = renderComponent('confirm-action', params)

    expect($page('[data-testid="confirm-action-cancel"]').text()).toBe('Cancel')
    expect($page('[data-testid="confirm-action-cancel"]').attr('href')).toBe(
      params.cancelHref
    )
  })

  test('points Back at the Cancel address unless given another', () => {
    expect(
      renderComponent('confirm-action', params)('.govuk-back-link').attr('href')
    ).toBe(params.cancelHref)
    expect(
      renderComponent('confirm-action', { ...params, backHref: '/back' })(
        '.govuk-back-link'
      ).attr('href')
    ).toBe('/back')
  })

  test('has no Yes and No radios and no summary list', () => {
    const $page = renderComponent('confirm-action', params)

    expect($page('input[type="radio"], .govuk-summary-list')).toHaveLength(0)
  })

  test('leaves out the caption and the line when there are none', () => {
    const $page = renderComponent('confirm-action', {
      ...params,
      caption: undefined,
      line: undefined
    })

    expect($page('.govuk-caption-l')).toHaveLength(0)
    expect($page('[data-testid="confirm-action-line"]')).toHaveLength(0)
  })

  test('shows an error summary between the Back link and the caption', () => {
    const $page = renderComponent('confirm-action', {
      ...params,
      errorSummary: [{ text: 'You are the only admin.' }]
    })
    const order = $page('.govuk-back-link, .govuk-error-summary, h1')
      .map((_, element) =>
        element.name === 'h1' ? 'h1' : element.attribs.class
      )
      .get()

    expect(order).toEqual([
      expect.stringContaining('govuk-back-link'),
      expect.stringContaining('govuk-error-summary'),
      'h1'
    ])
    expect(text($page('.govuk-error-summary__title'))).toBe(
      'There is a problem'
    )
    expect(text($page('.govuk-error-summary__list'))).toBe(
      'You are the only admin.'
    )
    expect($page('.govuk-error-summary__list a')).toHaveLength(0)
  })

  test('has no error summary unless given one', () => {
    expect(
      renderComponent('confirm-action', params)('.govuk-error-summary')
    ).toHaveLength(0)
  })

  test('escapes the heading', () => {
    const $page = renderComponent('confirm-action', {
      ...params,
      heading: '<b>x</b>?'
    })

    expect($page('h1 b')).toHaveLength(0)
  })
})
