import { load } from 'cheerio'

import { statusCodes } from
  '../../../../../src/server/common/constants/status-codes.js'
import { createServer } from '../../../../../src/server/server.js'

describe('the Help page', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  async function getHelp () {
    const response = await server.inject({ method: 'GET', url: '/help' })

    return { ...response, $: load(response.result) }
  }

  test('is public, with the title "Help"', async () => {
    const { $, statusCode } = await getHelp()

    expect(statusCode).toBe(statusCodes.ok)
    expect($('title').text().trim()).toBe('Help | AI Platform Portal')
  })

  test('has one h1, "Help", with no caption above it', async () => {
    const { $ } = await getHelp()

    expect($('h1')).toHaveLength(1)
    expect($('h1').text().trim()).toBe('Help')
    expect($('.govuk-caption-l, .govuk-caption-xl')).toHaveLength(0)
  })

  test('has the contact box with the team mailbox as a link', async () => {
    const { $ } = await getHelp()
    const box = $('[data-testid="help-contact"]')

    expect(box.find('h2').text().trim()).toBe('Contact the AI Platform team')
    expect(box.text().replace(/\s+/g, ' ')).toContain(
      'Email AICapabilityAndEnablement@defra.gov.uk'
    )
    expect(box.find('a').attr('href')).toBe(
      'mailto:AICapabilityAndEnablement@defra.gov.uk'
    )
  })

  test('has no guides, the contact box is all it holds', async () => {
    const { $ } = await getHelp()

    expect($('main h2')).toHaveLength(1)
    expect($('main ul')).toHaveLength(0)
    expect($('main a')).toHaveLength(1)
  })

  test('puts the contact box in the two-thirds column', async () => {
    const { $ } = await getHelp()
    const box = $('[data-testid="help-contact"]')

    expect(box.closest('.govuk-grid-column-two-thirds')).toHaveLength(1)
    expect(box.closest('.govuk-grid-column-full')).toHaveLength(0)
  })

  test('marks Help as the current item of the top menu', async () => {
    const { $ } = await getHelp()

    expect(
      $('.govuk-service-navigation__item--active a, [aria-current="true"]')
        .text()
        .trim()
    ).toBe('Help')
  })

  test('has no "About" or the name of the repository on it', async () => {
    const { $ } = await getHelp()

    expect($('main').text()).not.toMatch(/About|ai-platform-frontend/)
  })

  test.each(['/about', '/about?from=old'])(
    'redirects %s to /help with a 301, signed out, keeping the query',
    async (url) => {
      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url
      })

      expect(statusCode).toBe(statusCodes.movedPermanently)
      expect(headers.location).toBe(url.replace('/about', '/help'))
    }
  )
})
