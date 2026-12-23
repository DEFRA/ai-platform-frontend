import { load } from 'cheerio'

import { escapeHtml } from
  '../../../../../src/server/common/helpers/escape-html.js'

const PAYLOADS = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '"><svg onload=alert(1)>',
  '\' onmouseover=\'alert(1)',
  '</text><script>alert(1)</script>',
  '&lt;b&gt;'
]

describe('escaping HTML', () => {
  test.each([
    ['&', '&amp;'],
    ['<', '&lt;'],
    ['>', '&gt;'],
    ['"', '&quot;'],
    ['\'', '&#39;']
  ])('escapes %s', (character, entity) => {
    expect(escapeHtml(`a${character}b${character}`))
      .toBe(`a${entity}b${entity}`)
  })

  test('turns a value that is not a string into text', () => {
    expect(escapeHtml(12)).toBe('12')
  })

  test.each(PAYLOADS)('keeps %s as text in element content', (payload) => {
    const $ = load(`<p>${escapeHtml(payload)}</p>`)

    expect($('p').text()).toBe(payload)
    expect($('p').children()).toHaveLength(0)
  })

  test.each(PAYLOADS)(
    'keeps %s inside a quoted attribute, with either quote',
    (payload) => {
      const $ = load(
        `<p title="${escapeHtml(payload)}"></p>` +
        `<a title='${escapeHtml(payload)}'></a>`
      )

      for (const selector of ['p', 'a']) {
        expect($(selector).attr()).toEqual({ title: payload })
      }

      expect($('body').children()).toHaveLength(2)
    }
  )
})
