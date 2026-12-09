import {
  checkContext,
  currentSettings,
  environmentOf,
  reasonKind,
  reasonNeeded,
  reasonRequiredText,
  selectContext,
  settingsNotFoundText
} from '../../../../../src/server/routes/admin/platform-deploy-view.js'
import {
  CURRENT_SETTINGS,
  EARLIER_SETTINGS,
  NEWER_SETTINGS,
  OLDEST_SETTINGS,
  platformRelease,
  platformSettings,
  qaSettingsRead,
  releasesRead,
  settingsReleaseSha,
  settingsRead
} from '../../../../fixtures/platform-helpers.js'

const env = environmentOf('infradev')

function checkFor ({
  release = 'v0.14.0',
  settings = CURRENT_SETTINGS,
  releases = releasesRead(),
  list = settingsRead()
} = {}) {
  return checkContext({
    env,
    releases,
    settings: list,
    entry: releases.releases.find(({ tag }) => tag === release),
    settingsEntry: list.settings.find(({ tag }) => tag === settings),
    key: 'key-1'
  })
}

describe('the platform deploy view', () => {
  describe('the digest of what the check page showed (R1-3)', () => {
    const shown = (options) => checkFor(options).shown

    test('is the same for the same release and settings', () => {
      expect(shown()).toBe(shown())
    })

    test('changes with the release it replaces', () => {
      const moved = releasesRead({
        pinned: { release: 'v0.14.5', schemaVersion: 2 },
        releases: [
          platformRelease('v0.15.0'),
          platformRelease('v0.14.5', { current: true }),
          platformRelease('v0.14.0', { order: 'rollback' })
        ]
      })

      expect(shown({ release: 'v0.15.0', releases: moved })).not.toBe(
        shown({ release: 'v0.15.0' })
      )
    })

    test('changes with the settings chosen', () => {
      expect(shown({ settings: NEWER_SETTINGS })).not.toBe(
        shown({ settings: EARLIER_SETTINGS })
      )
    })

    test(
      'changes with the settings the pin names, though the choice is ' +
        'the same',
      () => {
        const merged = settingsRead({
          pinned: {
            settings: EARLIER_SETTINGS,
            settingsSha: settingsReleaseSha(EARLIER_SETTINGS)
          },
          settings: [
            platformSettings(NEWER_SETTINGS),
            platformSettings(CURRENT_SETTINGS),
            platformSettings(EARLIER_SETTINGS, { current: true })
          ]
        })

        expect(shown({ settings: NEWER_SETTINGS, list: merged })).not.toBe(
          shown({ settings: NEWER_SETTINGS })
        )
      }
    )

    test(
      'changes with the words saying whether the settings apply or ' +
        'undo changes, though the choice does not',
      () => {
        // The same release chosen over two pins: v0.4.0 is newer than v0.3.0
        // and earlier than v0.5.0.
        const pinnedAt = (tag) =>
          settingsRead({
            pinned: { settings: tag, settingsSha: settingsReleaseSha(tag) },
            settings: [
              platformSettings(NEWER_SETTINGS),
              platformSettings(tag, { current: true })
            ]
          })

        expect(
          shown({ settings: NEWER_SETTINGS, list: pinnedAt(CURRENT_SETTINGS) })
        ).not.toBe(
          shown({ settings: NEWER_SETTINGS, list: pinnedAt('v0.5.0') })
        )
      }
    )

    test(
      'does not change with the place of the settings in the list: ' +
        'newer or earlier is by version',
      () => {
        const [newer, current] = [
          platformSettings(NEWER_SETTINGS),
          platformSettings(CURRENT_SETTINGS, { current: true })
        ]

        expect(
          shown({
            settings: NEWER_SETTINGS,
            list: settingsRead({ settings: [newer, current] })
          })
        ).toBe(
          shown({
            settings: NEWER_SETTINGS,
            list: settingsRead({ settings: [current, newer] })
          })
        )
      }
    )

    test('changes with a warning and with the reason asked for', () => {
      const rollback = releasesRead()
      const outOfOrder = releasesRead({
        releases: [
          platformRelease('v0.14.0', { current: true }),
          platformRelease('v0.13.2', { order: 'out-of-order' })
        ]
      })

      expect(shown({ release: 'v0.13.2', releases: rollback })).not.toBe(
        shown({ release: 'v0.13.2', releases: outOfOrder })
      )
    })
  })

  describe('the words of the check page', () => {
    test(
      'give no direction, and no link, for settings that are not ' + 'changing',
      () => {
        const page = checkFor({ release: 'v0.15.0' })

        expect(page.settingsChange).toBeNull()
        expect(page.settingsValue).toBe('v0.3.0 (current), not changing')
      }
    )

    test('say a change replaces the pin’s settings, naming the tags', () => {
      expect(checkFor({ settings: NEWER_SETTINGS }).settingsValue).toBe(
        'v0.4.0, replacing v0.3.0 (current)'
      )
    })

    test(
      'say newer or earlier by version against the pin’s settings, ' +
        'though the list is not in version order',
      () => {
        const scrambled = settingsRead({
          settings: [
            platformSettings(EARLIER_SETTINGS, { order: 'rollback' }),
            platformSettings(CURRENT_SETTINGS, { current: true }),
            platformSettings(NEWER_SETTINGS)
          ]
        })

        expect(
          checkFor({ settings: NEWER_SETTINGS, list: scrambled }).settingsChange
            .text
        ).toBe(
          'v0.4.0 is newer than v0.3.0, Infradev’s current settings, ' +
            'so deploying it applies the changes between them.'
        )
        expect(
          checkFor({ settings: EARLIER_SETTINGS, list: scrambled })
            .settingsChange.text
        ).toBe(
          'v0.1.0 is earlier than v0.3.0, Infradev’s current settings, ' +
            'so deploying it undoes the changes between them.'
        )
      }
    )

    test(
      'say newer for v0.10.0 over v0.9.0, ' + 'where text order says earlier',
      () => {
        const list = settingsRead({
          pinned: {
            settings: 'v0.9.0',
            settingsSha: settingsReleaseSha('v0.9.0')
          },
          settings: [
            platformSettings('v0.10.0'),
            platformSettings('v0.9.0', { current: true })
          ]
        })

        expect(
          checkFor({ settings: 'v0.10.0', list }).settingsChange.text
        ).toMatch(/^v0\.10\.0 is newer than v0\.9\.0,/)
      }
    )

    test(
      'give the direction from the tags when the pin’s settings are ' +
        'not in the list',
      () => {
        const page = checkFor({
          settings: NEWER_SETTINGS,
          list: settingsRead({ settings: [platformSettings(NEWER_SETTINGS)] })
        })

        expect(page.settingsChange.text).toMatch(
          /^v0\.4\.0 is newer than v0\.3\.0/
        )
      }
    )

    test('give no direction when the pin names no settings', () => {
      const page = checkFor({
        settings: NEWER_SETTINGS,
        list: settingsRead({
          pinned: { settings: null, settingsSha: null },
          settings: [platformSettings(NEWER_SETTINGS)]
        })
      })

      expect(page.settingsChange).toBeNull()
      expect(page.settingsValue).toBe('v0.4.0')
    })

    test(
      'compare from the earlier tag to ' + 'the later, whichever is chosen',
      () => {
        const newer = checkFor({ settings: NEWER_SETTINGS }).settingsChange
        const earlier = checkFor({ settings: EARLIER_SETTINGS }).settingsChange

        expect(newer.compareUrl).toBe(
          'https://github.com/DEFRA/ai-platform-environments/compare/v0.3.0...v0.4.0'
        )
        expect(earlier.compareUrl).toBe(
          'https://github.com/DEFRA/ai-platform-environments/compare/v0.1.0...v0.3.0'
        )
        expect(newer.compareText).toBe('between v0.3.0 and v0.4.0')
      }
    )
  })

  describe('whether a reason is needed', () => {
    const releases = releasesRead()

    test(
      'is false for a release that is ' + 'not changing, whatever its order',
      () => {
        expect(
          reasonNeeded({ tag: 'v0.14.0', order: 'out-of-order' }, releases)
        ).toBe(false)
      }
    )

    test(
      'is true for a rollback or an out of order release that is ' + 'changing',
      () => {
        expect(
          reasonNeeded({ tag: 'v0.13.2', order: 'rollback' }, releases)
        ).toBe(true)
        expect(
          reasonNeeded({ tag: 'v0.15.0', order: 'out-of-order' }, releases)
        ).toBe(true)
      }
    )

    test('is false for a release in order', () => {
      expect(
        reasonNeeded({ tag: 'v0.15.0', order: 'in-order' }, releases)
      ).toBe(false)
    })

    test(
      'is true for settings earlier than the pin’s, even when the ' +
        'release is not changing or is in order',
      () => {
        const earlier = { order: 'rollback' }

        expect(
          reasonNeeded({ tag: 'v0.14.0', order: 'in-order' }, releases, earlier)
        ).toBe(true)
        expect(
          reasonNeeded({ tag: 'v0.15.0', order: 'in-order' }, releases, earlier)
        ).toBe(true)
      }
    )

    test(
      'is false for settings that are ' + 'newer or the pin’s own, in order',
      () => {
        expect(
          reasonNeeded({ tag: 'v0.14.0', order: 'in-order' }, releases, {
            order: 'in-order'
          })
        ).toBe(false)
      }
    )
  })

  describe('the kind of reason asked for', () => {
    const releases = releasesRead()
    const earlier = { order: 'rollback' }

    test.each([
      [
        'a release rollback wins over earlier settings',
        'v0.13.2',
        'rollback',
        earlier,
        'rollback'
      ],
      [
        'earlier settings win over an out of order release',
        'v0.15.0',
        'out-of-order',
        earlier,
        'settings-rollback'
      ],
      [
        'earlier settings alone',
        'v0.14.0',
        'in-order',
        earlier,
        'settings-rollback'
      ],
      [
        'an out of order release alone',
        'v0.15.0',
        'out-of-order',
        { order: 'in-order' },
        'out-of-order'
      ],
      ['nothing to ask', 'v0.15.0', 'in-order', { order: 'in-order' }, null]
    ])('%s', (_name, tag, order, settingsEntry, expected) => {
      expect(reasonKind({ tag, order }, releases, settingsEntry)).toBe(expected)
    })
  })

  describe('the text saying a reason is required', () => {
    const releases = releasesRead()

    test.each([
      [
        'v0.13.2',
        'rollback',
        undefined,
        'Enter why you are rolling Infradev back'
      ],
      [
        'v0.14.0',
        'in-order',
        { order: 'rollback' },
        'Enter why you are rolling Infradev’s settings back'
      ]
    ])('for %s says %s', (tag, order, settingsEntry, expected) => {
      expect(
        reasonRequiredText(env, { tag, order }, releases, settingsEntry)
      ).toBe(expected)
    })
  })

  describe('the settings marked current', () => {
    test('is the one the list marks current, else the pin’s, else none', () => {
      expect(currentSettings(settingsRead())).toBe(CURRENT_SETTINGS)
      expect(
        currentSettings(
          settingsRead({ settings: [platformSettings(NEWER_SETTINGS)] })
        )
      ).toBe(CURRENT_SETTINGS)
      expect(
        currentSettings(
          settingsRead({
            pinned: { settings: null, settingsSha: null },
            settings: []
          })
        )
      ).toBeNull()
      expect(currentSettings({ settings: [] })).toBeNull()
    })
  })

  test('names settings the backend does not find by their tag', () => {
    expect(settingsNotFoundText(NEWER_SETTINGS)).toBe(
      'v0.4.0 is not a published settings release. Choose settings ' +
        'from the list'
    )
  })

  describe('the settings select', () => {
    const options = (settings, selected) =>
      selectContext({ env, releases: releasesRead(), settings, selected })
        .settingsItems

    test(
      'lists settings as releases, "{tag}, released {date}", the pin’s ' +
        'marked current and chosen',
      () => {
        expect(options(settingsRead())).toEqual([
          {
            value: 'v0.4.0',
            text: 'v0.4.0, released 2 December 2026',
            selected: false
          },
          {
            value: 'v0.3.0',
            text: 'v0.3.0, released 26 November 2026 (current)',
            selected: true
          },
          {
            value: 'v0.2.0',
            text: 'v0.2.0, released 24 November 2026',
            selected: false
          },
          {
            value: 'v0.1.0',
            text: 'v0.1.0, released 20 November 2026',
            selected: false
          }
        ])
      }
    )

    test(
      'leaves out "released {date}" when the backend gives no date (a ' +
        'pinned or running release no longer published), and never shows ' +
        '1 January 1970 (BR3-F2-1)',
      () => {
        const items = options(
          settingsRead({
            settings: [
              platformSettings(NEWER_SETTINGS),
              platformSettings(CURRENT_SETTINGS, {
                current: true,
                publishedAt: null
              }),
              platformSettings(OLDEST_SETTINGS, { publishedAt: null }),
              platformSettings(EARLIER_SETTINGS, { publishedAt: undefined })
            ]
          })
        )

        expect(items.map(({ text }) => text)).toEqual([
          'v0.4.0, released 2 December 2026',
          'v0.3.0 (current)',
          'v0.2.0',
          'v0.1.0'
        ])
        expect(JSON.stringify(items)).not.toMatch(/1970|Invalid/)
      }
    )

    test(
      'lists settings by version, newest first, whatever order the ' +
        'backend gave',
      () => {
        const scrambled = settingsRead({
          settings: [
            platformSettings(EARLIER_SETTINGS),
            platformSettings(NEWER_SETTINGS),
            platformSettings(CURRENT_SETTINGS, { current: true })
          ]
        })

        expect(options(scrambled).map(({ value }) => value)).toEqual([
          'v0.4.0',
          'v0.3.0',
          'v0.1.0'
        ])
      }
    )

    test('starts on the settings chosen when there is a choice', () => {
      expect(
        options(settingsRead(), { settings: NEWER_SETTINGS })
          .filter(({ selected }) => selected)
          .map(({ value }) => value)
      ).toEqual(['v0.4.0'])
    })

    test('starts on "Choose settings" when the pin names none', () => {
      const items = options(qaSettingsRead())

      expect(items[0]).toEqual({
        value: '',
        text: 'Choose settings',
        selected: true
      })
      expect(items.slice(1).map(({ text }) => text)).toEqual([
        'v0.4.0, released 2 December 2026',
        'v0.3.0, released 26 November 2026'
      ])
    })

    test(
      'says what the settings are: releases of the environment’s ' +
        'settings in ai-platform-environments',
      () => {
        expect(
          selectContext({
            env,
            releases: releasesRead(),
            settings: settingsRead()
          }).settingsHint
        ).toBe(
          'Releases of Infradev’s settings in ' +
            'ai-platform-environments, newest first, 6 at a time.'
        )
      }
    )

    test(
      'names the settings the environment runs by their tag in the ' +
        'introduction',
      () => {
        expect(
          selectContext({
            env,
            releases: releasesRead(),
            settings: settingsRead()
          }).intro
        ).toBe(
          'Infradev runs v0.14.0 with settings v0.3.0. Choose a ' +
            'release, settings or both.'
        )
      }
    )

    test(
      'leaves out Show more settings at the most the backend lists, ' +
        'and when there are no more',
      () => {
        const releases = releasesRead()

        expect(
          selectContext({
            env,
            releases,
            settings: settingsRead({ hasMore: true }),
            limits: { settings: 600 }
          }).showMoreSettings
        ).toBe(false)
        expect(
          selectContext({
            env,
            releases,
            settings: settingsRead({ hasMore: false })
          }).showMoreSettings
        ).toBe(false)
      }
    )

    test(
      'names each problem, release first, and marks the page as an ' + 'error',
      () => {
        const context = selectContext({
          env,
          releases: releasesRead(),
          settings: settingsRead(),
          problems: { release: 'No release', settings: 'No settings' }
        })

        expect(context.errorSummary).toEqual([
          { text: 'No release', href: '#release' },
          { text: 'No settings', href: '#settings' }
        ])
        expect(context.pageTitle).toBe('Error: Deploy to Infradev - Admin')
      }
    )
  })
})
