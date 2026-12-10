// jsdom is loaded by this file rather than as the Vitest environment, so a
// slow first load of it cannot hit the pool's fixed 60 second worker start
// limit.
import { JSDOM } from 'jsdom'

import { initProgressRefresh } from
  '../../../../src/client/javascripts/progress-refresh.js'

const STATUS_URL = '/teams/flood-risk-team?fragment=status'
const INTERVAL = 5000

const { window } = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/'
})
const { document } = window

function status (inProgress, body = 'Setting up') {
  return (
    `<div data-in-progress="${inProgress}"><p>${body}</p><a ` +
    'class="govuk-link" href="/teams/flood-risk-team" id="check">Check ' +
    'progress</a></div>'
  )
}

function page (inner = status(true)) {
  document.body.innerHTML = `
    <button id="outside" type="button">Outside</button>
    <div id="region" aria-live="polite"
      data-progress-refresh="${STATUS_URL}">${inner}</div>`
}

function answer (html, { status: code = 200, etag = '"v1"' } = {}) {
  return new Response(code === 304 ? null : html, {
    status: code,
    headers: etag ? { ETag: etag } : {}
  })
}

// What fetch gives for `redirect: 'manual'` when the server redirects: the
// redirect is not followed, so nothing reaches the sign-in provider.
function redirectNotFollowed () {
  const response = new Response(null)

  Object.defineProperty(response, 'type', { value: 'opaqueredirect' })
  Object.defineProperty(response, 'status', { value: 0 })
  Object.defineProperty(response, 'ok', { value: false })

  return response
}

function setHidden (hidden) {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden
  })
  document.dispatchEvent(new window.Event('visibilitychange'))
}

const region = () => document.getElementById('region')
const text = () => region().textContent.replace(/\s+/g, ' ').trim()

describe('the progress refresh', () => {
  let fetchMock
  let stop

  beforeEach(() => {
    vi.useFakeTimers()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('document', document)
    vi.stubGlobal('window', window)
    setHidden(false)
    page()
  })

  afterEach(() => {
    stop?.()
    stop = undefined
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  function start () {
    stop = initProgressRefresh()
    return stop
  }

  const tick = (ms = INTERVAL) => vi.advanceTimersByTimeAsync(ms)

  describe('when the refresh starts', () => {
    test('does nothing on a page with no status to follow', async () => {
      document.body.innerHTML = '<p>Nothing here</p>'

      expect(start()).toBeNull()
      await tick(60000)

      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('does nothing when nothing is in progress', async () => {
      page(status(false))

      expect(start()).toBeNull()
      await tick(60000)

      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('does nothing when the region holds no status', async () => {
      page('<p>Could not list</p>')

      expect(start()).toBeNull()
      await tick(60000)

      expect(fetchMock).not.toHaveBeenCalled()
    })

    test(
      'asks every 5 seconds, not before, ' + 'for the address the page gave',
      async () => {
        fetchMock.mockResolvedValue(answer(status(true), { status: 304 }))
        start()

        await tick(INTERVAL - 1)
        expect(fetchMock).not.toHaveBeenCalled()

        await tick(1)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(fetchMock.mock.calls[0][0]).toBe(STATUS_URL)
        expect(fetchMock.mock.calls[0][1]).toMatchObject({
          credentials: 'same-origin',
          cache: 'no-store',
          redirect: 'manual'
        })

        await tick()
        expect(fetchMock).toHaveBeenCalledTimes(2)
      }
    )

    test(
      'waits to start while the page is hidden, and starts when it is ' +
        'shown',
      async () => {
        setHidden(true)
        start()

        await tick(60000)
        expect(fetchMock).not.toHaveBeenCalled()

        fetchMock.mockResolvedValue(answer(status(true), { status: 304 }))
        setHidden(false)
        await tick(0)

        expect(fetchMock).toHaveBeenCalledTimes(1)
      }
    )
  })

  describe('a change', () => {
    test(
      'is swapped into the same region, which stays a polite live ' + 'region',
      async () => {
        const original = region()
        fetchMock.mockResolvedValue(answer(status(true, 'Deploying')))
        start()

        await tick()

        expect(region()).toBe(original)
        expect(region().getAttribute('aria-live')).toBe('polite')
        expect(text()).toContain('Deploying')
        expect(text()).not.toContain('Setting up')
      }
    )

    test(
      'is asked for again with the ETag of the last one, and a 304 ' +
        'changes nothing',
      async () => {
        fetchMock
          .mockResolvedValueOnce(answer(status(true, 'Deploying')))
          .mockResolvedValue(answer('', { status: 304, etag: null }))
        start()

        await tick()
        expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty(
          'If-None-Match'
        )
        const link = document.getElementById('check')

        await tick()

        expect(fetchMock.mock.calls[1][1].headers['If-None-Match']).toBe('"v1"')
        expect(document.getElementById('check')).toBe(link)
        expect(text()).toContain('Deploying')
      }
    )

    test(
      'keeps a card as the person left it, closed or open, when the ' +
        'content is swapped',
      async () => {
        const card = (key, open) =>
          `<details data-collapse-key="${key}"` +
          `${open ? ' open' : ''}><summary>${key}</summary></details>`

        page(
          `<div data-in-progress="true">${card('Models', false)}` +
            `${card('Limits', true)}</div>`
        )
        fetchMock.mockResolvedValue(
          answer(
            `<div data-in-progress="true">${card('Models', true)}` +
              `${card('Limits', false)}${card('New', true)}</div>`
          )
        )
        start()

        await tick()

        const open = (key) =>
          region().querySelector(`details[data-collapse-key="${key}"]`).open

        expect(open('Models')).toBe(false)
        expect(open('Limits')).toBe(true)
        expect(open('New')).toBe(true)
      }
    )

    test(
      'keeps focus on a card’s summary, found again by its card’s key, ' +
        'when the content is swapped',
      async () => {
        const card = (key) =>
          `<details data-collapse-key="${key}" ` +
          `open><summary>${key}</summary></details>`

        page(
          `<div data-in-progress="true">${card('Models')}` +
            `${card('Limits')}</div>`
        )
        fetchMock.mockResolvedValue(
          answer(
            `<div data-in-progress="true">${card('Models')}` +
              `${card('Limits')}<p>More</p></div>`
          )
        )
        start()
        const before = region().querySelector(
          'details[data-collapse-key="Limits"] > summary'
        )

        before.focus()

        await tick()

        const after = region().querySelector(
          'details[data-collapse-key="Limits"] > summary'
        )

        expect(after).not.toBe(before)
        expect(document.activeElement).toBe(after)
      }
    )

    test(
      'keeps focus on the same link ' + 'when the content is swapped',
      async () => {
        fetchMock.mockResolvedValue(answer(status(true, 'Deploying')))
        start()
        document.getElementById('check').focus()
        const before = document.activeElement

        await tick()

        expect(document.activeElement).not.toBe(before)
        expect(document.activeElement.id).toBe('check')
      }
    )

    test('keeps focus on a link with no id by its address', async () => {
      page(
        '<div data-in-progress="true"><a ' +
          'href="/connect/team/request/a/b">See progress</a></div>'
      )
      fetchMock.mockResolvedValue(
        answer(
          '<div data-in-progress="true"><p>More</p><a ' +
            'href="/connect/team/request/a/b">See progress</a></div>'
        )
      )
      start()
      region().querySelector('a').focus()

      await tick()

      expect(document.activeElement.getAttribute('href')).toBe(
        '/connect/team/request/a/b'
      )
      expect(region().contains(document.activeElement)).toBe(true)
    })

    test('does not take focus from outside the region', async () => {
      fetchMock.mockResolvedValue(answer(status(true, 'Deploying')))
      start()
      document.getElementById('outside').focus()

      await tick()

      expect(document.activeElement.id).toBe('outside')
    })

    test('does not move focus when nothing in the region had it', async () => {
      fetchMock.mockResolvedValue(answer(status(true, 'Deploying')))
      start()

      await tick()

      expect(document.activeElement).toBe(document.body)
    })

    test(
      'moves focus to the region, not to the page, when the focused ' +
        'link has gone from the new content',
      async () => {
        fetchMock.mockResolvedValue(
          answer('<div data-in-progress="true"><p>Gone</p></div>')
        )
        start()
        document.getElementById('check').focus()

        await tick()

        expect(text()).toContain('Gone')
        expect(document.activeElement).toBe(region())
        expect(region().getAttribute('tabindex')).toBe('-1')
      }
    )

    test(
      'moves focus to the region when the last update removes the ' +
        'focused "Check progress" link',
      async () => {
        fetchMock.mockResolvedValue(
          answer('<div data-in-progress="false"><p>All done</p></div>')
        )
        start()
        document.getElementById('check').focus()

        await tick()

        expect(text()).toBe('All done')
        expect(document.activeElement).toBe(region())

        await tick(60000)
        expect(fetchMock).toHaveBeenCalledTimes(1)
      }
    )

    test(
      'does not guess at focus on an element with neither an id nor an ' +
        'address, but keeps it in the region',
      async () => {
        page(
          '<div data-in-progress="true"><button type="button">Go</button></div>'
        )
        fetchMock.mockResolvedValue(
          answer(
            '<div data-in-progress="true"><button ' +
              'type="button">Stop</button><button ' +
              'type="button">Go</button></div>'
          )
        )
        start()
        region().querySelector('button').focus()

        await tick()

        expect(document.activeElement).toBe(region())
      }
    )

    test(
      'does not move focus to the region ' + 'when focus was already on it',
      async () => {
        region().setAttribute('tabindex', '-1')
        region().focus()
        fetchMock.mockResolvedValue(answer(status(true, 'Deploying')))
        start()

        await tick()

        expect(document.activeElement).toBe(region())
        expect(text()).toContain('Deploying')
      }
    )
  })

  describe('when the refresh stops', () => {
    test(
      'stops once the status says nothing is in progress, after ' +
        'showing it',
      async () => {
        fetchMock.mockResolvedValue(answer(status(false, 'All done')))
        start()

        await tick()
        expect(text()).toContain('All done')

        await tick(60000)
        expect(fetchMock).toHaveBeenCalledTimes(1)
      }
    )

    test(
      'shows a finished status with a success banner once, keeps the ' +
        'person where they are and stops (never navigates by itself)',
      async () => {
        const finished =
          '<div data-in-progress="false"><div ' +
          'class="govuk-notification-banner ' +
          'govuk-notification-banner--success" role="region" ' +
          'aria-labelledby="deployed-banner-title" ' +
          'data-module="govuk-notification-banner" ' +
          'data-disable-auto-focus="true"><h2 ' +
          'id="deployed-banner-title">Success</h2><p ' +
          'class="govuk-notification-banner__heading">v0.15.0 deployed ' +
          'to Infradev <a class="govuk-link" ' +
          'href="/teams/flood-risk-team" id="check">See the ' +
          'result</a></p></div></div>'
        const before = window.location.href
        const swaps = vi.fn()

        new window.MutationObserver(swaps).observe(region(), {
          childList: true
        })
        fetchMock.mockResolvedValue(answer(finished))
        start()
        document.getElementById('outside').focus()

        await tick()
        await tick(60000)

        expect(text()).toContain('v0.15.0 deployed to Infradev See the result')
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(window.location.href).toBe(before)
        expect(document.activeElement).toBe(document.getElementById('outside'))
        await Promise.resolve()
        expect(swaps).toHaveBeenCalledTimes(1)
      }
    )

    test('stops when asked to', async () => {
      fetchMock.mockResolvedValue(answer('', { status: 304 }))
      start()()
      stop = undefined

      await tick(60000)

      expect(fetchMock).not.toHaveBeenCalled()
    })

    test(
      'stops asking while the page is hidden, and asks at once when it ' +
        'is shown again',
      async () => {
        fetchMock.mockResolvedValue(answer('', { status: 304 }))
        start()
        await tick()
        expect(fetchMock).toHaveBeenCalledTimes(1)

        setHidden(true)
        await tick(60000)
        expect(fetchMock).toHaveBeenCalledTimes(1)

        setHidden(false)
        await tick(0)
        expect(fetchMock).toHaveBeenCalledTimes(2)

        await tick()
        expect(fetchMock).toHaveBeenCalledTimes(3)
      }
    )

    test(
      'does not ask again while a request is still waiting, even if ' +
        'the page is shown again',
      async () => {
        let finish
        fetchMock.mockReturnValue(
          new Promise((resolve) => {
            finish = resolve
          })
        )
        start()
        await tick()
        expect(fetchMock).toHaveBeenCalledTimes(1)

        setHidden(true)
        setHidden(false)
        await tick(0)
        expect(fetchMock).toHaveBeenCalledTimes(1)

        fetchMock.mockResolvedValue(answer('', { status: 304 }))
        finish(answer('', { status: 304 }))
        await tick()

        expect(fetchMock).toHaveBeenCalledTimes(2)
      }
    )

    test(
      'does not ask again after hiding ' + 'while a request was waiting',
      async () => {
        let finish
        fetchMock.mockReturnValue(
          new Promise((resolve) => {
            finish = resolve
          })
        )
        start()
        await tick()
        setHidden(true)

        finish(answer('', { status: 304 }))
        await tick(60000)

        expect(fetchMock).toHaveBeenCalledTimes(1)
      }
    )

    test.each([
      ['signed out (a redirect, not followed)', redirectNotFollowed],
      ['not found', () => answer('', { status: 404 })],
      ['refused', () => answer('', { status: 403 })],
      ['not a status at all', () => answer('<p>Some other page</p>')]
    ])('stops for good when the answer is %s', async (_name, response) => {
      fetchMock.mockResolvedValue(response())
      start()

      await tick()
      expect(text()).toContain('Setting up')

      await tick(60000)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
  })

  describe('a fault', () => {
    test.each([
      ['a network error', () => Promise.reject(new TypeError('Failed'))],
      ['a server error', () => Promise.resolve(answer('', { status: 503 }))]
    ])(
      'after %s backs off 10, 20, 40 and then 60 seconds, and keeps ' +
        'what the page has',
      async (_name, fault) => {
        fetchMock.mockImplementation(fault)
        start()

        await tick()
        expect(fetchMock).toHaveBeenCalledTimes(1)

        await tick(2 * INTERVAL - 1)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        await tick(1)
        expect(fetchMock).toHaveBeenCalledTimes(2)

        await tick(4 * INTERVAL)
        expect(fetchMock).toHaveBeenCalledTimes(3)

        await tick(8 * INTERVAL)
        expect(fetchMock).toHaveBeenCalledTimes(4)

        await tick(12 * INTERVAL - 1)
        expect(fetchMock).toHaveBeenCalledTimes(4)
        await tick(1)
        expect(fetchMock).toHaveBeenCalledTimes(5)

        await tick(12 * INTERVAL)
        expect(fetchMock).toHaveBeenCalledTimes(6)
        expect(text()).toContain('Setting up')
      }
    )

    test('goes back to every 5 seconds once an answer comes', async () => {
      fetchMock
        .mockRejectedValueOnce(new TypeError('Failed'))
        .mockResolvedValue(answer('', { status: 304 }))
      start()

      await tick()
      await tick(2 * INTERVAL)
      expect(fetchMock).toHaveBeenCalledTimes(2)

      await tick()
      expect(fetchMock).toHaveBeenCalledTimes(3)
    })

    test(
      'gives up on a request that hangs ' + 'after 10 seconds, and backs off',
      async () => {
        fetchMock.mockImplementation(
          (_url, { signal }) =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () =>
                reject(new DOMException('Aborted', 'AbortError'))
              )
            })
        )
        start()

        await tick()
        expect(fetchMock).toHaveBeenCalledTimes(1)

        await tick(10000 + 2 * INTERVAL)
        expect(fetchMock).toHaveBeenCalledTimes(2)
      }
    )
  })
})
