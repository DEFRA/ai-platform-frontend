import { compile, NodePackageImporter } from 'sass-embedded'

const STYLESHEETS = 'src/client/stylesheets'

function compileChrome () {
  return compile(`${STYLESHEETS}/partials/_chrome.scss`, {
    importers: [new NodePackageImporter()],
    loadPaths: [STYLESHEETS],
    quietDeps: true
  }).css
}

describe('Defra primary navigation', () => {
  test(
    'makes the mobile menu toggle white on the green bar when it is ' +
      'not focused',
    () => {
      const rule = compileChrome().match(
        new RegExp(
          /\.defra-primary-nav \.govuk-service-navigation__toggle/.source +
            /:not\(:focus\)\s*\{([^}]*)\}/.source
        )
      )

      expect(rule).not.toBeNull()
      expect(rule[1]).toMatch(/color:\s*#fff(fff)?\b/)
    },
    // Compiling the whole GOV.UK Frontend Sass is slow on a loaded machine.
    30000
  )
})
