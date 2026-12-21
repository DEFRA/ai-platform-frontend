import { renderComponent } from '../../../../../fixtures/component-helpers.js'

const ukModel = {
  slug: 'gpt-4o',
  displayName: 'GPT-4o',
  goodFor: 'Chat assistants, summarising documents',
  forATeam: 'Yes',
  onYourOwn: 'Yes'
}

const notYetModel = {
  ...ukModel,
  slug: 'gpt-5-mini',
  displayName: 'GPT-5 mini',
  forATeam: 'Not yet',
  onYourOwn: 'Not yet'
}

describe('Model table component', () => {
  test('has the four columns of the design', () => {
    const $table = renderComponent('model-table', { models: [ukModel] })
    const headings = $table('th[scope="col"]')
      .map((_, th) => $table(th).text().trim())
      .get()

    expect(headings).toEqual(['Model', 'Good for', 'For a team', 'On your own'])
  })

  test('renders a row per model', () => {
    const $table = renderComponent('model-table', {
      models: [ukModel, notYetModel]
    })

    expect($table('[data-testid="model-table-row"]')).toHaveLength(2)
  })

  test('links the name to the model page and shows what it is good for', () => {
    const $table = renderComponent('model-table', { models: [ukModel] })
    const $link = $table('[data-testid="model-table-link"]')

    expect($link.attr('href')).toBe('/models/gpt-4o')
    expect($link.text().trim()).toBe('GPT-4o')
    expect($table('[data-testid="model-table-good-for"]').text().trim()).toBe(
      'Chat assistants, summarising documents'
    )
  })

  test('says Yes or Not yet for a team and for on your own', () => {
    const $table = renderComponent('model-table', {
      models: [ukModel, notYetModel]
    })
    const cells = (testid) =>
      $table(`[data-testid="${testid}"]`)
        .map((_, cell) => $table(cell).text().trim())
        .get()

    expect(cells('model-table-team')).toEqual(['Yes', 'Not yet'])
    expect(cells('model-table-own')).toEqual(['Yes', 'Not yet'])
  })

  test('has the model as the only link in a row, and no button or tag', () => {
    const $table = renderComponent('model-table', {
      models: [ukModel, notYetModel]
    })

    expect($table('[data-testid="model-table-row"] a')).toHaveLength(2)
    expect($table('.govuk-button, button')).toHaveLength(0)
    expect($table('.govuk-tag')).toHaveLength(0)
  })

  test('says no more than Yes or Not yet about where a model runs', () => {
    const $table = renderComponent('model-table', { models: [ukModel] })

    expect($table('.govuk-hint')).toHaveLength(0)
    expect($table.root().text()).not.toMatch(/UK or EU|Runs in/)
  })

  test('has a visually hidden caption', () => {
    const $table = renderComponent('model-table', { models: [ukModel] })

    expect($table('caption').hasClass('govuk-visually-hidden')).toBe(true)
  })

  test('says "None yet." when there are no models, with no empty table', () => {
    const $table = renderComponent('model-table', { models: [] })

    expect($table('[data-testid="model-table-empty"]').text().trim()).toBe(
      'None yet.'
    )
    expect($table('table')).toHaveLength(0)
  })
})
