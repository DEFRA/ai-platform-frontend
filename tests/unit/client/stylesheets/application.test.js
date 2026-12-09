import { compile, NodePackageImporter } from 'sass-embedded'

// The styles that the pages' layout relies on, read from the compiled
// application stylesheet (the same load paths as vite.config.js).
function compileApplication () {
  return compile('src/client/stylesheets/application.scss', {
    importers: [new NodePackageImporter()],
    loadPaths: [
      'node_modules',
      'src/client/stylesheets',
      'src/server',
      'src/server/common/components',
      'src/server/common/templates/partials'
    ],
    quietDeps: true
  }).css
}

/**
 * The declarations of every rule whose selector list is exactly `selector`
 * (outside or inside a media query), joined.
 * @param {string} css
 * @param {string} selector
 * @returns {string}
 */
function declarationsOf (css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const rules = css.matchAll(
    new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, 'g')
  )

  return [...rules].map((rule) => rule[1]).join('\n')
}

describe('Application stylesheet', () => {
  let css

  beforeAll(() => {
    css = compileApplication()
  }, 60000)

  test('Should give secondary text the GOV.UK secondary colour and 1rem', () => {
    const rule = declarationsOf(css, '.app-secondary-text')

    expect(rule).toMatch(
      /color:\s*var\(--govuk-secondary-text-colour,\s*#484949\)/
    )
    expect(rule).toMatch(/font-size:\s*1rem/)
  })

  test('Should keep the Copy buttons in the link colour, whatever the column around them', () => {
    const rule = declarationsOf(css, '.app-copy-value__button')

    expect(rule).toMatch(/color:\s*var\(--govuk-link-colour/)
    expect(rule).toMatch(/margin-left:\s*auto/)
  })

  test('Should limit the height of a scroll region of a card to about 20rem, scrolling vertically only', () => {
    const rule = declarationsOf(css, '.app-section-card__scroll')

    expect(rule).toMatch(/max-height:\s*20rem/)
    expect(rule).toMatch(/overflow-y:\s*auto/)
    expect(rule).toMatch(/overflow-x:\s*hidden/)
  })

  test('Should give the scroll region of a card and an environment card’s summary a dark boundary beside the yellow focus, so it is visible on white (WCAG 1.4.11)', () => {
    const darkBoundary =
      /box-shadow:\s*0 0 0 4px var\(--govuk-focus-colour,\s*#ffdd00\),\s*0 0 0 8px var\(--govuk-focus-text-colour,\s*#0b0c0c\)/i

    for (const selector of [
      '.app-section-card__scroll:focus',
      '.app-environment-card__summary:focus-visible'
    ]) {
      const focus = declarationsOf(css, selector)

      expect(focus).toMatch(/outline:\s*3px solid transparent/)
      expect(focus).toMatch(darkBoundary)
    }
  })

  test('Should give a scrolling table a focus indicator with a dark boundary beside the yellow, as GOV.UK focus does, so it is visible on white (WCAG 1.4.11)', () => {
    const focus = declarationsOf(css, '.app-table-scroll:focus')

    expect(focus).toMatch(/outline:\s*3px solid transparent/)
    expect(focus).toMatch(
      /box-shadow:\s*0 0 0 4px var\(--govuk-focus-colour,\s*#ffdd00\),\s*0 0 0 8px var\(--govuk-focus-text-colour,\s*#0b0c0c\)/i
    )
  })

  test('Should let an environment card’s rows use its whole width instead of GOV.UK’s 30, 50 and 20 percent columns', () => {
    const row = declarationsOf(
      css,
      '.app-environment-card__content .govuk-summary-list__row'
    )
    const spacer = declarationsOf(
      css,
      '.app-environment-card__content .govuk-summary-list__row::after'
    )

    expect(row).toMatch(/display:\s*block/)
    expect(spacer).toMatch(/display:\s*none/)

    const cells = declarationsOf(
      css,
      '.app-environment-card__content .govuk-summary-list__key,\n.app-environment-card__content .govuk-summary-list__value'
    )

    expect(cells).toMatch(/display:\s*block/)
    expect(cells).toMatch(/width:\s*100%/)
  })

  test('Should keep the Available and Not available yet labels at 16px on one line, in a grey band under the title', () => {
    const tag = declarationsOf(css, '.app-environment-card__status .govuk-tag')
    const band = declarationsOf(css, '.app-environment-card__status')

    expect(tag).toMatch(/font-size:\s*1rem/)
    expect(tag).toMatch(/white-space:\s*nowrap/)
    expect(band).toMatch(/background-color/)
  })

  test('Should put the display name on its own smaller line under the environment name', () => {
    const subtitle = declarationsOf(css, '.app-environment-card__subtitle')

    expect(subtitle).toMatch(/display:\s*block/)
    expect(subtitle).toMatch(/font-size:\s*1rem/)
  })

  test('Should run the steps of a progress list across the page from tablet width, and stack them below it', () => {
    const stacked = css.match(/\n\.app-step-list\s*\{([^}]*)\}/)[1]

    expect(stacked).not.toMatch(/display:\s*grid/)
    expect(css).toMatch(
      /@media \(min-width: 40\.0625em\)\s*\{[^@]*?\.app-step-list\s*\{[^}]*display:\s*grid[^}]*grid-auto-flow:\s*column/
    )
  })

  test('Should draw the line between done steps in green', () => {
    expect(
      declarationsOf(css, '.app-step-list__item--done:not(:last-child)::before')
    ).toMatch(/background-color:\s*#008531/)
  })

  test('Should turn the chevron of a collapsible card as it opens and closes', () => {
    expect(
      declarationsOf(
        css,
        '.app-section-card__details:not([open]) .app-section-card__chevron'
      )
    ).toMatch(/rotate\(45deg\)/)
    expect(
      declarationsOf(
        css,
        '.app-environment-card__details:not([open]) .app-section-card__chevron'
      )
    ).toMatch(/rotate\(45deg\)/)
  })
})
