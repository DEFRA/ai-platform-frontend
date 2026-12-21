import { renderComponent } from '../../../../../fixtures/component-helpers.js'

describe('Team bar component', () => {
  test('says "Team:", then the team name in bold', () => {
    const $bar = renderComponent('team-bar', { name: 'Flood risk mapping' })

    expect($bar('[data-testid="team-bar"]').text().replace(/\s+/g, ' ').trim())
      .toBe('Team: Flood risk mapping Change team')
    expect($bar('strong').text()).toBe('Flood risk mapping')
  })

  test('links "Change team" to the teams page by default', () => {
    const $bar = renderComponent('team-bar', { name: 'Flood risk mapping' })

    expect($bar('a').text().trim()).toBe('Change team')
    expect($bar('a').attr('href')).toBe('/teams')
  })

  test('leaves out "Change team" when the person has one team', () => {
    const $bar = renderComponent('team-bar', {
      name: 'Flood risk mapping',
      changeTeam: false
    })

    expect($bar('a')).toHaveLength(0)
    expect($bar('[data-testid="team-bar"]').text()).not.toContain(
      'Change team'
    )
  })

  test('escapes the team name', () => {
    const $bar = renderComponent('team-bar', { name: '<b>Team</b>' })

    expect($bar('strong b')).toHaveLength(0)
    expect($bar('strong').text()).toBe('<b>Team</b>')
  })

  test('uses govuk-body, so the text is 19px and no larger', () => {
    const $bar = renderComponent('team-bar', { name: 'Flood risk mapping' })

    expect($bar('p').hasClass('govuk-body')).toBe(true)
    expect($bar('[class*="govuk-body-l"], [class*="govuk-heading"]'))
      .toHaveLength(0)
  })
})
