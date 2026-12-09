import { teamStatusTag } from
  '../../../../../src/server/common/helpers/team-status.js'

describe('the team status tag', () => {
  test.each([
    ['active', 'Active', 'govuk-tag--green'],
    ['disabled', 'Disabled', 'govuk-tag--grey'],
    ['pending-removal', 'Pending removal', 'govuk-tag--orange'],
    ['removed', 'Removed', 'govuk-tag--red']
  ])('Should show %s as %s', (status, text, classes) => {
    expect(teamStatusTag(status)).toEqual({ text, classes })
  })

  test('reads a team with no status as active', () => {
    expect(teamStatusTag(undefined)).toEqual({
      text: 'Active',
      classes: 'govuk-tag--green'
    })
  })

  test('shows a status it does not know as it is, in grey', () => {
    expect(teamStatusTag('archived')).toEqual({
      text: 'archived',
      classes: 'govuk-tag--grey'
    })
  })
})
