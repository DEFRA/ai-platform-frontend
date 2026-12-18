import {
  stepRoutes,
  stepUrl
} from '../../../../../src/server/common/helpers/journey-routes.js'

describe('journey-routes', () => {
  describe('stepRoutes', () => {
    const get = { options: { a: 1 }, handler: () => 'get' }
    const post = { options: { b: 2 }, handler: () => 'post' }

    test('gives the page and the form it posts', () => {
      expect(stepRoutes('/path', { get, post })).toEqual([
        {
          method: 'GET',
          path: '/path',
          options: get.options,
          handler: get.handler
        },
        {
          method: 'POST',
          path: '/path',
          options: post.options,
          handler: post.handler
        }
      ])
    })

    test('gives only the page when the step has no form', () => {
      expect(stepRoutes('/path', { get })).toEqual([
        {
          method: 'GET',
          path: '/path',
          options: get.options,
          handler: get.handler
        }
      ])
    })
  })

  describe('stepUrl', () => {
    test('is the base for the first step', () => {
      expect(stepUrl('/a/b')).toBe('/a/b')
    })

    test('adds the step to the base', () => {
      expect(stepUrl('/a/b', 'check')).toBe('/a/b/check')
    })

    test('adds the pairs that have a value as the query, in order', () => {
      expect(
        stepUrl('/a/b', 'check', {
          change: 'check',
          none: undefined,
          off: false,
          model: 'gpt-4o'
        })
      ).toBe('/a/b/check?change=check&model=gpt-4o')
    })

    test('encodes what the query holds', () => {
      expect(stepUrl('/a', '', { id: 'a b&c' })).toBe('/a?id=a+b%26c')
    })
  })
})
