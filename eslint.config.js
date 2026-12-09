import stylistic from '@stylistic/eslint-plugin'
import importX from 'eslint-plugin-import-x'
import neostandard from 'neostandard'

const ignores = [...neostandard.resolveIgnoresFromGitignore(), '.public/**']

export default [
  ...neostandard({
    env: ['node', 'vitest'],
    ignores,
    noJsx: true
  }),
  {
    ignores,
    plugins: { 'import-x': importX, '@stylistic': stylistic },
    rules: {
      // External libraries first, then internal modules, each alphabetical
      'import-x/order': [
        'error',
        {
          groups: [
            ['builtin', 'external'],
            ['internal', 'parent', 'sibling', 'index']
          ],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true }
        }
      ],
      // Lines stay within 80 characters (AICE style guide); URLs are exempt
      '@stylistic/max-len': [
        'error',
        { code: 80, tabWidth: 2, ignoreUrls: true }
      ]
    }
  }
]
