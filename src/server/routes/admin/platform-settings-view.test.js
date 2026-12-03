import {
  onlySettingsChanged,
  settingsChanged,
  settingsLabel,
  settingsShaOf,
  shortId,
  SHA_PATTERN,
  startingSentence,
  whatChanged
} from './platform-settings-view.js'

const SHA = '8b1e4d2'.padEnd(40, '0')
const OTHER = '3f2a9c1'.padEnd(40, '0')

describe('#platform settings words', () => {
  describe('settingsShaOf', () => {
    test.each([
      ['a commit ID', SHA, SHA],
      ['an object with the ID as sha', { sha: SHA, title: 'x' }, SHA],
      ['none', null, null],
      ['nothing', undefined, null],
      ['an empty ID', '', null],
      ['an object with no ID', { title: 'x' }, null],
      ['an ID that is not text', { sha: 7 }, null]
    ])('reads %s', (_name, value, expected) => {
      expect(settingsShaOf(value)).toBe(expected)
    })
  })

  test('names a commit by its first seven characters', () => {
    expect(shortId(SHA)).toBe('8b1e4d2')
    expect(shortId({ sha: SHA })).toBe('8b1e4d2')
    expect(shortId(null)).toBeNull()
  })

  test('accepts only 40 lowercase hex characters as a commit the backend can list', () => {
    expect(SHA_PATTERN.test(SHA)).toBe(true)
    expect(SHA_PATTERN.test(SHA.toUpperCase())).toBe(false)
    expect(SHA_PATTERN.test(SHA.slice(1))).toBe(false)
    expect(SHA_PATTERN.test(`${SHA}0`)).toBe(false)
    expect(SHA_PATTERN.test('../etc')).toBe(false)
  })

  describe('settingsLabel', () => {
    test('gives the short ID and the title where the backend gives it', () => {
      expect(settingsLabel({ sha: SHA, title: 'Raise the quota' })).toBe(
        '8b1e4d2: Raise the quota'
      )
    })

    test('gives the short ID alone where it does not', () => {
      expect(settingsLabel(SHA)).toBe('8b1e4d2')
      expect(settingsLabel({ sha: SHA })).toBe('8b1e4d2')
      expect(settingsLabel({ sha: SHA, title: '' })).toBe('8b1e4d2')
    })

    test('gives nothing when there are no settings', () => {
      expect(settingsLabel(null)).toBeNull()
    })
  })

  describe('settingsChanged', () => {
    test.each([
      ['named, and the pin before named others', SHA, OTHER, true],
      ['named, and the pin before named none', SHA, null, true],
      ['named, the same as before', SHA, SHA, false],
      [
        'named as an object and as a string, the same',
        { sha: SHA },
        SHA,
        false
      ],
      [
        'not named: an operation from before settings were pinned',
        undefined,
        undefined,
        false
      ],
      ['not named, though the pin before named some', null, OTHER, false]
    ])('is as expected when %s', (_name, settings, previous, expected) => {
      expect(settingsChanged(settings, previous)).toBe(expected)
    })
  })

  describe('onlySettingsChanged', () => {
    test('is true for a pin that changed the settings and kept the release', () => {
      expect(
        onlySettingsChanged({
          release: 'v0.16.1',
          previousRelease: 'v0.16.1',
          settings: SHA,
          previousSettings: OTHER
        })
      ).toBe(true)
    })

    test.each([
      [
        'the release changed too',
        { release: 'v0.16.1', previousRelease: 'v0.16.0' }
      ],
      [
        'there was no release before',
        { release: 'v0.16.1', previousRelease: null }
      ]
    ])('is false when %s', (_name, releases) => {
      expect(
        onlySettingsChanged({
          ...releases,
          settings: SHA,
          previousSettings: OTHER
        })
      ).toBe(false)
    })

    test('is false when the settings did not change', () => {
      expect(
        onlySettingsChanged({
          release: 'v0.16.1',
          previousRelease: 'v0.16.1',
          settings: SHA,
          previousSettings: SHA
        })
      ).toBe(false)
    })
  })

  describe('whatChanged', () => {
    test('is the release when the settings did not change, or are not recorded', () => {
      expect(
        whatChanged({
          release: 'v0.16.1',
          previousRelease: 'v0.16.0',
          settings: SHA,
          previousSettings: SHA
        })
      ).toBe('v0.16.1')
      expect(whatChanged({ release: 'v0.16.1' })).toBe('v0.16.1')
    })

    test('is the settings when only they changed', () => {
      expect(
        whatChanged({
          release: 'v0.16.1',
          previousRelease: 'v0.16.1',
          settings: SHA,
          previousSettings: OTHER
        })
      ).toBe('settings 8b1e4d2')
    })

    test('is both when both changed, and when there was no release before', () => {
      expect(
        whatChanged({
          release: 'v0.16.1',
          previousRelease: 'v0.16.0',
          settings: SHA,
          previousSettings: OTHER
        })
      ).toBe('v0.16.1 and settings 8b1e4d2')
      expect(
        whatChanged({
          release: 'v0.16.1',
          settings: SHA,
          previousSettings: null
        })
      ).toBe('v0.16.1 and settings 8b1e4d2')
    })
  })

  test('starts a sentence with a capital only for "settings"', () => {
    expect(startingSentence('settings 8b1e4d2')).toBe('Settings 8b1e4d2')
    expect(startingSentence('v0.16.1 and settings 8b1e4d2')).toBe(
      'v0.16.1 and settings 8b1e4d2'
    )
    expect(startingSentence('v0.16.1')).toBe('v0.16.1')
  })
})
