/**
 * What every team page shows (build spec 6.3, 6.14): the team bar naming the
 * team, and the team's name after the page title.
 * @param {import('cheerio').CheerioAPI} $ the page
 * @param {string} [name] the team's name
 */
function expectTeamBar ($, name = 'Flood Risk Team') {
  expect($('[data-testid="team-bar-name"]').text()).toBe(name)
  expect($('title').text()).toContain(`, ${name} | AI Platform Portal`)
}

export {
  expectTeamBar
}
