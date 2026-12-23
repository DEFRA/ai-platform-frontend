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
// 18 Dec 2026 (C1d, F7), kept on 21 Dec: where client secrets are not
// available, "Applications there use a passwordless credential." It is said by
// these two files, exactly `times` times in each, and the guard fails for a
// second use or for none; spec D22 says "connected application", so the design
// lead is asked to confirm the wording, and these two lines go when they do.
const DECIDED_WORDING = [
  {
    file: path.join('routes', 'environments', 'client-secret-add.js'),
    text: 'passwordless',
    times: 1
  },
  {
    file: path.join('routes', 'environments', 'client-secrets-view.js'),
    text: 'passwordless',
    times: 1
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

// How many times a script's text says a word, whatever its case.
function occurrencesIn (source, word) {
  const text = stringsIn(
    parse(source, { ecmaVersion: 'latest', sourceType: 'module' })
  )
    .filter(isVisibleText)
    .join('\n')
    .toLowerCase()

  return text.split(word.toLowerCase()).length - 1
}

// The words a script holds, less those an exemption allows: a word that is not
// team-facing, and a decided word only as many times as was decided.
function wordsLeft (source, exemptions) {
  return bannedWordsInScript(source).filter((word) => {
    const item = exemptions.find((candidate) => candidate.text === word)

    return (
      !item ||
      (item.times !== undefined && occurrencesIn(source, word) !== item.times)
    )
  })
}

function teamFacingWordsIn (file) {
  const relative = path.relative(TEMPLATES, file)
  const exemptions = [...NOT_TEAM_FACING, ...DECIDED_WORDING].filter(
    (item) => item.file === relative
  )

  return wordsLeft(readFileSync(file, 'utf8'), exemptions)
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

  test.each(DECIDED_WORDING.map((item) => [item.file, item]))(
    '%s says the decided word exactly as often as was decided',
    (_, item) => {
      const source = readFileSync(path.join(TEMPLATES, item.file), 'utf8')

      expect(occurrencesIn(source, item.text)).toBe(item.times)
    }
  )

  test('allows a decided word only as many times as was decided', () => {
    const exemptions = [{ text: 'passwordless', times: 1 }]
    const once = 'const a = "Applications use a passwordless credential."'
    const twice = `${once}\nconst b = "Passwordless sign in"`

    expect(wordsLeft(once, exemptions)).toEqual([])
    expect(wordsLeft(twice, exemptions)).toEqual([
      'passwordless',
      'passwordless'
    ])
    expect(wordsLeft(twice, [{ text: 'passwordless' }])).toEqual([])
  })
})
