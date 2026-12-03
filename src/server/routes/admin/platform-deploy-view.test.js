import {
  CURRENT_SETTINGS,
  EARLIER_SETTINGS,
  NEWER_SETTINGS,
  platformRelease,
  platformSettings,
  releasesRead,
  settingsRead
} from '#/test-helpers/platform-helpers.js'
import {
  checkContext,
  currentSettings,
  environmentOf,
  reasonNeeded,
  selectContext,
  settingsNotOnMainText
} from './platform-deploy-view.js'

const env = environmentOf('infradev')

function checkFor({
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
    settingsEntry: list.settings.find(({ sha }) => sha === settings),
    key: 'key-1'
  })
}

describe('#platform deploy view', () => {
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

    test('changes with the settings the pin names, though the choice is the same', () => {
      const merged = settingsRead({
        pinned: { settings: EARLIER_SETTINGS },
        settings: [
          platformSettings(NEWER_SETTINGS),
          platformSettings(CURRENT_SETTINGS),
          platformSettings(EARLIER_SETTINGS, { current: true })
        ]
      })

      expect(shown({ settings: NEWER_SETTINGS, list: merged })).not.toBe(
        shown({ settings: NEWER_SETTINGS })
      )
    })

    test('changes with the words saying whether the settings apply or undo changes, though the settings do not', () => {
      // Same two commits chosen and current, listed the other way round.
      const [newer, current] = [
        platformSettings(NEWER_SETTINGS),
        platformSettings(CURRENT_SETTINGS, { current: true })
      ]
      const newerFirst = settingsRead({ settings: [newer, current] })
      const currentFirst = settingsRead({ settings: [current, newer] })

      expect(shown({ settings: NEWER_SETTINGS, list: newerFirst })).not.toBe(
        shown({ settings: NEWER_SETTINGS, list: currentFirst })
      )
    })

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
    test('give no direction, and no link, for settings that are not changing', () => {
      const page = checkFor({ release: 'v0.15.0' })

      expect(page.settingsChange).toBeNull()
      expect(page.settingsValue).toBe('3f2a9c1 (current), not changing')
    })

    test('give no direction when the pin’s settings are not in the list', () => {
      const page = checkFor({
        settings: NEWER_SETTINGS,
        list: settingsRead({
          pinned: { settings: CURRENT_SETTINGS },
          settings: [platformSettings(NEWER_SETTINGS)]
        })
      })

      expect(page.settingsChange).toBeNull()
    })

    test('compare from the older commit to the newer, whichever is chosen', () => {
      const newer = checkFor({ settings: NEWER_SETTINGS }).settingsChange
      const earlier = checkFor({ settings: EARLIER_SETTINGS }).settingsChange

      expect(newer.compareUrl).toMatch(
        new RegExp(`/compare/${CURRENT_SETTINGS}\\.\\.\\.${NEWER_SETTINGS}$`)
      )
      expect(earlier.compareUrl).toMatch(
        new RegExp(`/compare/${EARLIER_SETTINGS}\\.\\.\\.${CURRENT_SETTINGS}$`)
      )
    })
  })

  describe('reasonNeeded', () => {
    const releases = releasesRead()

    test('is false for a release that is not changing, whatever its order', () => {
      expect(
        reasonNeeded({ tag: 'v0.14.0', order: 'out-of-order' }, releases)
      ).toBe(false)
    })

    test('is true for a rollback or an out of order release that is changing', () => {
      expect(
        reasonNeeded({ tag: 'v0.13.2', order: 'rollback' }, releases)
      ).toBe(true)
      expect(
        reasonNeeded({ tag: 'v0.15.0', order: 'out-of-order' }, releases)
      ).toBe(true)
    })

    test('is false for a release in order', () => {
      expect(
        reasonNeeded({ tag: 'v0.15.0', order: 'in-order' }, releases)
      ).toBe(false)
    })
  })

  describe('currentSettings', () => {
    test('is the one the list marks current, else the pin’s, else none', () => {
      expect(currentSettings(settingsRead())).toBe(CURRENT_SETTINGS)
      expect(
        currentSettings(
          settingsRead({ settings: [platformSettings(NEWER_SETTINGS)] })
        )
      ).toBe(CURRENT_SETTINGS)
      expect(
        currentSettings(
          settingsRead({ pinned: { settings: null }, settings: [] })
        )
      ).toBeNull()
      expect(currentSettings({ settings: [] })).toBeNull()
    })
  })

  test('names settings the backend does not find by their short ID', () => {
    expect(settingsNotOnMainText(NEWER_SETTINGS)).toBe(
      '8b1e4d2 is not a change on main of ai-platform-environments. Choose settings from the list'
    )
  })

  describe('selectContext', () => {
    test('leaves out Show more settings at the most the backend lists, and when there are no more', () => {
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
    })

    test('names each problem, release first, and marks the page as an error', () => {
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
    })
  })
})
