---
description: 'Use when writing or updating Vitest test files (*.test.js) in this repo — controllers, plugins, helpers, or Nunjucks component templates. Covers placement under `tests/`, naming, and Hapi server test setup conventions.'
applyTo: '**/*.test.js'
---

# Testing Conventions

- Placement, naming, restoring state and Vitest globals follow the AICE `javascript-testing-standards` skill in ai-platform-agents; this file adds only this repo's setup below.
- For route/controller tests, boot a real Hapi server via `createServer()` from `server/server.js` (a relative import), `initialize()` it in `beforeAll`, and `stop({ timeout: 0 })` in `afterAll`, then assert on `server.inject(...)` responses. See [tests/integration/server/routes/home/controller.test.js](../../tests/integration/server/routes/home/controller.test.js).
- Use `statusCodes` from `src/server/common/constants/status-codes.js` instead of magic numbers for HTTP status assertions.
- For Nunjucks component templates, render via the shared helper in [tests/fixtures/component-helpers.js](../../tests/fixtures/component-helpers.js) rather than calling `nunjucks` directly.
- Run the full suite with `npm test` (sets `AWS_EMF_ENVIRONMENT=Local TZ=UTC`); use `npm run test:watch` while iterating.
- The `npm test` script's env vars use Unix syntax and fail in PowerShell — on Windows run `$env:AWS_EMF_ENVIRONMENT='Local'; $env:TZ='UTC'; npx vitest run --coverage` instead.
- Multi-step form journeys drive a real Hapi server via `server.inject` plus a manual cookie jar — see `tests/fixtures/oidc-session-helpers.js` (`signInViaOidc`, `mergeCookies`, `cookieHeader`) and `tests/integration/server/routes/connect/controller.test.js` for the pattern. `vi.mock` the `openid-client` package and `src/server/common/helpers/oidc-client.js` per test file (Vitest hoists mocks per file, so every file needs its own mock block).
- Code that calls Entra ID (`oidc-client.js`, `access-token.js`) is tested with the real `openid-client` and the real CDP Web Identity provider, intercepting the network with `nock` through `tests/fixtures/entra-network.js` (discovery, token endpoint and AWS STS answers); do not `vi.mock('openid-client')` there (AICE testing standards 2.4.1 and 2.4.2). Route tests that only need a signed-in person keep the per-file `openid-client` mock above.
- Divergence from AICE testing standard 2.4.1 (intercept HTTP with `nock`): `apiClient(request)` calls are still stubbed with `vitest-fetch-mock`'s `fetchMock.mockResponseOnce(...)`, queued FIFO in the exact order the controller issues `fetch()` calls (N calls need N queued responses). Migrating them to `nock` is tracked in DEFRA/ai-platform-discovery-docs#117 item 8; do not add new `fetchMock` use where `nock` will do.
- `ApiError` (`api-client.js`) spreads the backend's full JSON error body onto the thrown error instance, not just `code`/`message`/`statusCode` — any extra field the backend attaches (e.g. `existingId` on a 409) is available directly on the caught error in controllers/tests.
