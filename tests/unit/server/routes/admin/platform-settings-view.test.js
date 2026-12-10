import {
  compareReleaseTags,
  onlySettingsChanged,
  settingsChanged,
  settingsName,
  startingSentence,
  TAG_PATTERN,
  whatChanged
} from '../../../../../src/server/routes/admin/platform-settings-view.js'

const TAG = 'v0.2.0'
const OTHER = 'v0.1.0'

describe('the platform settings wording', () => {
  test('names settings by their release tag', () => {
    expect(settingsName(TAG)).toBe('v0.2.0')
  })

  test(
    'names a tag in full, however long: the old short ID cut a name to ' +
      'seven characters',
    () => {
      expect(settingsName('v0.12.10')).toBe('v0.12.10')
      expect(
        whatChanged({
          release: 'v0.16.1',
          previousRelease: 'v0.16.1',
          settings: 'v10.12.100',
          previousSettings: 'v10.12.99'
        })
      ).toBe('settings v10.12.100')
    }
  )

  test.each([
    ['nothing', undefined],
    ['an empty tag', ''],
    ['a commit ID: a pin names settings by release tag now', 'a'.repeat(40)],
    ['an object: the backend names a pin’s settings by tag alone', { tag: TAG }]
  ])('names no settings for %s', (_name, value) => {
    expect(settingsName(value)).toBeNull()
  })

  test(
    'accepts only a vX.Y.Z tag as settings the backend can list or ' +
      'compare',
    () => {
      expect(TAG_PATTERN.test('v0.1.0')).toBe(true)
      expect(TAG_PATTERN.test('v10.20.30')).toBe(true)
      expect(TAG_PATTERN.test('0.1.0')).toBe(false)
      expect(TAG_PATTERN.test('v01.1.0')).toBe(false)
      expect(TAG_PATTERN.test('v0.1')).toBe(false)
      expect(TAG_PATTERN.test('v0.1.0-rc1')).toBe(false)
      expect(TAG_PATTERN.test('v0.1.0\n')).toBe(false)
      expect(TAG_PATTERN.test('../etc')).toBe(false)
    }
  )

  describe('comparing release tags', () => {
    test.each([
      ['an earlier patch', 'v0.1.0', 'v0.1.1', -1],
      ['an earlier minor over a later patch', 'v0.2.9', 'v0.10.0', -1],
      ['an earlier major', 'v1.9.9', 'v2.0.0', -1],
      ['a later patch', 'v0.1.2', 'v0.1.1', 1],
      ['a later minor, where text order says earlier', 'v0.10.0', 'v0.9.0', 1],
      ['the same tag', 'v0.3.0', 'v0.3.0', 0]
    ])('says %s', (_name, a, b, sign) => {
      expect(Math.sign(compareReleaseTags(a, b))).toBe(sign)
    })

    test('puts tags in version order when used to sort', () => {
      expect(
        ['v0.10.0', 'v0.2.0', 'v1.0.0', 'v0.9.1'].sort(compareReleaseTags)
      ).toEqual(['v0.2.0', 'v0.9.1', 'v0.10.0', 'v1.0.0'])
    })
  })

  describe('whether the settings changed', () => {
    test.each([
      ['named, and the pin before named others', TAG, OTHER, true],
      ['named, and the pin before named none', TAG, null, true],
      ['named, the same as before', TAG, TAG, false],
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

  describe('whether only the settings changed', () => {
    test(
      'is true for a pin that changed ' + 'the settings and kept the release',
      () => {
        expect(
          onlySettingsChanged({
            release: 'v0.16.1',
            previousRelease: 'v0.16.1',
            settings: TAG,
            previousSettings: OTHER
          })
        ).toBe(true)
      }
    )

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
          settings: TAG,
          previousSettings: OTHER
        })
      ).toBe(false)
    })

    test('is false when the settings did not change', () => {
      expect(
        onlySettingsChanged({
          release: 'v0.16.1',
          previousRelease: 'v0.16.1',
          settings: TAG,
          previousSettings: TAG
        })
      ).toBe(false)
    })
  })

  describe('what a change changed', () => {
    test(
      'is the release when the settings did not change, or are not ' +
        'recorded',
      () => {
        expect(
          whatChanged({
            release: 'v0.16.1',
            previousRelease: 'v0.16.0',
            settings: TAG,
            previousSettings: TAG
          })
        ).toBe('v0.16.1')
        expect(whatChanged({ release: 'v0.16.1' })).toBe('v0.16.1')
      }
    )

    test('is the settings when only they changed', () => {
      expect(
        whatChanged({
          release: 'v0.16.1',
          previousRelease: 'v0.16.1',
          settings: TAG,
          previousSettings: OTHER
        })
      ).toBe('settings v0.2.0')
    })

    test(
      'is both when both changed, and ' + 'when there was no release before',
      () => {
        expect(
          whatChanged({
            release: 'v0.16.1',
            previousRelease: 'v0.16.0',
            settings: TAG,
            previousSettings: OTHER
          })
        ).toBe('v0.16.1 and settings v0.2.0')
        expect(
          whatChanged({
            release: 'v0.16.1',
            settings: TAG,
            previousSettings: null
          })
        ).toBe('v0.16.1 and settings v0.2.0')
      }
    )
  })

  test('starts a sentence with a capital only for "settings"', () => {
    expect(startingSentence('settings v0.2.0')).toBe('Settings v0.2.0')
    expect(startingSentence('v0.16.1 and settings v0.2.0')).toBe(
      'v0.16.1 and settings v0.2.0'
    )
    expect(startingSentence('v0.16.1')).toBe('v0.16.1')
  })
})
