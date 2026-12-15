import { renderComponent } from '../../../../../fixtures/component-helpers.js'

const params = {
  secret: 'mock_secret_0001',
  expiresOn: '9 March 2027',
  buttonText: 'Go to Development',
  buttonHref: '/teams/flood-risk-mapping/environments/development'
}

function text ($element) {
  return $element.text().replace(/\s+/g, ' ').trim()
}

describe('Show secret component', () => {
  test('sits in the one-half column with the h1 "Your client secret"', () => {
    const $page = renderComponent('show-secret', params)

    expect($page('.govuk-grid-column-one-half')).toHaveLength(1)
    expect($page('h1')).toHaveLength(1)
    expect(text($page('h1'))).toBe('Your client secret')
  })

  test('warns to copy it now and that seeing it again needs a reason', () => {
    const $page = renderComponent('show-secret', params)

    expect(text($page('.govuk-warning-text__text'))).toBe(
      'Warning Copy it now. To see it again, you’ll need to give a reason.'
    )
  })

  test('says nothing of "shown once"', () => {
    const $page = renderComponent('show-secret', params)

    expect($page.root().text()).not.toMatch(/shown once/i)
  })

  test('shows the secret in a pre block, readable with no script', () => {
    const $page = renderComponent('show-secret', params)

    expect($page('pre#show-secret-value').text()).toBe('mock_secret_0001')
  })

  test('hides the copy control until script reveals it, for the secret', () => {
    const $page = renderComponent('show-secret', params)
    const $copy = $page('[data-testid="show-secret-copy"]')

    expect($copy.attr('hidden')).toBeDefined()
    expect($copy.attr('type')).toBe('button')
    expect($copy.hasClass('govuk-button--secondary')).toBe(true)
    expect($copy.hasClass('app-show-secret__copy')).toBe(true)
    expect($copy.attr('data-copy-target')).toBe('show-secret-value')
    expect(text($copy)).toBe('Copy secret')
  })

  test('has an empty polite live region that the copy control names', () => {
    const $page = renderComponent('show-secret', params)
    const $status = $page('[data-testid="show-secret-status"]')

    expect($status.attr('aria-live')).toBe('polite')
    expect($status.text()).toBe('')
    expect(
      $page('[data-testid="show-secret-copy"]').attr('data-copy-status')
    ).toBe($status.attr('id'))
  })

  test('says when it expires', () => {
    const $page = renderComponent('show-secret', params)

    expect(text($page('[data-testid="show-secret-expiry"]'))).toBe(
      'It expires on 9 March 2027.'
    )
  })

  test('leaves the expiry line out when there is no expiry', () => {
    const $page = renderComponent('show-secret', {
      ...params,
      expiresOn: undefined
    })

    expect($page('[data-testid="show-secret-expiry"]')).toHaveLength(0)
    expect($page.root().text()).not.toMatch(/never|does not expire/i)
  })

  test('has one green button that goes on, and nothing red or grey', () => {
    const $page = renderComponent('show-secret', params)
    const $button = $page('a.govuk-button')

    expect($button).toHaveLength(1)
    expect(text($button)).toBe('Go to Development')
    expect($button.attr('href')).toBe(params.buttonHref)
    expect($button.hasClass('govuk-button--warning')).toBe(false)
    expect($button.hasClass('govuk-button--secondary')).toBe(false)
  })

  test('keeps the heading and the copy words when given others', () => {
    const $page = renderComponent('show-secret', {
      ...params,
      heading: 'Your key is ready',
      copyText: 'Copy key'
    })

    expect(text($page('h1'))).toBe('Your key is ready')
    expect(text($page('[data-testid="show-secret-copy"]'))).toBe('Copy key')
  })

  test('escapes the secret', () => {
    const $page = renderComponent('show-secret', {
      ...params,
      secret: '<b>x</b>'
    })

    expect($page('pre b')).toHaveLength(0)
    expect($page('pre').text()).toBe('<b>x</b>')
  })
})
