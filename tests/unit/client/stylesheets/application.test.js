import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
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

const darkBoundary = new RegExp(
  /box-shadow:\s*0 0 0 4px var\(--govuk-focus-colour,\s*#ffdd00\),/.source +
    /\s*0 0 0 8px var\(--govuk-focus-text-colour,\s*#0b0c0c\)/.source,
  'i'
)

describe('Application stylesheet', () => {
  let css

  beforeAll(() => {
    css = compileApplication()
  }, 60000)

  test('sets a dated list out as rows with a rule, the date beside', () => {
    const item = declarationsOf(css, '.app-dated-list__item')
    const date = declarationsOf(css, '.app-dated-list__date')
    const context = declarationsOf(css, '.app-dated-list__context')

    expect(item).toMatch(/border-bottom:\s*1px solid/)
    expect(item).toMatch(/display:\s*grid/)
    expect(item).toMatch(/grid-template-columns:\s*8rem 1fr/)
    expect(date).toMatch(/font-weight:\s*700/)
    expect(context).toMatch(/color:\s*var\(--govuk-secondary-text-colour/)
    expect(declarationsOf(css, '.app-dated-list__body:first-child')).toMatch(
      /grid-column:\s*1\s*\/\s*-1/
    )
  })

  test('lines a summary list up with the tables of rows above it', () => {
    const key = declarationsOf(
      css,
      '.app-summary-list--aligned .govuk-summary-list__key'
    )

    // 30% of the width, padding included, as the first column of a table of
    // rows is, so the second columns of every section start in one place.
    expect(key).toMatch(/box-sizing:\s*border-box/)
  })

  test('keeps the actions of a table of rows at its right edge', () => {
    const actions = declarationsOf(
      css,
      '.app-table--rows .govuk-table__cell:last-child'
    )
    const tag = declarationsOf(css, '.app-table--rows .govuk-tag')

    // The actions take only the room they need, so an empty middle cell
    // (a client secret with no expiry) cannot push them away from the edge.
    expect(actions).toMatch(/width:\s*1%/)
    expect(actions).toMatch(/white-space:\s*nowrap/)
    expect(actions).toMatch(/padding-right:\s*2px/)
    // A status tag stays on one line, however narrow its column is.
    expect(tag).toMatch(/white-space:\s*nowrap/)
    // The links of a row stay in one line.
    const group = declarationsOf(css, '.app-table--rows .app-button-group')

    expect(group).toMatch(/flex-wrap:\s*nowrap/)
  })

  test('gives secondary text the GOV.UK secondary colour and 1rem', () => {
    const rule = declarationsOf(css, '.app-secondary-text')

    expect(rule).toMatch(
      /color:\s*var\(--govuk-secondary-text-colour,\s*#484949\)/
    )
    expect(rule).toMatch(/font-size:\s*1rem/)
  })

  test(
    'keeps the Copy buttons in the link colour, whatever the column ' +
      'around them',
    () => {
      const rule = declarationsOf(css, '.app-copy-value__button')

      expect(rule).toMatch(/color:\s*var\(--govuk-link-colour/)
      expect(rule).toMatch(/margin-left:\s*auto/)
    }
  )

  test(
    'limits the height of a scroll region of a card to about 20rem, ' +
      'scrolling vertically only',
    () => {
      const rule = declarationsOf(css, '.app-section-card__scroll')

      expect(rule).toMatch(/max-height:\s*20rem/)
      expect(rule).toMatch(/overflow-y:\s*auto/)
      expect(rule).toMatch(/overflow-x:\s*hidden/)
    }
  )

  test(
    'gives the scroll region of a card and an environment card’s ' +
      'summary a dark boundary beside the yellow focus, so it is visible ' +
      'on white (WCAG 1.4.11)',
    () => {
      for (const selector of [
        '.app-section-card__scroll:focus',
        '.app-environment-card__summary:focus-visible'
      ]) {
        const focus = declarationsOf(css, selector)

        expect(focus).toMatch(/outline:\s*3px solid transparent/)
        expect(focus).toMatch(darkBoundary)
      }
    }
  )

  test(
    'gives a scrolling table a focus indicator with a dark boundary ' +
      'beside the yellow, as GOV.UK focus does, so it is visible on ' +
      'white (WCAG 1.4.11)',
    () => {
      const focus = declarationsOf(css, '.app-table-scroll:focus')

      expect(focus).toMatch(/outline:\s*3px solid transparent/)
      expect(focus).toMatch(darkBoundary)
    }
  )

  test(
    'lets an environment card’s rows use its whole width instead of ' +
      'GOV.UK’s 30, 50 and 20 percent columns',
    () => {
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
        '.app-environment-card__content ' +
          '.govuk-summary-list__key,\n.app-environment-card__content ' +
          '.govuk-summary-list__value'
      )

      expect(cells).toMatch(/display:\s*block/)
      expect(cells).toMatch(/width:\s*100%/)
    }
  )

  test(
    'keeps the Available and Not available yet labels at 16px on one ' +
      'line, in a grey band under the title',
    () => {
      const tag = declarationsOf(
        css,
        '.app-environment-card__status .govuk-tag'
      )
      const band = declarationsOf(css, '.app-environment-card__status')

      expect(tag).toMatch(/font-size:\s*1rem/)
      expect(tag).toMatch(/white-space:\s*nowrap/)
      expect(band).toMatch(/background-color/)
    }
  )

  test(
    'puts the display name on its own smaller line under the ' +
      'environment name',
    () => {
      const subtitle = declarationsOf(css, '.app-environment-card__subtitle')

      expect(subtitle).toMatch(/display:\s*block/)
      expect(subtitle).toMatch(/font-size:\s*1rem/)
    }
  )

  test(
    'stacks the steps of a progress list, a line joining the circles ' +
      'down the page, at every width',
    () => {
      const list = declarationsOf(css, '.app-step-list')
      const item = declarationsOf(css, '.app-step-list__item')
      const line = declarationsOf(
        css,
        '.app-step-list__item:not(:last-child)::before'
      )

      expect(list).not.toMatch(/display:\s*grid|grid-auto-flow/)
      expect(item).not.toMatch(/display:\s*grid/)
      expect(line).toMatch(/top:\s*28px/)
      expect(line).toMatch(/width:\s*2px/)
      expect(css).not.toMatch(/\.app-step-list[^{]*\{[^}]*grid-auto-flow/)
    }
  )

  test('lets the spinner of the current step stand still when asked', () => {
    const reduced = new RegExp(
      /@media \(prefers-reduced-motion:\s*reduce\)\s*\{\s*/.source +
        /\.app-step-list__item--current \.app-step-list__marker\s*\{/.source +
        /[^}]*animation:\s*none/.source
    )

    expect(css).toMatch(reduced)
  })

  test('draws the line between done steps in green', () => {
    expect(
      declarationsOf(css, '.app-step-list__item--done:not(:last-child)::before')
    ).toMatch(/background-color:\s*#008531/)
  })

  describe('layout and chrome', () => {
    test('makes the page 1,280px wide, header included', () => {
      expect(declarationsOf(css, '.govuk-width-container')).toMatch(
        /max-width:\s*1280px/
      )
      expect(declarationsOf(css, '.defra-header__inner')).toMatch(
        /max-width:\s*1280px/
      )
      expect(css).not.toMatch(/max-width:\s*(1024|1054)px/)
    })

    test('centres the service name in the header from tablet width', () => {
      const tablet = /@media \(min-width: 40\.0625em\)\s*\{/.source

      expect(
        css.match(
          new RegExp(
            tablet + /[^@]*?\.defra-header__inner\s*\{([^}]*)\}/.source
          )
        )[1]
      ).toMatch(/grid-template-columns:\s*1fr auto 1fr/)
      expect(
        css.match(
          new RegExp(tablet + /\s*\.defra-header__svc[^{]*\{([^}]*)\}/.source)
        )[1]
      ).toMatch(/grid-column:\s*2/)
    })

    test('keeps the footer at the bottom of the window on a short page', () => {
      const body = declarationsOf(css, '.app-body')

      expect(body).toMatch(/display:\s*flex/)
      expect(body).toMatch(/flex-direction:\s*column/)
      expect(body).toMatch(/min-height:\s*100vh/)
      expect(declarationsOf(css, '.app-main-container')).toMatch(
        /flex:\s*1 0 auto/
      )
    })

    test('does not override the govuk-template__body class for it', () => {
      expect(declarationsOf(css, '.govuk-template__body')).not.toMatch(
        /display:\s*flex|min-height/
      )
    })

    test('lets a footer link break, so the mailbox fits at 320px', () => {
      const link = declarationsOf(
        css,
        '.defra-footer__link,\n.defra-footer__link:link,\n' +
          '.defra-footer__link:visited'
      )

      expect(link).toMatch(/overflow-wrap:\s*anywhere/)
    })

    test('starts buttons and actions at the left, never the right', () => {
      for (const selector of [
        '.app-section-card__actions',
        '.app-summary-list__actions--inline .app-button-group',
        '.app-credentials-table .app-button-group',
        '.app-actions--end'
      ]) {
        expect(declarationsOf(css, selector)).not.toMatch(
          /justify-content:\s*flex-end/
        )
      }

      expect(css).not.toMatch(/justify-content:\s*flex-end/)
    })

    test('has no colon after a filter label', () => {
      expect(css).not.toMatch(/content:\s*":"/)
      expect(css).not.toMatch(/content:\s*':'/)
    })

    test('has no right padding on the last cell of the keys table', () => {
      const rule = declarationsOf(
        css,
        '.app-credentials-table .govuk-table__cell:last-child'
      )

      expect(rule).toMatch(/padding-right:\s*0/)
    })

    test('sets the support box on Help apart with a bar on its left', () => {
      const rule = declarationsOf(css, '.app-support-box')

      expect(rule).toMatch(/border-left:\s*5px solid/)
      expect(rule).toMatch(/padding-left:/)
    })

    test('lets the mailbox on Help break, so it fits at 320px', () => {
      expect(declarationsOf(css, '.app-support-box')).toMatch(
        /overflow-wrap:\s*anywhere/
      )
    })

    test(
      'keeps the key column of a summary list at 30%, except inside an ' +
        'environment card, which is on its way out',
      () => {
        const keyRules = [
          ...css.matchAll(
            /(?:^|\n)([^{}\n@]*summary-list__key[^{}]*)\{([^}]*)\}/g
          )
        ].filter(([, selector]) => !selector.includes('app-environment-card'))

        for (const [, , body] of keyRules) {
          const width = body.match(/(?:^|[\s;])width:\s*([^;\s]+)/)

          if (width) {
            expect(width[1]).toBe('30%')
          }
        }
      }
    )

    test('draws the confirmation panel in blue, #1D70B8', () => {
      expect(declarationsOf(css, '.app-panel--blue')).toMatch(
        /background:\s*#1d70b8/i
      )
    })

    test('does not override a govuk-* class directly for the panel', () => {
      expect(declarationsOf(css, '.govuk-panel--confirmation')).not.toMatch(
        /#1d70b8/i
      )
    })

    test('fills the team bar in light grey with a 1px rule under it', () => {
      const bar = declarationsOf(css, '.app-team-bar')

      expect(bar).toMatch(/background-color:\s*#f3f3f3/i)
      expect(bar).toMatch(/border-bottom:\s*1px solid/)
    })
  })

  describe('copy buttons, which show only when script runs', () => {
    // `.govuk-button` sets `display`, which beats the browser's rule for
    // `hidden`; an app class must put it back, or the button shows with no
    // script and does nothing.
    const hiddenRules = {
      '.app-show-secret__copy[hidden]': 'the secret\'s Copy secret button'
    }

    test.each(Object.entries(hiddenRules))(
      'hides %s (%s) while it is hidden',
      (selector) => {
        expect(declarationsOf(css, selector)).toMatch(/display:\s*none/)
      }
    )

    test('hides each hidden govuk-button of a template by an app class', () => {
      const templates = readdirSync('src/server', {
        recursive: true,
        withFileTypes: true
      })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.njk'))
        .map((entry) => join(entry.parentPath, entry.name))
      // A button a template writes out, and one it makes with the govukButton
      // macro (its `classes` are the macro's, and `"hidden"` one of its
      // attributes).
      const buttons = templates.flatMap((file) => {
        const source = readFileSync(file, 'utf8')
        const written = [...source.matchAll(/<button\b[^>]*>/g)]
          .map(([tag]) => tag)
          .filter((tag) => /\sgovuk-button|"govuk-button/.test(tag))
          .filter((tag) => /\shidden[\s>]/.test(tag))
          .map((tag) => ({ tag, classes: tag.match(/class="([^"]*)"/)[1] }))
        const made = [...source.matchAll(/govukButton\(\{[\s\S]*?\n\s*\}\)/g)]
          .map(([call]) => call)
          .filter((call) => /"hidden":/.test(call))
          .map((call) => ({
            tag: call,
            classes: call.match(/classes:\s*"([^"]*)"/)[1]
          }))

        return [...written, ...made]
      })

      expect(buttons.length).toBeGreaterThan(0)

      for (const { tag, classes } of buttons) {
        const appClass = classes
          .split(/\s+/)
          .find((name) => name.startsWith('app-'))

        expect(appClass, tag).toBeDefined()
        expect(
          declarationsOf(css, `.${appClass}[hidden]`),
          `.${appClass}[hidden] for ${tag}`
        ).toMatch(/display:\s*none/)
      }
    })
  })

  test('turns the chevron of a collapsible card as it opens and closes', () => {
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
