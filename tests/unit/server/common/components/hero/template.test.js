import { renderComponent } from '../../../../../fixtures/component-helpers.js'

const params = {
  heading: 'Get AI model access',
  lead: 'Use approved AI models in your Defra service.',
  buttonText: 'Get started',
  buttonHref: '/start'
}

describe('Hero component', () => {
  test('has the heading as the one h1, with a lead under it', () => {
    const $hero = renderComponent('hero', params)

    expect($hero('h1')).toHaveLength(1)
    expect($hero('h1').text()).toBe('Get AI model access')
    expect($hero('.app-hero__lead').text()).toBe(
      'Use approved AI models in your Defra service.'
    )
  })

  test('has one button, white on the band, to where the page says', () => {
    const $hero = renderComponent('hero', params)
    const button = $hero('a.govuk-button')

    expect($hero('.govuk-button')).toHaveLength(1)
    expect(button.text().trim()).toBe('Get started')
    expect(button.attr('href')).toBe('/start')
    expect(button.hasClass('govuk-button--inverse')).toBe(true)
  })

  test('puts a test id on the button only when it is given one', () => {
    const without = renderComponent('hero', params)
    const given = renderComponent('hero', {
      ...params,
      buttonTestId: 'home-add-to-team'
    })

    expect(without('a.govuk-button').attr('data-testid')).toBeUndefined()
    expect(given('a.govuk-button').attr('data-testid')).toBe('home-add-to-team')
  })

  test('escapes the text', () => {
    const $hero = renderComponent('hero', { ...params, heading: '<b>x</b>' })

    expect($hero('h1 b')).toHaveLength(0)
    expect($hero('h1').text()).toBe('<b>x</b>')
  })
})
