import { parse } from 'acorn'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

// Words the portal no longer uses on a team's pages (spec 5 and 13). "federat"
// (federate, federated, federation) is "connected application" in words.
const BANNED_WORDS = [
  'Infradev',
  'passwordless',
  'federat',
  'Runs out',
  'Request access',
  'Switch team',
  'Personal access'
]

const TEMPLATES = path.resolve('src/server')
const ADMIN_TEMPLATES = path.join(TEMPLATES, 'routes', 'admin')

// Text a script builds that people never see: the registry name of an
// environment is shown only on the admin platform pages (`environmentName`
// is what a team sees), how this frontend signs in to Entra (a federated
// identity, not a team's application) and the names of what the session keeps.
const NOT_TEAM_FACING = [
  {
    file: path.join('common', 'helpers', 'oidc-client.js'),
    text: 'federat'
  },
  {
    file: path.join('common', 'helpers', 'session.js'),
    text: 'federat'
  },
  {
    file: path.join('common', 'helpers', 'environment-names.js'),
    text: 'Infradev'
  }
]

// The one team-facing place that says "passwordless", by the user's decision of
// 18 Dec 2026 (C1d, F7): where client secrets are not available, "Applications
// there use a passwordless credential." It is said by these two files and only
// once in each; spec D22 says "connected application", so the design lead is
// asked to confirm the wording, and these two lines go when they do.
const DECIDED_WORDING = [
  {
    file: path.join('routes', 'environments', 'client-secret-add.js'),
    text: 'passwordless'
  },
  {
    file: path.join('routes', 'environments', 'client-secrets-view.js'),
    text: 'passwordless'
  }
]

/**
 * The banned words a template's text holds, whatever their case. Nunjucks
 * comments are not text anyone sees, so they are dropped first, and so are the
 * values of data-testid hooks: they are not text either, and each is kept
 * where its element remains (spec 13), whatever it is called.
 * @param {string} source - A template.
 * @returns {string[]}
 */
function bannedWordsIn (source) {
  const text = source
    .replace(/\{#[\s\S]*?#\}/g, '')
    .replace(/data-testid="[^"]*"/g, '')
    .replace(/"data-testid":\s*"[^"]*"/g, '')

  return BANNED_WORDS.filter((word) =>
    text.toLowerCase().includes(word.toLowerCase())
  )
}

// Every string a script holds, and the pieces of its template literals: not
// comments, which the parser leaves out, and not identifiers.
function stringsIn (node, found = []) {
  if (node && typeof node === 'object') {
    if (node.type === 'Literal' && typeof node.value === 'string') {
      found.push(node.value)
    } else if (node.type === 'TemplateElement') {
      found.push(node.value.cooked)
    }

    for (const child of Object.values(node)) {
      stringsIn(child, found)
    }
  }

  return found
}

// A string a person can read has a space or a capital: a slug, a code or a key
// (`infradev`, `flood-risk-team`) has neither and is data, not text.
function isVisibleText (value) {
  return /\s|[A-Z]/.test(value)
}

/**
 * The banned words in the text a script builds, such as a view model's
 * sentences, whatever their case. A string that is a slug or a code is data
 * and is not read.
 * @param {string} source - A script (an ES module).
 * @returns {string[]}
 */
function bannedWordsInScript (source) {
  const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module' })

  return stringsIn(ast)
    .filter(isVisibleText)
    .flatMap((text) => bannedWordsIn(text))
}

function teamFacingTemplates () {
  return readdirSync(TEMPLATES, { recursive: true })
    .map((file) => path.join(TEMPLATES, file))
    .filter(
      (file) => file.endsWith('.njk') && !file.startsWith(ADMIN_TEMPLATES)
    )
}

function teamFacingScripts () {
  return readdirSync(TEMPLATES, { recursive: true })
    .map((file) => path.join(TEMPLATES, file))
    .filter(
      (file) => file.endsWith('.js') && !file.startsWith(ADMIN_TEMPLATES)
    )
}

// The words a script holds, less those that are not team-facing and the one
// sentence the user decided on.
function teamFacingWordsIn (file) {
  const relative = path.relative(TEMPLATES, file)
  const exempt = [...NOT_TEAM_FACING, ...DECIDED_WORDING].filter(
    (item) => item.file === relative
  )
  const source = readFileSync(file, 'utf8')

  return bannedWordsInScript(source).filter(
    (word) => !exempt.some((item) => item.text === word)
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

  test('ignores a word in a data-testid hook, not in text', () => {
    expect(
      bannedWordsIn('<div data-testid="federate-status">Hi</div>')
    ).toEqual([])
    expect(
      bannedWordsIn('{{ x({ attributes: { "data-testid": "federate-x" } }) }}')
    ).toEqual([])
    expect(
      bannedWordsIn('<div data-testid="status">Federate it</div>')
    ).toEqual(['federat'])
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

describe('the banned words guard for text a script builds', () => {
  test('finds a word in a string, a template and a nested value', () => {
    expect(
      bannedWordsInScript('const a = { text: "Your key runs out on" }')
    ).toEqual(['Runs out'])
    const dollar = '$'

    expect(
      bannedWordsInScript(
        `const a = [\`Your key ${dollar}{x} runs out on ${dollar}{y}\`]`
      )
    ).toEqual(['Runs out'])
    expect(
      bannedWordsInScript('const a = { b: [{ c: "Request access" }] }')
    ).toEqual(['Request access'])
  })

  test('finds the capitalised registry name, not a slug', () => {
    expect(bannedWordsInScript('const name = "Infradev"')).toEqual(['Infradev'])
    expect(bannedWordsInScript('const slug = "infradev"')).toEqual([])
  })

  test('ignores a word in a comment', () => {
    const source = '// a key runs out\n/* Request access */\nconst a = 1'

    expect(bannedWordsInScript(source)).toEqual([])
  })

  test('looks at team-facing scripts, and not at the admin pages', () => {
    const files = teamFacingScripts()
    const admin = `${path.sep}admin${path.sep}`

    expect(files.length).toBeGreaterThan(100)
    expect(files.some((file) => file.endsWith('home-view.js'))).toBe(true)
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

describe('the text team-facing scripts build', () => {
  const scripts = teamFacingScripts().map((file) => [
    path.relative(TEMPLATES, file),
    file
  ])

  test.each(scripts)('%s has no banned word', (_, file) => {
    expect(teamFacingWordsIn(file)).toEqual([])
  })
})
