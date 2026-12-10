// jsdom is loaded by this file rather than as the Vitest environment, so a
// slow first load of it cannot hit the pool's fixed 60 second worker start
// limit.
import { JSDOM } from 'jsdom'

import { initSubmitLock } from
  '../../../../src/client/javascripts/submit-lock.js'

function page (body) {
  const { window } = new JSDOM(
    `<!doctype html><html><body>${body}</body></html>`,
    { url: 'http://localhost/' }
  )

  initSubmitLock(window.document)

  return window
}

// A submit as the browser raises it: it bubbles and can be cancelled.
function submit (window, form, submitter) {
  const event = new window.Event('submit', { bubbles: true, cancelable: true })

  if (submitter) {
    Object.defineProperty(event, 'submitter', { value: submitter })
  }

  form.dispatchEvent(event)

  return event
}

const later = () => new Promise((resolve) => setTimeout(resolve))

const TWO_BUTTONS = `
  <form id="form" method="post" action="/people">
    <input name="email" value="a@example.test">
    <button id="search" type="submit" name="action"
      value="search">Search</button>
    <button id="add" type="submit" name="action" value="add">Add</button>
  </form>`

describe('the submit lock', () => {
  test(
    'greys out the button that was pressed, with a spinner and ' +
      '"Loading" for those who cannot see it',
    async () => {
      const window = page(TWO_BUTTONS)
      const { document } = window
      const search = document.getElementById('search')

      submit(window, document.getElementById('form'), search)
      await later()

      expect(search.disabled).toBe(true)
      expect(search.querySelectorAll('.app-button__spinner')).toHaveLength(1)
      expect(
        search.querySelector('.app-button__spinner').getAttribute('aria-hidden')
      ).toBe('true')
      expect(
        search.querySelector('.app-button__loading-text').textContent
      ).toBe(' Loading')
    }
  )

  test(
    'greys out the form’s other buttons too, without a spinner, so ' +
      'none can start another action',
    async () => {
      const window = page(TWO_BUTTONS)
      const { document } = window

      submit(
        window,
        document.getElementById('form'),
        document.getElementById('search')
      )
      await later()

      const add = document.getElementById('add')

      expect(add.disabled).toBe(true)
      expect(add.querySelector('.app-button__spinner')).toBeNull()
    }
  )

  test('greys out a button the form owns from outside it', async () => {
    const window = page(
      '<form id="form" method="post"></form>' +
        '<button id="outside" type="submit" form="form">Send</button>'
    )
    const { document } = window

    submit(window, document.getElementById('form'))
    await later()

    expect(document.getElementById('outside').disabled).toBe(true)
  })

  test(
    'leaves the pressed button enabled until the browser has read the ' +
      'form, so its name and value are sent',
    () => {
      const window = page(TWO_BUTTONS)
      const { document } = window
      const search = document.getElementById('search')
      let disabledWhenRead

      document.getElementById('form').addEventListener('submit', () => {
        disabledWhenRead = search.disabled
      })

      submit(window, document.getElementById('form'), search)

      expect(disabledWhenRead).toBe(false)
      expect(search.disabled).toBe(false)
      expect(
        new window.FormData(document.getElementById('form'), search).get(
          'action'
        )
      ).toBe('search')
    }
  )

  test(
    'cancels a second submit of the same form, such as another press ' +
      'of Enter',
    async () => {
      const window = page(TWO_BUTTONS)
      const form = window.document.getElementById('form')
      const search = window.document.getElementById('search')

      const first = submit(window, form, search)
      const second = submit(window, form, search)
      await later()

      expect(first.defaultPrevented).toBe(false)
      expect(second.defaultPrevented).toBe(true)
      expect(
        window.document.querySelectorAll('.app-button__spinner')
      ).toHaveLength(1)
    }
  )

  test(
    'does nothing for a submit another ' + 'script has already cancelled',
    async () => {
      const window = page(TWO_BUTTONS)
      const { document } = window
      const form = document.getElementById('form')

      form.addEventListener('submit', (event) => event.preventDefault())
      submit(window, form, document.getElementById('search'))
      await later()

      expect(document.getElementById('search').disabled).toBe(false)
      expect(form.hasAttribute('data-submitting')).toBe(false)
    }
  )

  test(
    'does nothing for a form that is not posted, such as a filter or a ' +
      'search',
    async () => {
      const window = page(
        '<form id="form" method="get"><button id="go" ' +
          'type="submit">Filter</button></form>' +
          ('<form id="implicit"><button id="implicit-go" ' +
            'type="submit">Search</button></form>')
      )
      const { document } = window

      submit(window, document.getElementById('form'))
      submit(window, document.getElementById('implicit'))
      await later()

      expect(document.getElementById('go').disabled).toBe(false)
      expect(document.getElementById('implicit-go').disabled).toBe(false)
    }
  )

  test(
    'shows no spinner on a submit input, which cannot hold one, but ' +
      'still greys it out',
    async () => {
      const window = page(
        '<form id="form" method="post"><input id="go" type="submit" ' +
          'value="Go"></form>'
      )
      const { document } = window
      const go = document.getElementById('go')

      submit(window, document.getElementById('form'), go)
      await later()

      expect(go.disabled).toBe(true)
      expect(go.children).toHaveLength(0)
    }
  )

  test(
    'puts the page back when it is restored from the back-forward ' +
      'cache, and not otherwise',
    async () => {
      const window = page(TWO_BUTTONS)
      const { document } = window
      const form = document.getElementById('form')
      const search = document.getElementById('search')

      submit(window, form, search)
      await later()
      window.dispatchEvent(
        Object.assign(new window.Event('pageshow'), { persisted: false })
      )

      expect(search.disabled).toBe(true)

      window.dispatchEvent(
        Object.assign(new window.Event('pageshow'), { persisted: true })
      )

      expect(search.disabled).toBe(false)
      expect(document.getElementById('add').disabled).toBe(false)
      expect(document.querySelector('.app-button__spinner')).toBeNull()
      expect(document.querySelector('.app-button__loading-text')).toBeNull()
      expect(form.hasAttribute('data-submitting')).toBe(false)
    }
  )

  test(
    'does not enable a button that was disabled before the page was ' +
      'submitted',
    async () => {
      const window = page(
        '<form id="form" method="post">' +
          '<button id="off" type="submit" disabled>Off</button>' +
          '<button id="go" type="submit">Go</button></form>'
      )
      const { document } = window

      submit(
        window,
        document.getElementById('form'),
        document.getElementById('go')
      )
      await later()
      window.dispatchEvent(
        Object.assign(new window.Event('pageshow'), { persisted: true })
      )

      expect(document.getElementById('off').disabled).toBe(true)
      expect(document.getElementById('go').disabled).toBe(false)
    }
  )

  test('lets a form be submitted again once the page is put back', async () => {
    const window = page(TWO_BUTTONS)
    const form = window.document.getElementById('form')

    submit(window, form)
    await later()
    window.dispatchEvent(
      Object.assign(new window.Event('pageshow'), { persisted: true })
    )

    expect(submit(window, form).defaultPrevented).toBe(false)
  })
})
