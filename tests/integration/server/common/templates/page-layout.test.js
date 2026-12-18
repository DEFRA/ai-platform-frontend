import { load } from 'cheerio'
import nunjucks from 'nunjucks'

// Importing the config configures the shared environment the pages use.
import '../../../../../src/config/nunjucks/nunjucks.js'

const supportEmail = 'AICapabilityAndEnablement@defra.gov.uk'

function page (context = {}, blocks = '') {
  return load(
    nunjucks.renderString(
      `{% extends "layouts/page.njk" %}${blocks}`,
      {
        serviceName: 'AI Platform Portal',
        serviceUrl: '/',
        supportEmail,
        pageTitle: 'A page',
        currentPath: '/teams/flood-risk-mapping',
        navigation: [
          { text: 'Teams', href: '/teams', current: true },
          { text: 'Help', href: '/about', current: false }
        ],
        getAssetPath: (asset) => `/public/${asset}`,
        ...context
      }
    )
  )
}

function text ($element) {
  return $element.text().replace(/\s+/g, ' ').trim()
}

describe('the page layout', () => {
  describe('header', () => {
    test('shows the Defra logo and the service name, linked home', () => {
      const $ = page()

      expect($('.defra-header__logo').attr('alt')).toBe(
        'Department for Environment, Food & Rural Affairs'
      )
      expect($('a.defra-header__svc').text().trim()).toBe('AI Platform Portal')
      expect($('a.defra-header__svc').attr('href')).toBe('/')
    })

    test('has the top menu after the header, as a nav', () => {
      const $ = page()

      expect(
        $('header.defra-header + .govuk-service-navigation')
      ).toHaveLength(1)
      expect($('.govuk-service-navigation nav')).toHaveLength(1)
      expect(
        $('.govuk-service-navigation__link')
          .map((_, link) => $(link).text().trim())
          .get()
          .filter(Boolean)
      ).toEqual(['Teams', 'Help', 'Sign in'])
    })
  })

  describe('body', () => {
    test('has the app class the sticky footer is styled by', () => {
      const $ = page()

      expect($('body').hasClass('app-body')).toBe(true)
      expect($('body').hasClass('govuk-template__body')).toBe(true)
    })
  })

  describe('no phase banner and no breadcrumbs', () => {
    test.each(['/', '/teams/flood-risk-mapping', '/admin/teams'])(
      'has neither on %s',
      (currentPath) => {
        const $ = page({
          currentPath,
          breadcrumbs: [
            { text: 'Home', href: '/' },
            { text: 'Admin', href: '/admin' },
            { text: 'Teams' }
          ]
        })

        expect($('.govuk-phase-banner')).toHaveLength(0)
        expect($('.govuk-breadcrumbs')).toHaveLength(0)
        expect($('body').text()).not.toMatch(/\bAlpha\b/)
      }
    )
  })

  describe('before the content', () => {
    test('is empty, so a question page can put its Back link there', () => {
      const $ = page()

      expect($('.govuk-width-container > .govuk-back-link')).toHaveLength(0)
      expect($('.govuk-width-container > main#main-content')).toHaveLength(1)
    })

    test('shows a Back link a page puts in the slot above the main', () => {
      const backLink =
        '<a class="govuk-back-link" href="/back">Back</a>'
      const $ = page(
        {},
        `{% block beforeContent %}${backLink}{% endblock %}`
      )
      const $back = $('.govuk-width-container > .govuk-back-link')

      expect($back).toHaveLength(1)
      expect($back.attr('href')).toBe('/back')
      expect($back.next().is('main#main-content')).toBe(true)
    })

    test('has a main container that grows, to keep the footer down', () => {
      expect(
        page()('.govuk-width-container.app-main-container')
      ).toHaveLength(1)
    })
  })

  describe('team bar', () => {
    test('shows under the top menu when the page has a team', () => {
      const $ = page({
        team: { name: 'Flood risk mapping', slug: 'flood-risk-mapping' }
      })

      expect($('.govuk-service-navigation + [data-testid="team-bar"]'))
        .toHaveLength(1)
      expect(text($('[data-testid="team-bar"]'))).toBe(
        'Team: Flood risk mapping Change team'
      )
      expect($('[data-testid="team-bar-change"]').attr('href')).toBe('/teams')
    })

    test('is not there when the page has no team', () => {
      expect(page()('[data-testid="team-bar"]')).toHaveLength(0)
    })

    test('leaves out "Change team" for a person with one team', () => {
      const $ = page({ team: { name: 'Flood risk mapping' }, teamCount: 1 })

      expect($('[data-testid="team-bar"]')).toHaveLength(1)
      expect($('[data-testid="team-bar-change"]')).toHaveLength(0)
    })

    test('keeps "Change team" for a person with several teams', () => {
      const $ = page({ team: { name: 'Flood risk mapping' }, teamCount: 3 })

      expect($('[data-testid="team-bar-change"]')).toHaveLength(1)
    })

    test('leaves out "Change team" on a page with its own selector', () => {
      const $ = page({
        team: { name: 'Flood risk mapping' },
        teamCount: 3,
        teamSwitcher: { action: '/environments', items: [] }
      })

      expect($('[data-testid="team-bar"]')).toHaveLength(1)
      expect($('[data-testid="team-bar-change"]')).toHaveLength(0)
    })

    test('is not shown on an admin page, which only holds a team', () => {
      const $ = page({
        team: { name: 'Flood risk mapping' },
        currentPath: '/admin/teams/team-1'
      })

      expect($('[data-testid="team-bar"]')).toHaveLength(0)
    })
  })

  describe('footer', () => {
    test('links Privacy, Cookies, Accessibility and Give feedback', () => {
      const $ = page()
      const links = $('.defra-footer__list a')
        .map((_, link) => [[$(link).text().trim(), $(link).attr('href')]])
        .get()

      expect(links).toEqual([
        ['Privacy', 'https://www.gov.uk/help/privacy-notice'],
        ['Cookies', 'https://www.gov.uk/help/cookies'],
        [
          'Accessibility statement',
          'https://www.gov.uk/help/accessibility-statement'
        ],
        ['Give feedback', `mailto:${supportEmail}`]
      ])
    })

    test('says who maintains it, with the team mailbox linked', () => {
      const $ = page()
      const $line = $('.defra-footer p.govuk-body').first()

      expect(text($line)).toBe(
        'Maintained by the AI Capability and Enablement team. ' +
          `Email ${supportEmail}`
      )
      expect($line.find('a').attr('href')).toBe(`mailto:${supportEmail}`)
    })

    test('keeps the Open Government Licence line', () => {
      const $ = page()

      expect($('.defra-footer a[rel="license"]').text()).toBe(
        'Open Government Licence v3.0'
      )
    })
  })
})
