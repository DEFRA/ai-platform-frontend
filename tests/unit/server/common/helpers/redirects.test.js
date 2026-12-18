import {
  movedPermanently,
  seeOther
} from '../../../../../src/server/common/helpers/redirects.js'

function toolkit () {
  const response = { code: vi.fn(() => response) }
  const h = { redirect: vi.fn(() => response) }

  return { h, response }
}

const requestWith = (search) => ({ url: { search } })

describe('redirects', () => {
  describe('seeOther', () => {
    test('sends a form’s answer on as a GET, 303', () => {
      const { h, response } = toolkit()

      expect(seeOther(h, '/next')).toBe(response)
      expect(h.redirect).toHaveBeenCalledWith('/next')
      expect(response.code).toHaveBeenCalledWith(303)
    })
  })

  describe('movedPermanently', () => {
    test('is a 301', () => {
      const { h, response } = toolkit()

      movedPermanently(h, requestWith(''), '/new')

      expect(response.code).toHaveBeenCalledWith(301)
    })

    test('has no query when the old address had none', () => {
      const { h } = toolkit()

      movedPermanently(h, requestWith(''), '/new')

      expect(h.redirect).toHaveBeenCalledWith('/new')
    })

    test('keeps the query exactly as it was written', () => {
      const { h } = toolkit()

      movedPermanently(h, requestWith('?refresh=1&x=a%20b'), '/new')

      expect(h.redirect).toHaveBeenCalledWith('/new?refresh=1&x=a%20b')
    })

    test('keeps the query as written when nothing has a value to add', () => {
      const { h } = toolkit()

      movedPermanently(h, requestWith('?x=a%20b'), '/new', {
        add: { model: undefined }
      })

      expect(h.redirect).toHaveBeenCalledWith('/new?x=a%20b')
    })

    test('drops the keys named, and keeps the rest', () => {
      const { h } = toolkit()

      movedPermanently(h, requestWith('?environment=qa&utm=mail'), '/new', {
        drop: ['environment']
      })

      expect(h.redirect).toHaveBeenCalledWith('/new?utm=mail')
    })

    test('adds the pairs that have a value, after what is kept', () => {
      const { h } = toolkit()

      movedPermanently(h, requestWith('?modelSlug=a&utm=mail'), '/new', {
        drop: ['modelSlug'],
        add: { model: 'a', empty: undefined }
      })

      expect(h.redirect).toHaveBeenCalledWith('/new?utm=mail&model=a')
    })

    test('has no query when everything was dropped', () => {
      const { h } = toolkit()

      movedPermanently(h, requestWith('?teamId=t'), '/new', {
        drop: ['teamId']
      })

      expect(h.redirect).toHaveBeenCalledWith('/new')
    })
  })
})
