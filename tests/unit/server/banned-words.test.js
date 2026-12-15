import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

// Words the portal no longer uses on a team's pages (spec 5 and 13). "federat"
// joins this list when the federate journey is rebuilt (work package 7).
const BANNED_WORDS = [
  'Infradev',
  'passwordless',
  'Runs out',
  'Request access',
  'Switch team'
]

const TEMPLATES = path.resolve('src/server')
const ADMIN_TEMPLATES = path.join(TEMPLATES, 'routes', 'admin')

/**
 * The banned words a template's text holds, whatever their case. Nunjucks
 * comments are not text anyone sees, so they are dropped first.
 * @param {string} source - A template.
 * @returns {string[]}
 */
function bannedWordsIn (source) {
  const text = source.replace(/\{#[\s\S]*?#\}/g, '')

  return BANNED_WORDS.filter((word) =>
    text.toLowerCase().includes(word.toLowerCase())
  )
}

function teamFacingTemplates () {
  return readdirSync(TEMPLATES, { recursive: true })
    .map((file) => path.join(TEMPLATES, file))
    .filter(
      (file) => file.endsWith('.njk') && !file.startsWith(ADMIN_TEMPLATES)
    )
}

describe('the banned words guard', () => {
  test.each(BANNED_WORDS)('finds "%s" in a template, in any case', (word) => {
    expect(bannedWordsIn(`<p>Some ${word.toUpperCase()} here</p>`)).toEqual([
      word
    ])
    expect(bannedWordsIn(`{{ govukButton({ text: "${word}" }) }}`)).toEqual([
      word
    ])
  })

  test('ignores a word in a Nunjucks comment', () => {
    const source = '{# Infradev is the registry name #}<p>Hi</p>'

    expect(bannedWordsIn(source)).toEqual([])
  })

  test('finds nothing in plain text', () => {
    expect(bannedWordsIn('<p>Development, in the team’s page</p>')).toEqual([])
  })

  test('looks at team-facing templates, and not at the admin pages', () => {
    const files = teamFacingTemplates()
    const admin = `${path.sep}admin${path.sep}`

    expect(files.length).toBeGreaterThan(40)
    expect(files.some((file) => file.endsWith('page.njk'))).toBe(true)
    expect(files.some((file) => file.includes(admin))).toBe(false)
  })
})

describe('the text of team-facing templates', () => {
  const templates = teamFacingTemplates().map((file) => [
    path.relative(TEMPLATES, file),
    file
  ])

  test.each(templates)(
    '%s has no banned word',
    (_, file) => {
      expect(bannedWordsIn(readFileSync(file, 'utf8'))).toEqual([])
    }
  )
})
