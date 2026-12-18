# 07 Environments and deployments (B30), with the applications of B18

The section where a team sees what is deployed in each environment, deploys and changes it, and follows each change,
one team at a time. Designed 11 Nov 2026 (discovery-docs design F `#environments`, figures F2 to F4, choices J to P
accepted 12 Nov 2026) and built in frontend pull request P2 (#93, merged 13 Nov 2026), which depends on the backend's P1
(#77: team environment reads, operations, limits change). Deploy, remove and limits are real through GitOps in Infradev
once deployed. B18's applications, the Federate journey and connection details (design E `#team-credentials`, figures E6
and F4) were built in pull request P8 (#94, merged 13 Nov 2026), which depends on P2 and the backend's P6 (#78); they run
against the mocks (nothing is created in Entra while `entra.enabled` is false). The portal says "Create Passwordless
Credential" where the design says "Federate an application". The backend's client secret routes are merged (#79); the
frontend client secrets section (P9) and the review feedback of 16 Nov 2026 are built on a branch, not yet merged. Not
deployed to Infradev: G3 is not approved.

| Feature                                                                                                              | Built       |
| -------------------------------------------------------------------------------------------------------------------- | ----------- |
| Service navigation: Home, Model catalogue, Personal access, Teams, Environments, Help                                | 16 Nov 2026 |
| Team environments under `/teams/{team}/environments`, by slug; old addresses redirect; team bar and team menu (C1a)  | 17 Dec 2026 (on a branch) |
| Add a model and connect an application as question journeys in the environment's address, with Get started (C1b)     | 17 Dec 2026 (on a branch) |
| Home, Your teams, Overview, Environments list, an environment's page, Members and Details redesigned (C1c)           | 18 Dec 2026 (on a branch) |
| `/environments` opens the team's overview; a team selector that switches on choosing (`?team=`)                      | 16 Nov 2026 |
| Progress runs across the page from tablet width; each operation in its own panel                                     | 16 Nov 2026 |
| Section and environment cards collapse (native details); state kept across refreshes                                 | 16 Nov 2026 |
| Federate journey asks environments first (originating one ticked), then the application                              | 16 Nov 2026 |
| Client secrets section: add (shown once, with an optional short name), view, rotate, revoke; "Using a client secret" | 16 Nov 2026 |
| Deploy a model carrying the team and environment; set up another environment                                         | 12 Nov 2026 |
| Admin changes limits within the catalogue's bounds (question, check, one change)                                     | 12 Nov 2026 |
| Changes in progress and recent changes with steps, times, failure reason, run link                                   | 12 Nov 2026 |
| Teams page: Overview tab replaces Models, redirects from the old addresses                                           | 12 Nov 2026 |
| Applications on an environment's page: tags, used of 20, Change and Remove for an Admin                              | 12 Nov 2026 |
| Federate journey: where, CDP name or Azure ID and name, environments, check, progress                                | 12 Nov 2026 |
| Connection details with Copy, the placeholder notice, "Using a passwordless credential"                              | 12 Nov 2026 |
| Set-up offers the CDP services federated before; the request's ready page recommends one                             | 12 Nov 2026 |

## Pages and addresses

| Address                                               | What it is                                                                                                                                                       |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/teams/{team}/environments`                          | The Environments list (C1c), under the team's bar and menu: a table of each available environment (linked), its models and its ways to connect ("2 client secrets, 1 connected application"), and in grey the environments not available yet. |
| `/teams/{team}/environments/{env}`                    | One environment, by slug (`development`, `test`, `pre-production`, `production`), as five sections (C1c): Models, Client secrets, Connected applications, Limits, Connection details, with a banner when a change is in progress. An unknown or unavailable slug is Page not found. |
| `.../{env}/limits` and `/check`                       | An Admin's question page and check answers; a Member gets 403.                                                                                                   |
| `.../{env}/set-up`                                    | Set up another environment from the models ready in the first (`/teams/{slug}/{name}` redirects here, 301).                                                      |
| `.../set-up/applications`                             | Which CDP services federated in the first environment this one should trust (choice B), each ticked; asked only when there are some; the check lists the answer. |
| `/environments`, `/environments/{team}`, `/environments/{team}/{env}`, `.../limits`, `.../limits/check`, `.../set-up`, `.../set-up/applications` | The old addresses, kept for one release: each GET redirects, 301, keeping its query (`/environments` goes to `/teams`; the environment is named by its registry code, so `infradev` and `dev` both go to `development`). The old POSTs are gone. |
| `.../{env}/connect`                                   | Connect an application (C1b): where it runs (radios), then, only when the platform offers teams more than one environment, which environments (`.../connect/environments`).    |
| `.../connect/service`, `/principal-id`, `/name`       | The CDP service, or Azure: the managed identity's principal ID, then a name. `/check` confirms, after a dry run of the named application in each environment.    |
| `.../client-secrets/add` and `/added`                 | An Admin's confirmation (where secrets are allowed and below three), then the secret shown once (`no-store`).                                                    |
| `.../connect/progress/{id}`, `.../connect/done?id=`   | A step list for each environment, in a polite live region (`?fragment=status`); once every environment is ready, "{application} is connected" with links to an example call and the environment. |
| `.../{env}/applications/{id}/change`                  | An Admin's Change (under the team's address since C1b): asks the same questions again from the application's values, then the check; no environments question.   |
| `/environments/{team}/{env}/applications/{id}/remove` | An Admin's Remove, after a warning (new tokens stop, existing ones work until they expire); the application shows Removing.                                      |
| `/environments/{team}/federate...` and `.../applications/{id}/change` | The old connect and Change addresses, kept for one release: each GET redirects, 301, keeping its query; `?environment={code}` becomes the environment in the address (none: the first one the team has). The old POSTs are gone. |
| `.../{env}/add-model`, `/details`, `/check`           | Add a model (C1b): which models (only those the environment does not have; "{Environment} already has {models}."), what the team will use them for, check. The team and the environment are in the address. |
| `.../add-model/progress/{id}`, `/ready`, `/failed`    | Setting up a model in three steps, then "{model} is ready" with no client secret and a way on to connecting, or "{model} could not be set up" with no Try again. |
| `/connect/team/*`                                     | The old addresses of adding a model, kept for one release: each GET redirects, 301 (to `/start/team`, or to the environment's `add-model`); the old POSTs are gone. |

- The address carries the team; every read is for that team only and the backend answers 404 to a non-member (the body
  is the same as an unknown team's), so a person learns nothing about another team. An environment that is unknown or not
  in `TEAM_ENVIRONMENTS` is Page not found (404) before the backend is asked.
- **17 Dec 2026 (branch `feat/ui-c1a-team-routes`, to-be chunk C1a)**: the team's environments moved under the team:
  the list, an environment (by slug, `environmentSlug` and `environmentCodeFromSlug` in `environment-names.js`), its
  limits and its set-up. The backend is still called with the registry code. Client secrets, connecting an application
  and Usage stay under `/environments/{team}/{code}` (built with `environmentJourneyUrl`) until their own chunks move
  them. "Environments" left the top menu: it is in the team menu. The team selector on the overview went: the team is
  chosen on Your teams, and every team page has the team bar.
- **17 Dec 2026 (branch `feat/ui-c1b-add-model-connect`, to-be chunk C1b)**: adding a model and connecting an
  application moved into the environment's address (`.../{env}/add-model/*`, `.../{env}/connect/*`), with the team and
  the environment in the address, checked on every request (the session keeps only the answers). Get started (`/start`,
  `/start/team`) leads to them. The "Add a model" and "Connect an application" actions, and "Add to a team" on a model's
  page, point at them. While the platform offers teams one environment, connecting asks no question about environments, but still says
  at once when that environment cannot take an application. Connecting and the add-a-model pages show three steps. Words:
  "connected application", never "federate". Open: the backend still makes the team's client secret when a model turns
  active (`team-credential-ensure.js`). The add-a-model pages show none (D15), but the environment page lists it under
  its client secrets until the backend stops making it (decision 17 Dec 2026: keep for now; no backend change). The error
  "No CDP service is called {name}" waits for a backend check.
- **18 Dec 2026 (branch `feat/ui-c1c-team-pages`, to-be chunk C1c)**: the Environments list is the Environments table
  alone (no cards, no changes in progress, no recent changes), and the environment page is five sections with
  plain-text states: "Ready" and "Setting up", and a red tag only for "Could not be set up" or "Failed". Rows have View,
  Rotate, Revoke, Remove and Change links with hidden text naming the row; the buttons to add are grey, and "Add a
  model" is green only when there are no models. The environment page no longer polls (`?fragment=status` returns the
  whole page): a change in progress is a banner, linked to its set-up page for a model being added. Connection details
  keep the gateway address and the client ID on the page; the rest and the first call are under "See all connection
  details". "Create a client secret" still goes to `.../client-secrets/add` and "Remove" of an application to
  `/environments/{team}/{code}/applications/{id}/remove` until C1d moves them. An environment that is not set up still
  shows all five sections, with "None yet." where one is empty. Open: "connected {date}" on an
  application's row is left out, because the backend's application view has no date; and the strip, cards and
  `environment-strip` component are gone (admin still uses `section-card` and the environment cards).
- The Teams page shows Overview (Environments table, Needs your attention, Recent changes), Members and Details, as the
  team menu (Overview, Environments, Members, Details) under the team bar,
  not tabs in the page. `/teams/{slug}/models` redirects to `/teams/{team}/environments`. Remove a model and the
  client secret pages (view, rotate, revoke) go back and return to the environment's page.

## How it works

- Pages: `src/server/routes/environments/` (`controller.js`, `limits-controller.js`, `set-up-controller.js`, views in
  `environment-view.js`, `environments-table.js` and `operation-view.js`, backend calls in `environments-api.js`); the
  step list gains a `failed` state.
- The Environments list reads `GET /v1/teams/{team}/environments` first (the gate), then the catalogue names and the
  team (for its lock). Overview (`teams/overview-tab.js`) reads the same, then the team's deployments (for the date of
  a model that could not be set up) and its recent operations and status changes (for Recent changes). An environment
  page reads `.../environments/{env}`, then the team (for the role), the environment's open changes and the catalogue. A
  failed read of changes or names leaves the page up and, for the open changes, says so.
- Progress: the add-a-model and connect pages (and the admin platform pages) keep `?fragment=status`, swapped into a
  polite live region by `progress-refresh.js` every 5 s while a change is open, with an ETag and `no-store`; "Check
  progress" reloads it without script. Steps are the backend's, with their times; a failed step shows the reason, an
  https run link and the `AIP-` reference.
- Limits: the answers are checked against the bounds the backend sends for the environment (D5: the catalogue's
  `capacityPolicy`) to say what is wrong in words, and again by the backend (`400 limits-out-of-bounds`, `409
limits-unchanged`, `409 environment-not-set-up`, `403 admin-required`, `409 idempotency-key-reused`). Each set of
  answers gets one `Idempotency-Key`, kept in the session until the change is made, so asking again is the same request.
- Applications (`federation-view.js`, `federation-urls.js`): from `Detail.applications` (used of 20 and each
  application's state); a full registration says why and offers no Connect link. Only an Admin sees Change (a ready
  application) and Remove (ready or failed); the backend
  refuses a Member with 403 and another team's application with 404.
- Federate journey (`federate-*.js`, `federation-journey.js`, `federation-answers.js`): one question to a page, with the
  name rules checked as the backend and `validate` check them. The answers wait in the session with one
  `Idempotency-Key`; the same answers keep it, different ones get another, and the check page posts back the key it showed.
  The environments question comes straight after where it runs and offers the environments with room from the team's
  environments read; once the application is named it asks the backend's dry run (`POST .../federations/check`) for the
  exact reasons, and the check page runs it before confirming, naming an environment that refuses (never the other
  team). Confirming asks for one request (`POST
.../federations`), which makes one operation for each environment, so one can fail alone; the progress page reads each
  operation. A Change is one `PATCH` and a Remove one `DELETE` (`409 federation-in-progress` while it settles).
- Connection details (`partials/connection.njk`): every value is text in the page; "Copy" is a button the script reveals
  (`copy-value` component, `application.js`), the values in a monospace font. The gateway address and the client ID are
  on the page; the other values and the first call are under "See all connection details" (a native `details`). The
  placeholder notice shows while the backend flags the values an
  example. "Using a connected application" shows the client credentials request, `GET {gateway}/whoami` and the model call
  (`POST {gateway}/openai/v1/chat/completions`, or `/responses` by the model's `apiProfile`, with no key and no
  `api-version`: plan D8).
- Choices B and C: setting up another environment asks which CDP services to add (any federated in the first
  environment that the new one does not hold, ticked), and the confirmed ones are asked for after the request, one request
  each with a key of its own; a refusal is said on the page that follows and never undoes the request. The request's ready
  page recommends federating each CDP service that will call the model.

- Look: the step list runs across the page from tablet width (stacked below it) and each operation is set apart by a thin
  rule. The environment page's sections are headings with a table or a summary list (no cards: C1c); tables sit in a
  scrolling region (`app-table-scroll`) so the page reflows at 320px. The Teams page and the environments page have no
  team selector (C1a: the team is chosen on Your teams). A selector form on the Usage
  pages (`data-auto-submit`) works with script (`team-switcher.js`): choosing applies it, and after an arrow key it
  waits for Enter so a keyboard moving through the list does not change the page (WCAG 3.2.2); without script a button in a
  `noscript` submits it.
- Client secrets (`client-secret-add.js`, `client-secrets-view.js`): from `Detail.clientSecrets` (allowed, used of 3 and
  each secret's hint, expiry and state). An Admin adds one (`POST .../client-secrets` with the confirmation page's
  `Idempotency-Key`), sees it once on `/added`, and views, rotates or revokes through the existing client secret pages; a
  Member sees hint and expiry. "Using a client secret" shows the token request and model call where secrets are allowed.

## Usage (B19 in part)

Built on 26 Nov 2026 in open pull requests (frontend #124, with backend #103), not yet merged or deployed. The Usage section (`/usage`) shows a member the team's usage across every environment: Overview (tokens, estimated cost, requests, what needs attention, tokens each day, by model and environment), Costs (six months, forecast, by environment and model, CSV) and Carbon (hidden until the backend switches it on). `/environments/{slug}/{environment}/usage` is the per-environment view. Home shows this month's usage for a person's teams and refused calls under "Needs your attention"; Personal access lists the person's keys (10 to a page) and, for the key chosen in a Key drop-down, its use today against the model's default daily allowance, the period's tokens and requests, and tokens each day over 7, 30 or 90 days; Admin Usage shows figure cards, a tokens-by-team ring and each team's share. The figures come from the gateway log through the backend; the backend's mock source shows an example-data notice. A cost is always labelled an estimate, and a model with no price says "Not available", never 0. Not built: budgets and limits beyond the environment's own (HVE #103), and the figures stay examples or empty until the gateway log has successful model calls (see [remaining](../remaining.md)).

## Not here

Client secret rules in QA, PREPROD and PROD, the journey tests (P3, P10), budgets and chargeback, approvals, and the earlier
mock-up's pipeline, health and promotion; see [../remaining.md](../remaining.md). Known gap: the backend refuses a
federation in an environment with no team file yet (`environment-not-set-up`), so the services chosen while setting up a
new environment are added only once it is set up; until the backend queues them behind the first request, the person is
told and federates them from the environment's page.
