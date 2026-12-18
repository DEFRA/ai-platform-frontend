import { renderComponent } from '../../../../../fixtures/component-helpers.js'

describe('Code examples component', () => {
  let $codeExamples

  beforeEach(() => {
    $codeExamples = renderComponent('code-examples', {
      endpoint: 'https://mock-gateway.ai-platform.defra.gov.uk/openai/gpt-4o',
      secretPlaceholder: '<YOUR_SUBSCRIPTION_KEY>'
    })
  })

  test('renders the code examples container', () => {
    expect($codeExamples('[data-testid="code-examples"]')).toHaveLength(1)
  })

  test('lets a keyboard reach each code block, which can scroll', () => {
    const $blocks = $codeExamples('pre.app-code-examples__pre')

    expect($blocks).toHaveLength(3)
    $blocks.each((_, block) => {
      expect($codeExamples(block).attr('tabindex')).toBe('0')
    })
  })

  test(
    'includes a curl example with the ' + 'endpoint and a placeholder key',
    () => {
      const text = $codeExamples('[data-testid="code-examples-curl"]').text()

      expect(text).toEqual(
        expect.stringContaining(
          'https://mock-gateway.ai-platform.defra.gov.uk/openai/gpt-4o'
        )
      )
      expect(text).toEqual(expect.stringContaining('<YOUR_SUBSCRIPTION_KEY>'))
    }
  )

  test('includes Python and JavaScript examples', () => {
    expect($codeExamples('[data-testid="code-examples-python"]')).toHaveLength(
      1
    )
    expect(
      $codeExamples('[data-testid="code-examples-javascript"]')
    ).toHaveLength(1)
  })

  test(
    'has a "Copy code" button in each tab, hidden until scripts reveal ' +
      'it, aimed at that tab’s code',
    () => {
      const $buttons = $codeExamples('[data-testid="copy-code-button"]')

      expect($buttons).toHaveLength(3)
      $buttons.each((_, button) => {
        const $button = $codeExamples(button)
        const target = $button.attr('data-copy-target')

        expect($button.attr('hidden')).toBeDefined()
        expect($button.text().trim()).toBe('Copy code')
        expect($codeExamples(`pre#${target}`)).toHaveLength(1)
      })
    }
  )

  test('escapes untrusted values rather than injecting raw HTML', () => {
    const $escaped = renderComponent('code-examples', {
      endpoint: '<script>alert(1)</script>',
      secretPlaceholder: 'key'
    })

    expect($escaped('script')).toHaveLength(0)
    expect($escaped('[data-testid="code-examples-curl"]').text()).toEqual(
      expect.stringContaining('<script>alert(1)</script>')
    )
  })

  test(
    'uses a custom request body when given one (e.g. the responses ' +
      'apiProfile)',
    () => {
      const $custom = renderComponent('code-examples', {
        endpoint:
          'https://deploytestdefra.azure-api.net/research/openai/responses',
        secretPlaceholder: '<YOUR_SUBSCRIPTION_KEY>',
        requestBody: { model: 'gpt-5-mini', input: 'Hello' }
      })

      const text = $custom('[data-testid="code-examples-curl"]').text()
      expect(text).toEqual(expect.stringContaining('"model":"gpt-5-mini"'))
      expect(text).not.toEqual(expect.stringContaining('"messages"'))
    }
  )
})
