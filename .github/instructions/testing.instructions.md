---
description: 'Use when writing or updating Vitest test files (*.test.js) in this repo — controllers, plugins, helpers, or Nunjucks component templates. Covers placement under `tests/`, naming, and Hapi server test setup conventions.'
applyTo: '**/*.test.js'
---

# Testing Conventions

- Put every test under `tests/`, never beside the source: `tests/unit/` for a test that imports a module and calls it, `tests/integration/` for a test that drives an entry point (route, page, plugin, anything using `server.inject`), both mirroring `src/`; shared helpers, fakes and setup files go in `tests/fixtures/`.
- Name tests after what a person or caller can observe, in the present tense and without "should" (`describe('expiring credentials')`, `test('provides the expected context')`). Never name the outer `describe` after a function with a `#` prefix, and never start a title with "Should".
- Put back every piece of state a test changes: use `vi.stubEnv('NAME', 'value')` with `vi.unstubAllEnvs()` in `afterEach`/`afterAll` (never assign to `process.env`), read a `config` value with `config.get` before changing it with `config.set` and set it back in `afterEach`/`afterAll`, call `vi.useRealTimers()` after `vi.useFakeTimers()`, and `vi.unstubAllGlobals()` or `vi.restoreAllMocks()` after stubbing a global or spying.
- Use Vitest globals directly (`describe`, `test`, `expect`, `beforeAll`, `afterAll`) — no need to import them.
- For route/controller tests, boot a real Hapi server via `createServer()` from `server/server.js` (a relative import), `initialize()` it in `beforeAll`, and `stop({ timeout: 0 })` in `afterAll`, then assert on `server.inject(...)` responses. See [tests/integration/server/routes/home/controller.test.js](../../tests/integration/server/routes/home/controller.test.js).
- Use `statusCodes` from `src/server/common/constants/status-codes.js` instead of magic numbers for HTTP status assertions.
- For Nunjucks component templates, render via the shared helper in [tests/fixtures/component-helpers.js](../../tests/fixtures/component-helpers.js) rather than calling `nunjucks` directly.
- Run the full suite with `npm test` (sets `AWS_EMF_ENVIRONMENT=Local TZ=UTC`); use `npm run test:watch` while iterating.
- The `npm test` script's env vars use Unix syntax and fail in PowerShell — on Windows run `$env:AWS_EMF_ENVIRONMENT='Local'; $env:TZ='UTC'; npx vitest run --coverage` instead.
- Multi-step form journeys drive a real Hapi server via `server.inject` plus a manual cookie jar — see `tests/fixtures/oidc-session-helpers.js` (`signInViaOidc`, `mergeCookies`, `cookieHeader`) and `tests/integration/server/routes/connect/controller.test.js` for the pattern. `vi.mock` the `openid-client` package and `src/server/common/helpers/oidc-client.js` per test file (Vitest hoists mocks per file, so every file needs its own mock block).
- Code that calls Entra ID (`oidc-client.js`, `access-token.js`) is tested with the real `openid-client` and the real CDP Web Identity provider, intercepting the network with `nock` through `tests/fixtures/entra-network.js` (discovery, token endpoint and AWS STS answers); do not `vi.mock('openid-client')` there (AICE testing standards 2.4.1 and 2.4.2). Route tests that only need a signed-in person keep the per-file `openid-client` mock above.
- `apiClient(request)` calls are mocked with `vitest-fetch-mock`'s `fetchMock.mockResponseOnce(...)`, queued FIFO in the exact order the controller issues `fetch()` calls — a controller making N parallel/sequential API calls needs N queued responses, in that order.
- `ApiError` (`api-client.js`) spreads the backend's full JSON error body onto the thrown error instance, not just `code`/`message`/`statusCode` — any extra field the backend attaches (e.g. `existingId` on a 409) is available directly on the caught error in controllers/tests.
- Follow the Defra AICE team's [testing standards](https://github.com/DEFRA/aice-team/blob/main/style-guides/javascript-testing.md) for anything this file doesn't already cover.
