import {
  statusFragmentUrl,
  wantsStatusFragment
} from '../../../../../src/server/common/helpers/status-fragment.js'

describe('status-fragment', () => {
  describe('whether a request wants only the status fragment', () => {
    test('is true only for ?fragment=status', () => {
      expect(wantsStatusFragment({ query: { fragment: 'status' } })).toBe(true)
    })

    test.each([undefined, '', 'Status', 'other', ['status', 'status']])(
      'is false for fragment %j',
      (fragment) => {
        expect(wantsStatusFragment({ query: { fragment } })).toBe(false)
      }
    )

    test('is false with no query at all', () => {
      expect(wantsStatusFragment({ query: {} })).toBe(false)
    })
  })

  describe('the address of the status fragment', () => {
    test('is the page address with ?fragment=status', () => {
      expect(statusFragmentUrl('/teams/flood-risk-team')).toBe(
        '/teams/flood-risk-team?fragment=status'
      )
    })
  })
})
