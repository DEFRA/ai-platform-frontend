import {
  applicationUrl,
  connectDoneUrl,
  connectProgressUrl,
  connectUrl
} from '../../../../../src/server/routes/environments/federation-urls.js'

const TEAM = 'flood-risk-team'
const ID = '3f2c1b7e-5d1a-4c7e-9a52-0d7c6b8e4f10'

describe('the connect URL', () => {
  test('is the first question, in the environment’s slug, by default', () => {
    expect(connectUrl(TEAM, 'infradev')).toBe(
      `/teams/${TEAM}/environments/development/connect`
    )
  })

  test.each([
    ['dev', 'development'],
    ['qa', 'test'],
    ['preprod', 'pre-production'],
    ['prod', 'production']
  ])('names the %s environment by its slug %s', (code, slug) => {
    expect(connectUrl(TEAM, code)).toBe(
      `/teams/${TEAM}/environments/${slug}/connect`
    )
  })

  test('names a step', () => {
    expect(connectUrl(TEAM, 'qa', 'service')).toBe(
      `/teams/${TEAM}/environments/test/connect/service`
    )
  })

  test('carries a return to check answers', () => {
    expect(connectUrl(TEAM, 'infradev', 'name', { change: true })).toBe(
      `/teams/${TEAM}/environments/development/connect/name?change=check`
    )
  })

  test('carries the id of a request', () => {
    expect(connectUrl(TEAM, 'infradev', 'done', { id: ID })).toBe(
      `/teams/${TEAM}/environments/development/connect/done?id=${ID}`
    )
  })

  test('carries a return to check answers and an id together', () => {
    expect(
      connectUrl(TEAM, 'infradev', 'done', { change: true, id: ID })
    ).toBe(
      `/teams/${TEAM}/environments/development/connect/done` +
        `?change=check&id=${ID}`
    )
  })

  test('encodes the team', () => {
    expect(connectUrl('a b', 'infradev')).toBe(
      '/teams/a%20b/environments/development/connect'
    )
  })

  test('does not carry the environment in the query', () => {
    expect(connectUrl(TEAM, 'qa', 'service')).not.toContain('?environment=')
  })
})

describe('the connect progress URL', () => {
  test('is the address of the page that follows one request, by id', () => {
    expect(connectProgressUrl(TEAM, 'infradev', ID)).toBe(
      `/teams/${TEAM}/environments/development/connect/progress/${ID}`
    )
  })

  test('encodes the id', () => {
    expect(connectProgressUrl(TEAM, 'qa', 'a b/c')).toBe(
      `/teams/${TEAM}/environments/test/connect/progress/a%20b%2Fc`
    )
  })
})

describe('the connect done URL', () => {
  test('is the page that says an application is connected, by id', () => {
    expect(connectDoneUrl(TEAM, 'qa', ID)).toBe(
      `/teams/${TEAM}/environments/test/connect/done?id=${ID}`
    )
  })

  test('encodes the id in the query', () => {
    expect(connectDoneUrl(TEAM, 'qa', 'a b&c')).toBe(
      `/teams/${TEAM}/environments/test/connect/done?id=a+b%26c`
    )
  })
})

describe('the application URL', () => {
  test('puts Change in the environment’s own address, by its slug', () => {
    expect(applicationUrl(TEAM, 'infradev', 'app 1', 'change')).toBe(
      `/teams/${TEAM}/environments/development/applications/app%201/change`
    )
  })

  test('puts Remove in the environment’s own address too', () => {
    expect(applicationUrl(TEAM, 'infradev', 'app 1', 'remove')).toBe(
      `/teams/${TEAM}/environments/development/applications/app%201/remove`
    )
  })
})
