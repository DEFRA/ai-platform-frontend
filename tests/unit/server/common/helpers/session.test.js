import {
  getSessionUser,
  getSessionTokens,
  setSessionTokens,
  setSessionUser,
  isSessionPlatformAdmin,
  setSessionPlatformAdmin,
  clearSessionPlatformAdmin,
  getPendingAccess,
  setPendingAccess,
  clearPendingAccess,
  getPendingLimits,
  setPendingLimits,
  clearPendingLimits,
  getPendingPlatformDeploy,
  setPendingPlatformDeploy,
  clearPendingPlatformDeploy,
  getEnvironmentsTeam,
  setEnvironmentsTeam,
  getPendingClientSecret,
  setPendingClientSecret,
  clearPendingClientSecret,
  getPendingFederation,
  setPendingFederation,
  clearPendingFederation,
  getRequestedFederation,
  addRequestedFederation,
  getRequestedDeployments,
  setRequestedDeployments,
  resetSession,
  setIssuedCredential,
  takeIssuedCredential,
  takeIssuedCredentialIf,
  setIssuedClientSecret,
  takeIssuedClientSecret
} from '../../../../../src/server/common/helpers/session.js'

function mockRequest () {
  let store = {}

  return {
    yar: {
      get: (key) => store[key],
      set: (key, value) => {
        store[key] = value
      },
      clear: (key) => {
        delete store[key]
      },
      reset: () => {
        store = {}
      }
    }
  }
}

describe('session helpers', () => {
  test('keeps the limits a person has asked for until they are cleared', () => {
    const request = mockRequest()

    expect(getPendingLimits(request)).toBeUndefined()

    setPendingLimits(request, { key: 'k', tokensPerMinute: 2000 })
    expect(getPendingLimits(request)).toEqual({
      key: 'k',
      tokensPerMinute: 2000
    })

    clearPendingLimits(request)
    expect(getPendingLimits(request)).toBeUndefined()
  })

  test(
    'keeps the platform release a person has chosen, apart from the ' +
      'limits, until it is cleared',
    () => {
      const request = mockRequest()

      expect(getPendingPlatformDeploy(request)).toBeUndefined()

      setPendingLimits(request, { key: 'limits' })
      setPendingPlatformDeploy(request, {
        environment: 'infradev',
        release: 'v0.15.0',
        key: 'k'
      })
      expect(getPendingPlatformDeploy(request)).toEqual({
        environment: 'infradev',
        release: 'v0.15.0',
        key: 'k'
      })

      clearPendingPlatformDeploy(request)
      expect(getPendingPlatformDeploy(request)).toBeUndefined()
      expect(getPendingLimits(request)).toEqual({ key: 'limits' })
    }
  )

  test(
    'keeps an add of a client secret that is waiting to be answered ' +
      'until it is cleared',
    () => {
      const request = mockRequest()

      expect(getPendingClientSecret(request)).toBeUndefined()

      setPendingClientSecret(request, { slug: 'a', key: 'k' })
      expect(getPendingClientSecret(request)).toEqual({ slug: 'a', key: 'k' })

      clearPendingClientSecret(request)
      expect(getPendingClientSecret(request)).toBeUndefined()
    }
  )

  test('remembers the team whose environments a person last looked at', () => {
    const request = mockRequest()

    expect(getEnvironmentsTeam(request)).toBeUndefined()

    setEnvironmentsTeam(request, 'coastal-team')
    expect(getEnvironmentsTeam(request)).toBe('coastal-team')
  })

  test(
    'keeps the application a person ' + 'is federating until it is cleared',
    () => {
      const request = mockRequest()

      expect(getPendingFederation(request)).toBeUndefined()

      setPendingFederation(request, { key: 'k', host: 'cdp' })
      expect(getPendingFederation(request)).toEqual({ key: 'k', host: 'cdp' })

      clearPendingFederation(request)
      expect(getPendingFederation(request)).toBeUndefined()
    }
  )

  test(
    'remembers each application just federated by its own id, for the ' +
      'page that follows it, and the latest few only',
    () => {
      const request = mockRequest()

      expect(getRequestedFederation(request, 'a')).toBeUndefined()

      addRequestedFederation(request, 'a', { name: 'flood-api' })
      addRequestedFederation(request, 'b', { name: 'flood-worker' })

      expect(getRequestedFederation(request, 'a')).toEqual({
        name: 'flood-api'
      })
      expect(getRequestedFederation(request, 'b')).toEqual({
        name: 'flood-worker'
      })

      for (const id of ['c', 'd', 'e', 'f']) {
        addRequestedFederation(request, id, { name: id })
      }

      expect(getRequestedFederation(request, 'a')).toBeUndefined()
      expect(getRequestedFederation(request, 'f')).toEqual({ name: 'f' })
    }
  )

  test(
    'keeps the tokens in the session, and reading them on a request ' +
      'with no session store is safe',
    () => {
      const request = mockRequest()

      expect(getSessionTokens(request)).toBeUndefined()

      setSessionTokens(request, { accessToken: 'a', refreshToken: 'r' })
      expect(getSessionTokens(request)).toEqual({
        accessToken: 'a',
        refreshToken: 'r'
      })

      expect(getSessionTokens({})).toBeUndefined()
      expect(
        getSessionTokens({
          yar: {
            get: () => {
              throw new Error('no session store')
            }
          }
        })
      ).toBeUndefined()
    }
  )

  test('ends the tokens with the session', () => {
    const request = mockRequest()
    setSessionTokens(request, { accessToken: 'a' })

    resetSession(request)

    expect(getSessionTokens(request)).toBeUndefined()
  })

  test('sets and gets the session user', () => {
    const request = mockRequest()

    expect(getSessionUser(request)).toBeUndefined()

    setSessionUser(request, { id: 'user-1' })
    expect(getSessionUser(request)).toEqual({ id: 'user-1' })
  })

  test(
    'keeps whether the person is a Platform Admin, false until the ' +
      'backend says so, and clears it',
    () => {
      const request = mockRequest()

      expect(isSessionPlatformAdmin(request)).toBe(false)

      setSessionPlatformAdmin(request, true)
      expect(isSessionPlatformAdmin(request)).toBe(true)

      clearSessionPlatformAdmin(request)
      expect(isSessionPlatformAdmin(request)).toBe(false)
    }
  )

  test('keeps only an answer of true as a Platform Admin', () => {
    const request = mockRequest()

    for (const answer of [undefined, null, 'true', 1, false]) {
      setSessionPlatformAdmin(request, answer)
      expect(isSessionPlatformAdmin(request)).toBe(false)
    }
  })

  test(
    'reads whether the person is a Platform Admin safely on a request ' +
      'with no session store',
    () => {
      expect(isSessionPlatformAdmin({})).toBe(false)
      expect(
        isSessionPlatformAdmin({
          yar: {
            get: () => {
              throw new Error('no session store')
            }
          }
        })
      ).toBe(false)
    }
  )

  test('sets, gets and clears pending access', () => {
    const request = mockRequest()

    setPendingAccess(request, { provider: 'openai' })
    expect(getPendingAccess(request)).toEqual({ provider: 'openai' })

    clearPendingAccess(request)
    expect(getPendingAccess(request)).toBeUndefined()
  })

  test('sets and gets the deployments a team request made', () => {
    const request = mockRequest()

    setRequestedDeployments(request, { teamSlug: 't1', ids: ['a', 'b'] })
    expect(getRequestedDeployments(request)).toEqual({
      teamSlug: 't1',
      ids: ['a', 'b']
    })
  })

  test('resetSession drops everything a person left in the session', () => {
    const request = mockRequest()

    setSessionUser(request, { id: 'user-1' })
    setPendingAccess(request, { teamId: 't1' })
    setRequestedDeployments(request, { teamId: 't1', ids: ['a'] })
    setIssuedCredential(request, { secret: 'mock_secret' })

    resetSession(request)

    expect(getSessionUser(request)).toBeUndefined()
    expect(getPendingAccess(request)).toBeUndefined()
    expect(getRequestedDeployments(request)).toBeUndefined()
    expect(takeIssuedCredential(request)).toBeUndefined()
  })

  test('takeIssuedCredential returns and clears the credential', () => {
    const request = mockRequest()

    setIssuedCredential(request, { secret: 'mock_secret' })
    expect(takeIssuedCredential(request)).toEqual({ secret: 'mock_secret' })
    expect(takeIssuedCredential(request)).toBeUndefined()
  })

  test(
    'holds each client secret under its credential, apart from a personal ' +
      'key, and gives each up once',
    () => {
      const request = mockRequest()

      setIssuedCredential(request, { secret: 'personal', credentialId: 'p' })
      setIssuedClientSecret(request, 'a', { secret: 'one', credentialId: 'a' })
      setIssuedClientSecret(request, 'b', { secret: 'two', credentialId: 'b' })

      expect(takeIssuedClientSecret(request, 'c')).toBeUndefined()
      expect(takeIssuedClientSecret(request, 'a')).toEqual({
        secret: 'one',
        credentialId: 'a'
      })
      expect(takeIssuedClientSecret(request, 'a')).toBeUndefined()
      expect(takeIssuedClientSecret(request, 'b')).toEqual({
        secret: 'two',
        credentialId: 'b'
      })
      expect(takeIssuedCredential(request)).toEqual({
        secret: 'personal',
        credentialId: 'p'
      })
    }
  )

  test(
    'keeps only the latest few client secrets, a newer one replacing its own',
    () => {
      const request = mockRequest()

      for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) {
        setIssuedClientSecret(request, id, { secret: id })
      }

      setIssuedClientSecret(request, 'f', { secret: 'f2' })

      expect(takeIssuedClientSecret(request, 'a')).toBeUndefined()
      expect(takeIssuedClientSecret(request, 'b')).toEqual({ secret: 'b' })
      expect(takeIssuedClientSecret(request, 'f')).toEqual({ secret: 'f2' })
    }
  )

  test('drops client secrets with the rest of the session', () => {
    const request = mockRequest()

    setIssuedClientSecret(request, 'a', { secret: 'one' })
    resetSession(request)

    expect(takeIssuedClientSecret(request, 'a')).toBeUndefined()
  })

  test(
    'takeIssuedCredentialIf returns and clears only a result that ' + 'matches',
    () => {
      const request = mockRequest()

      setIssuedCredential(request, { secret: 'mock_secret', credentialId: 'a' })

      expect(
        takeIssuedCredentialIf(
          request,
          ({ credentialId }) => credentialId === 'b'
        )
      ).toBeUndefined()
      // The result for another page is still there for its own.
      expect(
        takeIssuedCredentialIf(
          request,
          ({ credentialId }) => credentialId === 'a'
        )
      ).toEqual({ secret: 'mock_secret', credentialId: 'a' })
      expect(takeIssuedCredentialIf(request, () => true)).toBeUndefined()
    }
  )
})
