import { renderComponent } from '../../../../../fixtures/component-helpers.js'

const activeCredential = {
  _id: 'cred-1',
  status: 'active',
  renewalsRemaining: 3
}

const revokedCredential = {
  _id: 'cred-2',
  status: 'revoked',
  renewalsRemaining: 0
}

describe('Credential actions component', () => {
  test('always renders a View link', () => {
    const $actions = renderComponent('credential-actions', {
      credential: activeCredential,
      showRenewRevoke: false
    })
    const $view = $actions('[data-testid="credential-action-view"]')

    expect($view).toHaveLength(1)
    expect($view.attr('href')).toBe('/manage/credentials/cred-1')
    expect($view.hasClass('govuk-link')).toBe(true)
    expect($view.hasClass('govuk-button')).toBe(false)
  })

  test('does not render Renew or Revoke when showRenewRevoke is false', () => {
    const $actions = renderComponent('credential-actions', {
      credential: activeCredential,
      showRenewRevoke: false
    })

    expect($actions('[data-testid="credential-action-renew"]')).toHaveLength(0)
    expect($actions('[data-testid="credential-action-revoke"]')).toHaveLength(0)
  })

  test(
    'renders Renew as a link-styled button and Revoke as a link for an ' +
      'active credential when showRenewRevoke is true',
    () => {
      const $actions = renderComponent('credential-actions', {
        credential: activeCredential,
        showRenewRevoke: true,
        crumb: 'crumb-token'
      })
      const $renew = $actions('[data-testid="credential-action-renew"]')
      const $revoke = $actions('[data-testid="credential-action-revoke"]')

      expect($renew.hasClass('app-link-button')).toBe(true)
      expect($renew.hasClass('govuk-button')).toBe(false)
      expect($actions('input[name="crumb"]').val()).toBe('crumb-token')
      expect($revoke.attr('href')).toBe('/manage/credentials/cred-1/revoke')
      expect($revoke.hasClass('govuk-link')).toBe(true)
      expect($revoke.hasClass('govuk-button')).toBe(false)
    }
  )

  test('does not render Renew when there are no renewals remaining', () => {
    const $actions = renderComponent('credential-actions', {
      credential: { ...activeCredential, renewalsRemaining: 0 },
      showRenewRevoke: true
    })

    expect($actions('[data-testid="credential-action-renew"]')).toHaveLength(0)
  })

  test('does not render Renew or Revoke for a revoked credential', () => {
    const $actions = renderComponent('credential-actions', {
      credential: revokedCredential,
      showRenewRevoke: true
    })

    expect($actions('[data-testid="credential-action-renew"]')).toHaveLength(0)
    expect($actions('[data-testid="credential-action-revoke"]')).toHaveLength(0)
  })

  test(
    'never renders a Rotate link, because a team client secret is ' +
      'rotated from the team’s page',
    () => {
      const $actions = renderComponent('credential-actions', {
        credential: activeCredential,
        showRenewRevoke: true
      })

      expect($actions('[data-testid="credential-action-rotate"]')).toHaveLength(
        0
      )
    }
  )
})
