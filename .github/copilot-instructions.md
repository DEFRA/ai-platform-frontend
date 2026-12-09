# Project Guidelines

CDP (Core Delivery Platform) Node.js frontend template — Hapi server + Nunjucks views + GOV.UK Frontend, built/bundled with Vite.

## Architecture

- `src/server/` — Hapi server, plugins, and routes. Each route lives in `src/server/routes/<name>/` with `index.js` (Hapi plugin registration), `controller.js`, `index.njk` (view); its tests live under `tests/` (see Conventions). Routes are registered in `src/server/plugins/router.js`.
- `src/server/common/` — shared server helpers, constants, templates/layouts, and reusable Nunjucks components (`common/components/<name>/{macro,template}.njk`).
- `src/config/` — `convict`-based app config (`config.js`) and Nunjucks context/filters/globals.
- `src/client/` — front-end assets: `javascripts/application.js`, SCSS in `stylesheets/` (GOV.UK Frontend based).
- Imports use relative paths with the `.js` extension (no `#/` alias), e.g. `import { statusCodes } from './common/constants/status-codes.js'`.

## Build and Test

- Install: `npm install`
- Dev server: `npm run dev`
- Tests: `npm test` (Vitest, Node env vars `AWS_EMF_ENVIRONMENT=Local TZ=UTC`); watch mode: `npm run test:watch`
- Lint: `npm run lint` (JS via ESLint/neostandard + SCSS via Stylelint with `stylelint-config-gds`); fix JavaScript style with `npm run lint:js:fix`
- Full pre-commit check: `npm run git:pre-commit-hook`

## Conventions

- All tests live under `tests/`, never beside the source. A test that imports a module and calls it goes in `tests/unit/`, mirroring `src/` exactly; a test that drives an entry point (a route, page, plugin or anything using `server.inject`) goes in `tests/integration/`, mirroring `src/`; shared helpers, fakes, fixtures and setup files go in `tests/fixtures/`. Tests use Vitest globals (`describe`/`test`/`expect`) — see [tests/integration/server/routes/home/controller.test.js](../tests/integration/server/routes/home/controller.test.js).
- New pages/routes follow the existing `home` route shape: plugin `index.js` + `controller.js` + `index.njk`, registered in [src/server/plugins/router.js](../src/server/plugins/router.js).
- Reusable view components go in `src/server/common/components/<name>/` with a `macro.njk`, `template.njk`, and a `tests/unit/server/common/components/<name>/template.test.js` using the helpers in [tests/fixtures/component-helpers.js](../tests/fixtures/component-helpers.js).
- Use ES modules (`type: module`) with relative imports that include the `.js` extension; there is no `#/` import alias. `npm run lint:js:fix` keeps the imports in order.
- Formatting/linting are enforced by ESLint (neostandard, style rules on) and Stylelint; there is no Prettier — don't hand-fix style issues that `npm run lint:js:fix` already covers.
- Keep JavaScript lines within 80 characters (`@stylistic/max-len`, URLs excepted); wrap long strings, comments and signatures rather than suppressing the rule. Name tests after observable behaviour and restore any state a test changes — see [testing.instructions.md](instructions/testing.instructions.md).

## Design and content standards

- **AICE skills (one shared copy)**: the Defra AICE JavaScript skills — `javascript-design-language`, `javascript-style-guide`, `javascript-testing-standards` and `javascript-review-standards` — live in the [ai-platform-agents skills folder](https://github.com/DEFRA/ai-platform-agents/tree/main/.github/skills) and come from [DEFRA/aice-team](https://github.com/DEFRA/aice-team). This repo holds no copy; only the repo-specific `new-route` skill stays under `.github/skills/`. Read them there rather than re-deriving their rules from memory.
- **Keeping AICE skills current**: refresh them in `ai-platform-agents`, not here.
- **Look and feel**: build on GOV.UK Frontend, then layer Defra branding on top per the [javascript-design-language skill](https://github.com/DEFRA/ai-platform-agents/tree/main/.github/skills/javascript-design-language) (the authoritative, specific source — the general [Defra design guidance](https://digital.defra.gov.uk/design/branding) is the fallback for anything not covered there). Two brand greens, not one: `$defra-green` (`#008531`) for backgrounds — nav bar, hero, breadcrumb bar, footer border — and `$defra-green-aa` (`#00a33b`) for text/links on green (the service name link), since the primary green fails WCAG AA contrast for normal text on white. Body links stay GOV.UK blue (`#1d70b8`) always, never green. Defra header/logo/footer in place of the GOV.UK crown/header/footer; Helvetica/Arial font stacks rather than GOV.UK's "New Transport" font, since this service is not hosted on a `gov.uk` domain. Component classes: `.govuk-*` used as-is (never overridden directly), `.defra-*` for shared brand components (header, footer, nav, hero, tiles), `.app-*` for feature-specific ones.
- **Words**: follow the [Defra content style guide](https://digital.defra.gov.uk/content/defra-style-guide) for Defra-specific terms (it explicitly defers to the [GOV.UK style guide A to Z](https://www.gov.uk/guidance/style-guide/a-to-z) for everything else) — plain English, "people" rather than "users", sentence case for "Defra" (never "DEFRA").
- **Accessibility**: all HTML must meet WCAG 2.2 Level AA — every interactive element keyboard accessible, every image has alt text, every form field has a label. GOV.UK Design System components/patterns satisfy this out of the box; don't hand-roll a replacement for one.
- **AICE engineering standards**: this codebase must follow the AICE `javascript-style-guide`, `javascript-testing-standards` and `javascript-review-standards` skills (linked above), in addition to this repo's own conventions above. Key points: ES modules with named exports only (no default exports), declared without `export` and listed in a single `export { ... }` block at the bottom of the file, one name per line, function declarations over arrow functions except for callbacks, exact-pinned dependency versions, and `vi.mock()`/`nock` only for modules or network calls this repo owns. Where this file is silent, the AICE guides are the default.

## Code Quality and Design Principles

- Apply SOLID principles pragmatically to JS modules (not just classes):
  - **Single responsibility**: a controller handles one route's request/response mapping; a helper (`api-client.js`, `session.js`, `require-sign-in.js`) does one job. Don't fold business logic, API calls and view-model shaping into one function.
  - **Open/closed**: extend behaviour by adding new routes/helpers/components rather than editing shared helpers to special-case a new page.
  - **Liskov substitution**: anything implementing a shared shape (e.g. a controller's `{ get, post }` handlers) must be usable wherever that shape is expected, with no surprising side effects.
  - **Interface segregation**: keep helper modules focused and export only what callers need — don't force callers to depend on unrelated functions in the same file.
  - **Dependency inversion**: routes/controllers depend on the `apiClient` abstraction for backend calls, never on `fetch` or hardcoded URLs directly, so the transport can change without touching route code.
- Backend calls always go through `api-client.js` and treat `ai-platform-backend-api` as a RESTful JSON API: use the correct HTTP method for the operation (`GET` for reads, `POST` for creates/actions), send/receive JSON bodies, and map non-2xx responses via the API's `code` field rather than parsing messages.

## Naming conventions

- **Route directories and JS files**: `kebab-case` (e.g. `src/server/routes/sign-in/`, `oidc-client.js`, `session-cache.js`) — not camelCase.
- **Routes (URL paths)**: lowercase with hyphens (e.g. `/sign-in`, `/sign-out`).
- **Environment variables**: `UPPER_SNAKE_CASE` (e.g. `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`).
- **Config keys**: `lowerCamelCase`, read via `config.get('session.cookie.secure')` style dotted paths — never `process.env` directly outside `src/config/config.js`.
- **CSS classes**: `.govuk-*` used as-is, `.defra-*` for shared brand components, `.app-*` for feature-specific ones (see Design and content standards below).
- **Test files**: `<name>.test.js` under `tests/unit/` or `tests/integration/`, mirroring `src/`.

## Branching and version control

- `main` is always shippable — it must build, pass all tests, and be deployable at any time.
- All work happens on branches, never directly on `main`. Follow trunk-based development with short-lived feature branches and pull requests.
- Branch naming: `<type>/<brief-description>` (`feature/`, `fix/`, `docs/`, `refactor/`, `test/`, `chore/`).
- Commit messages use conventional format: `type: short description` (`feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`).
- Open a pull request and get it reviewed before merging to `main`.

## Quality gates

CI (`.github/workflows/check-pull-request.yml`) currently runs on every PR: `npm run security-audit`, `npm ci`, `npm run build:frontend`, `npm run lint`, `npm test` (coverage), and a Docker image build test. All of these must pass before merging.

- SonarCloud scan is active in `check-pull-request.yml`, `publish.yml` and `publish-hotfix.yml` (`GITHUB_TOKEN` and `SONAR_TOKEN` secrets configured).
- Follow the Defra tiered coverage targets as the aspiration for any code you touch: ≥90% global, ≥95% for core business logic, 100% for error handling and security-critical paths — and never let coverage decrease from the current baseline.
- At least one approving code review from another developer before merging.

## Allowed / discouraged dependencies

This repo already complies with Defra's dependency guidance — keep it that way when adding new packages:

- Hapi, not Express/Fastify/Koa.
- Standalone `joi`, not the deprecated `@hapi/joi`.
- Native `fetch`/`undici`, not `request` or `axios`.
- `neostandard` with its style rules on, not bare `eslint`/`prettier`/`standard` configs; there is no Prettier.
- No TypeScript without an approved exception — vanilla JS with JSDoc.
- No `lodash` or `moment` — use native JS methods and `date-fns` (already a dependency) instead.
- No frontend JavaScript frameworks (React, Vue, Angular) — server-rendered Nunjucks only, progressive enhancement via `src/client/javascripts/application.js`.
- New dependencies must be widely used, actively maintained, and compatible with the current Node.js LTS.

## Security

- Follow OWASP Secure Coding Practices.
- Never log, persist, or expose PII (names, addresses, emails, phone numbers) or secrets — logging is structured JSON via `hapi-pino` + `@elastic/ecs-pino-format`, and this rule applies to every log line, including error/debug levels.
- Validate and sanitise all user input with `joi`.
- CSP is enforced via Blankie ([content-security-policy.js](../src/server/plugins/content-security-policy.js)) — no `unsafe-inline`/`unsafe-eval`; extend the allow-lists there rather than relaxing the policy globally.
- CSRF protection is enforced via `@hapi/crumb` on state-changing routes.
- Session cookies ([session-cache.js](../src/server/plugins/session-cache.js)) use `@hapi/yar` with `isSecure` from config and `isSameSite: 'Lax'` — don't loosen these without understanding the OIDC redirect flow that requires `Lax`.
- Sign-in is Entra ID (Azure AD) via `openid-client` ([oidc-client.js](../src/server/common/helpers/oidc-client.js), [auth/controller.js](../src/server/routes/auth/controller.js)) — do not build a bespoke sign-in flow or add another identity provider without a documented decision.
- Only use approved MCP servers (see [Defra MCP guidance](https://defra.github.io/defra-ai-sdlc/pages/appendix/defra-mcp-guidance/)) — do not enable community or self-built MCP servers.

## Documentation

- Write JSDoc comments for exported functions.
- Keep the README up to date with setup, run, and environment variable changes.
- Keep every `.md` file you create or edit (plans, READMEs, instructions, notes) short, accurate and consolidated: no padding, no repeated detail, no long history. Link to the authoritative source instead of copying it, and update an existing section rather than appending a new one. Explain at length in chat if useful; the documents stay concise.
- Document breaking changes in PR descriptions.

## How Copilot should respond

- Follow conventions already in the codebase — check existing patterns first.
- Prefer modifying existing files over creating new ones when the change fits naturally.
- Provide minimal diffs touching only the necessary files; do not refactor unrelated code.
- The site is not live: build to the current design only, treating the `ai-platform-discovery-docs` design as authoritative. Never add legacy support, backwards-compatible fallbacks or old-and-new code paths; remove superseded code outright. Ask if unsure.
- Always include or update tests for changed behaviour.
- Before every commit or pull request, run `npm run lint:js:fix`, then confirm `npm run lint` and `npm test` pass. Never skip the hook with `--no-verify`. `.gitattributes` and `core.autocrlf=input` keep Windows checkouts LF so a local lint matches CI.
- For any form or reusable UI pattern, propose or extend a Nunjucks macro/component using GOV.UK components.
- After implementing any plan or feature, update `docs/plans/implemented/implemented-features.md` and then check `ai-platform-discovery-docs` `build-stories.md#status` for built state that is missing or stale, adding it in a separate pull request there. Follow [implemented-features.instructions.md](instructions/implemented-features.instructions.md); do not wait to be asked.
- Whenever a plan under `docs/plans/` changes state, keep the layout in sync in the same change: built work lives in `docs/plans/implemented/` (one numbered file per category) and everything not built in the single file `docs/plans/remaining.md`; move an item across when it is built, update the tables in `docs/plans/README.md` and `docs/plans/implemented/implemented-features.md`, and repoint every link. Follow [route-plans.instructions.md](instructions/route-plans.instructions.md#whenever-you-touch-a-plan-keep-the-folders-and-the-readme-in-sync); do not wait to be asked.
- `docs/plans/remaining.md` and `ai-platform-discovery-docs` `build-stories.md#status` mirror each other. Every story not fully built in `build-stories.md` has a row in `remaining.md`'s "At a glance" table, and so does each unbuilt part of a built story; a row states the same as the status (the story's state, or the state of the part it names). Whenever `build-stories.md` is updated you update that table in the same change (a separate pull request in discovery-docs is fine, but do both). Whenever work in `remaining.md` that relates to a story is done, move it to `implemented/` and update `build-stories.md#status` (a separate pull request in discovery-docs), per the bullets above.
- Keep solutions DRY: before adding new utilities, search `src/server/common/` and existing routes for similar code.
- Any bug fix — from a code review comment, a deployed defect, or a failing test — must ship with a regression test (unit, integration, or journey, whichever fits) that fails without the fix and passes with it; a fix with no new/updated test is incomplete, not just unpolished.
- After opening a pull request, request Copilot review (`gh pr edit <n> --add-reviewer "@copilot"`), fix every comment and resolve every thread, then request a human reviewer; Copilot never replaces the required approval. Follow [pull-requests.instructions.md](instructions/pull-requests.instructions.md); do not wait to be asked.
- If a request conflicts with these instructions, or would use a discouraged library, skip tests, hardcode a secret, or break a quality gate — flag it explicitly and do not proceed silently.

## Licence

All code is published under the [Open Government Licence v3](../LICENCE) unless an exception is approved.
