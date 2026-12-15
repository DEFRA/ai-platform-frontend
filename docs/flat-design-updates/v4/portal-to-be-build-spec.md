# AI Platform Portal: to-be build spec

For the frontend developer and their coding agent. This file is the single source for building the to-be design.

- Repo: `ai-platform-frontend`
- Baseline: release 0.117.0, commit `f1e63ba`. Every "today" in this file means that commit.
- Stack: Node 24, Hapi, Nunjucks, govuk-frontend 6.6.0, Sass, Vite, Vitest, Joi.
- Design pack: `portal-to-be-screens-v9` (37 PNG sheets). Sheet numbers in this file match the PNG file names (section 16).
- Written: 15 December 2026.

All example data in this file is made up. It holds no personal data and no real secrets.

---

## 1. How to use this file

### For an agent

1. Read sections 2 to 6 before changing any code. They hold the rules, decisions and shared patterns.
2. Build one work package at a time, in the order in section 14. One work package is one pull request.
3. For each page, the spec in section 8 lists content in the order it appears on the page. Copy in "double quotes" is exact. Use it word for word.
4. Text in `{curly braces}` is data from the backend or the session. Never hard-code the example values.
5. If this file and a PNG sheet disagree, stop and ask. Do not guess.
6. If a step needs something from the "Stop and ask" list (section 2.3), stop and ask.
7. Before you finish a work package, run the checks in section 13.

### Words used in this file

| Word | Meaning |
|---|---|
| today | The build at `f1e63ba` |
| next | The to-be design |
| sheet | A numbered PNG in the design pack |
| green button | `govukButton` (default) |
| grey button | `govukButton` with `classes: "govuk-button--secondary"` |
| red button | `govukButton` with `classes: "govuk-button--warning"` |
| team pages | Every route under `/teams/{team}` |
| question page | A page that asks one thing, with a Back link and a Continue button |

---

## 2. Guardrails

### 2.1 Data and privacy

- Do not put real names, email addresses, client IDs, secrets, keys or tokens into code, tests, fixtures, snapshots, logs, commit messages or pull requests.
- Test data uses invented teams and services, for example team "Flood risk mapping" with slug `flood-risk-mapping`, service `flood-risk-api`.
- For a person in a fixture, use a role, not a name: "Team admin", "Team member", with addresses at `example.gov.uk`.
- For a secret or key in a fixture, use an obvious fake such as `mock_secret_0001`.
- Do not copy anything from a live or dev environment into the repo.
- Do not log secrets, keys or the reason someone gives to view a secret.
- The team mailbox `AICapabilityAndEnablement@defra.gov.uk` is a shared mailbox that is already in the repo. It is the only real address allowed.

### 2.2 Code

- Node, Hapi and Nunjucks only. No React, Vue or other frontend framework. Vanilla JavaScript.
- Use govuk-frontend Nunjucks macros. Do not hand-write the HTML of a GOV.UK component.
- Do not add a dependency without asking. In particular, do not add `@ministryofjustice/frontend` (see 6.1).
- Reuse what exists: `appSubNavigation`, `appHeading`, step list, copy value, code examples, members table, `formatDate`, `formatCurrency`, `environmentName()`.
- Do not change the backend API, authentication, session handling, CSRF (`crumb`) or content security policy.
- Every POST form keeps its `crumb` field.
- Every page works without JavaScript.
- Do not push, deploy or change any environment. Open a pull request for review.

### 2.3 Stop and ask

Stop and ask the design lead or the tech lead before you:

- change or assume a backend change (D15 or D16);
- remove a question whose answer might be stored (D16);
- add a dependency;
- delete a route without a redirect;
- find that this file disagrees with a sheet, or with the code in a way that changes behaviour;
- need copy that is not in this file. Do not write new copy.

---

## 3. What matters most

1. Choose your team once. Every team task starts there.
2. Ask where code runs. Connecting code is the main job.
3. One name for each thing. Credentials have 3 names today.

Most changes are words, CSS or deletions. Three are bigger: team routes, one Usage page, and no client secret when adding a model.

---

## 4. Decisions

### 4.1 Decided. Build these.

| ID | Decision |
|---|---|
| D1 | Top menu is Teams, Model catalogue, Your keys, Help, plus Admin for platform admins. |
| D2 | Team pages have a team bar, then a team menu: Overview, Environments, Usage, Members, Details. |
| D3 | Page width is 1,280px. Reading text sits in two-thirds. Question, check and confirmation pages sit in one-half. |
| D4 | No phase banner. Give feedback and the team email go in the footer. |
| D5 | No breadcrumbs. Back link on question pages only. |
| D6 | Buttons start at the left. One green button a page at most. |
| D7 | The confirmation panel is blue `#1D70B8`, not GOV.UK green. |
| D8 | Usage is one page. Costs and Carbon are sections. An Environment select shows only when the team has more than one environment. |
| D9 | The verb for replacing a client secret is "Rotate". |
| D10 | Team pages say "Development", never "Infradev". |
| D11 | If a secret has no expiry, leave the expiry out. Never show "Does not expire" or "Never". |
| D12 | Secrets and keys can be seen again with a reason. No page says "shown once". |
| D13 | Service name is centred in the header. |
| D14 | Charts use one colour, dark blue `#12436D`, with a value on every bar and a table of the same numbers. |
| D15 | A model is not given a client secret during set-up. "Your own computer" is not an option for federated application credentials. |
| D16 | "What will your team use it for?" stays in the team add-model journey. For personal keys, the purpose is persisted on the credential. The team-deployment backend is currently not shown storing it; that is not inferred or added without a backend decision. |
| D17 | Usage costs are shown in dollars. Pass the currency from the backend rather than hard-code it. |
| D18 | There are no Help guides to link to. Leave guide content out. The Help page may show support information only. |
| D19 | Failed set-ups can be retried by admins only. Team users do not get a "Try again" button. |
| D20 | Progress pages keep the existing step markers: done ticks, a spinning ring for the current step and grey rings for not-yet-started steps. Keep the same number of steps and markers the user has in the journey. |
| D21 | The team menu replaces the 3 top-level team links only after a tree test confirms it. Work packages 1 and 2 can go ahead. |
| D22 | The single name for federated or passwordless credentials is "connected application". |
| D23 | The team bar is drawn with a light grey fill, kept in one declaration. |
| D24 | Deploying the platform uses the newest release as the usual job. It remains possible to choose an older release or settings. |
| D25 | Limits shown in validation error messages come from today's validation schema. Do not repeat example limits of 200,000 tokens or 1,200 requests. |
| D26 | People in one team are not skipped to their team from "Teams". "Teams" always opens `/teams`, so people can also reach "Create a team". |

## 5. Names and words

Use these words everywhere. Sentence case for every heading, label, link, button and table header.

| Thing | Say | Never say |
|---|---|---|
| A dev slot environment | Development | Infradev |
| Credential for code on your own computer | client secret | credential, team secret |
| Credential for a CDP or Azure service | connected application | passwordless credential, federated credential, federate |
| Personal credential | key | personal access, subscription key (in page copy) |
| Replace a client secret | Rotate | regenerate, renew |
| Extend a key | Renew | rotate |
| End a secret or key | Revoke | delete |
| When it ends | Expires | Runs out, Stops working |
| Roles | Team admin, Team member, Platform admin | Team Admin, Platform Admin |
| People | people | users |
| Add a model | Add a model | Deploy a model, Request access |
| Switch team | Change team | Switch team |

Formats:

- Dates: `9 March 2027`. With time: `11 December 2026, 10:25am`. Never an ISO string.
- Short dates in dated lists: `Today`, `This week`, then `10 Dec`.
- Numbers: commas for thousands, `515,000`.
- A secret in a list: `Secret ending {last 4}`.
- Expiry with time left: `16 December 2026, in 5 days`. After it ends: `Expired on 9 December 2026`.
- No full stop at the end of a heading, label, button, link or error message.
- No "please". No "sorry" except on the service problem page. No "valid" or "invalid".

The full list of strings to change, with files, is in section 10.

---

## 6. Shared patterns

Build these once in work package 1 or 2. Pages then reuse them.

### 6.1 Page layout (sheet 00)

Order of bands, top to bottom:

1. Header: Defra logo on the left, service name "AI Platform Portal" centred.
2. Top menu (green service navigation).
3. Team bar. Team pages only.
4. Main content. Team pages start with the team menu. Admin pages start with the admin menu.
5. Footer. It sits at the bottom of the window on short pages.

Changes to make:

| Change | Where |
|---|---|
| `$govuk-page-width: 1280px`. Header, menus, team bar, content and footer share this width. Update the comment above it. | `src/client/stylesheets/_govuk-frontend.scss:18` |
| Centre the service name in the header. | `src/client/stylesheets/partials/_chrome.scss`, `page.njk` header block |
| Remove `govukPhaseBanner` and its import. | `src/server/common/templates/layouts/page.njk:63` |
| Remove `govukBreadcrumbs` and its import. Remove `breadcrumbs` from view contexts as you touch them. | `page.njk`, controllers |
| Add a `beforeContent` slot for the Back link, used by question pages only. | `page.njk` |
| Footer: see 6.2. | `page.njk` footer block |
| Sticky footer: the page is a column flex box with `min-height: 100vh`. Main grows. | `_chrome.scss` |

Grid:

- Tables, team home pages and admin lists use the full width.
- Reading text (paragraphs, leads, dated lists, support box) sits in `govuk-grid-column-two-thirds`.
- Question, check your answers, confirmation and secret pages sit in `govuk-grid-column-one-half`.

### 6.2 Top menu and footer

Top menu, built in `src/config/nunjucks/context/build-navigation.js`:

| Text | Href | Current when the path |
|---|---|---|
| Teams | `/teams` | starts with `/teams` or `/start` |
| Model catalogue | `/models` | starts with `/models` |
| Your keys | `/keys` | starts with `/keys` |
| Help | `/help` | starts with `/help` |
| Admin (platform admins only) | `/admin` | starts with `/admin` |

- Remove Home, Personal access, Environments and Usage from the menu. The service name links to `/`.
- Signed out: Model catalogue and Help only, as today's rules for signed-out people.
- "Signed in as {display name}" and the "Sign out" form stay at the end of the menu, as today.
- Update the JSDoc comment on `buildNavigation` and its unit tests.

Footer:

- Links: "Privacy", "Cookies", "Accessibility statement", "Give feedback". Keep today's hrefs for the first three. "Give feedback" is a `mailto:` to the team mailbox until a form exists.
- One line: "Maintained by the AI Capability and Enablement team. Email AICapabilityAndEnablement@defra.gov.uk" with the address as a `mailto:` link.
- Keep the Open Government Licence line.

### 6.3 Team bar (sheets 00, 03)

A slim band under the top menu on every team page.

- Content: "Team:" then the team name in bold, then a link "Change team" to `/teams`.
- Text is 19px (`govuk-body`, no larger).
- Fill is `govuk-colour("light-grey")` with a 1px bottom border in `$govuk-border-colour` (D23).
- Inner width matches the page width.
- If the person is in one team only, leave out the "Change team" link.
- Build as a component `team-bar` in `src/server/common/components/`. The layout shows it when the view context has `team`.
- The pattern comes from the MOJ Design System organisation switcher. Do not install the MOJ package. Write the small amount of CSS in the component.

### 6.4 Team menu and admin menu

Both use the existing `appSubNavigation` component.

Team menu, `label: "Team"`. Extend `teamTabs()` in `src/server/routes/teams/team-view.js`:

| Text | Href | Current on |
|---|---|---|
| Overview | `/teams/{team}` | Overview |
| Environments | `/teams/{team}/environments` | Environments list, an environment page, and every journey under it |
| Usage | `/teams/{team}/usage` | Usage |
| Members | `/teams/{team}/members` | Members and its journeys |
| Details | `/teams/{team}/details` | Details and its journeys |

- The team menu shows on the 5 team home pages and the environment page. It does not show on question, check, progress, confirmation or secret pages. Those keep the team bar.
- Remove the tabs inside today's team pages.

Admin menu, `label: "Admin"`: Teams, Team deployments, Platform deployments, Usage, Audit log. As today, minus breadcrumbs and the "Admin" caption.

### 6.5 Buttons and links

- Buttons sit at the left edge of the content, under the thing they act on.
- At most one green button a page. Other buttons are grey.
- Red buttons only on the final step of an action that cannot be undone (6.11).
- Button text says what happens: "Add model", "Connect", "Rotate client secret".
- Row actions in a table or summary list are links at the end of the row, not buttons. Each link has visually hidden text that names the row, for example `View<span class="govuk-visually-hidden"> secret ending 6e14</span>`.
- The last cell of a table has no right padding, so row links, "Change" and "Copy" share one right edge.

Remove `justify-content: flex-end` in these 4 places:

| Selector | File |
|---|---|
| `.app-section-card__actions` | `src/server/common/components/section-card/_section-card.scss:72` |
| `.app-summary-list__actions--inline .app-button-group` | `src/server/common/components/credential-actions/_credential-actions.scss:37` |
| `.app-credentials-table .app-button-group` | `src/server/common/components/credential-actions/_credential-actions.scss:43` |
| `.app-actions--end` | `src/client/stylesheets/components/_environment-card.scss:216` |

### 6.6 Sections, not cards

- No section cards, environment cards or stat tiles.
- A section is: an `h2` (`govuk-heading-m`), one line on when to use it, its rows (table or summary list), then one grey button.
- Nothing collapses, except where this file says to use `govukDetails`.
- Once no page uses them, delete `section-card`, `environment-strip`, `_environment-card.scss` and the usage cards partial, with their tests.
- Summary lists: the key column is 30% wide everywhere.

### 6.7 Dated list

Used for "Needs your attention" and "Recent changes". Copy the "What's changed" list from the Defra AI toolkit: a plain list, each item with a date, a link and one line of context. No tags, no icons.

- Markup: `<ul class="app-dated-list">`, each `<li>` holds a date, a link and a context line.
- Sits in the two-thirds column.
- Leave the whole section out, heading included, when the list is empty.

### 6.8 Tags

- Tags are for exceptions only.
- Red tag (`govuk-tag--red`) for a failure: "Could not be set up", "Failed".
- Grey tag (`govuk-tag--grey`) for "Disabled".
- Everything else is plain text: "Ready", "Active", "Setting up".
- Remove every "Done", "Active", "Ready to use" and "Near limit" tag.

### 6.9 Filters and selects

- Label above the box. No colon after the label. Remove the `::after { content: ':' }` rule at `src/client/stylesheets/components/_filter-row.scss:40`.
- A select never submits on change. Add a grey "Show" or "Search" button on the same row.
- Remove the line "Choosing a period updates the page. With a keyboard, press Enter after choosing."
- The first option of a select is a real choice or "All". Never "Choose a team from the list".

### 6.10 Confirmation panel

- `govukPanel`, with the fill overridden to blue: `.govuk-panel--confirmation { background: #1D70B8; }`. White text on it is 5.2 to 1.
- Title says what happened and names the thing: "{model} is ready". The body line says where: "in Development".

### 6.11 Confirm an action that cannot be undone (sheet 25)

One template for every rotate, revoke and remove page. Today there are 3 designs.

Content, in order, in the one-half column:

1. Back link.
2. Caption: the environment or section name.
3. `h1` asks the question and names the thing. No "Are you sure you want to".
4. One optional line on what happens next.
5. `govukWarningText` saying what stops working.
6. One red button whose text is the action.
7. A "Cancel" link back to where the person came from.

No Yes and No radios. No summary list.

| Action | h1 | Line | Warning | Red button |
|---|---|---|---|---|
| Rotate a client secret | "Rotate the client secret ending {last 4}?" | "You’ll get a new secret on the next page." | "Anything using the old secret stops working straight away." | "Rotate client secret" |
| Revoke a client secret | "Revoke the client secret ending {last 4}?" | none | "Anything using this secret stops working straight away." | "Revoke client secret" |
| Revoke a key | "Revoke your {model} key?" | none | "Anything using this key stops working straight away." | "Revoke key" |
| Remove a model | "Remove {model} from {environment}?" | none | "Anything calling {model} in {environment} stops working straight away." | "Remove model" |
| Remove a connected application | "Remove {application} from {environment}?" | none | "{application} can no longer call the models in {environment}." | "Remove application" |
| Remove a member | "Remove {name} from the team?" | none | "They can no longer use the team’s models." | "Remove member" |

Build it as one shared template or macro. Files it replaces: `server/routes/teams/rotate.njk`, `server/routes/manage/revoke.njk`, `server/routes/teams/remove-model.njk`, `server/routes/environments/application-remove.njk`, `server/common/components/remove-member-form/`.

### 6.12 Show a secret or key (sheets 16, 26)

One template for a new, rotated or viewed client secret. Today 3 pages word it 3 ways (`teams/rotated.njk`, `environments/client-secret-added.njk`, `manage/revealed.njk`).

Content, in order, in the one-half column:

1. `h1`: "Your client secret".
2. `govukWarningText`: "Copy it now. To see it again, you’ll need to give a reason."
3. The secret in a `<pre>` or the copy value component, in a monospace font.
4. A "Copy secret" control. Without JavaScript it is hidden and the value can be selected by hand.
5. "It expires on {date}." Leave the line out if there is no expiry.
6. One green button: "Go to {environment}".

- The secret is never in a URL, a log or the page title.
- The response has `Cache-Control: no-store`, as today.
- The page that asks for a reason before a repeat view stays as it is, in the new layout.

### 6.13 Progress (sheet 10)

Uses the existing step list component. Details in the page spec for 10.

### 6.14 Page titles

- `<title>` is `{h1} | AI Platform Portal`.
- On team pages add the team so titles are unique: `{h1}, {team name} | AI Platform Portal`.
- When the page has a validation error: `Error: {h1} | AI Platform Portal`.

---

## 7. Routes

### 7.1 Environment slugs

Team URLs use a readable slug, not the registry code.

| Slot | Display name | URL slug |
|---|---|---|
| dev (`dev` or `infradev`) | Development | `development` |
| `qa` | Test | `test` |
| `preprod` | Pre-production | `pre-production` |
| `prod` | Production | `production` |

Add two helpers beside `environmentName()` in `src/server/common/helpers/environment-names.js`:

- `environmentSlug(code)`: the slug for a registry code.
- `environmentCodeFromSlug(slug)`: the configured code for that slot, using `ENVIRONMENT_SLOTS` and `teamEnvironments`. Unknown slug gives page not found.

Calls to the backend still use the registry code.

### 7.2 Redirects

- Every old GET route in the table redirects to its new route with a 301. Keep the query string.
- Old POST routes are removed. Forms post to the new routes.
- Keep redirects for one release at least. Add a test for each.
- Admin routes do not move.

### 7.3 Route map

"Layout only" means the page takes the new layout from section 6 and the words in section 10, and nothing else changes.

| Today | Next | Sheet | What changes |
|---|---|---|---|
| **Everyone** | | | |
| `/` | `/` | 01 | |
| none | `/start` | 01b | New |
| `/models` | `/models` | 21 | |
| `/models/{model}` | `/models/{model}` | 22 | |
| `/about` | `/help` | 24 | Redirect |
| `/signed-out` | `/signed-out` | 00 | Layout only |
| Any unknown page, model or team | same | 27 | |
| `/admin/*` without the role | same | 27 | "Only platform admins can use this page" |
| `/auth/callback` (cannot sign in) | same | 00 | Layout only |
| **Your keys** | | | |
| `/manage` | `/keys` | 07 | Redirect |
| `/connect/shared/model`, `/details`, `/check` | `/keys/new`, `/keys/new/details`, `/keys/new/check` | 00 | Layout only. Check page as 09. The purpose answer is kept here: it is stored |
| `/connect/shared/credential` | `/keys/new/ready` | 26 | |
| `/manage/credentials/{id}` | `/keys/{id}` | 00 | Date in words. "On your own", not "(free trial)". "Expires", not "Runs out" |
| `/manage/credentials/{id}/view`, `/revealed` | `/keys/{id}/view`, `/keys/{id}/revealed` | 16 | Warning text as 16 |
| `/manage/credentials/{id}/revoke` | `/keys/{id}/revoke` | 25 | "Revoke your {model} key?" |
| **Teams** | | | |
| `/teams` | `/teams` | 02 | |
| `/teams/new`, `/teams/new/check` | same | 00 | Layout only |
| `/teams/{team}` | `/teams/{team}` | 03 | |
| `/teams/{team}/members` | same | 05 | |
| `/teams/{team}/members/add`, `/{id}/role`, `/me/role` | same | 00 | Layout only |
| `/teams/{team}/members/{id}/remove`, `/me/remove` | same | 25 | "Remove {name} from the team?" |
| `/teams/{team}/details` | same | 23 | |
| `/teams/{team}/details/service-code`, `/description` | same | 00 | Layout only |
| `/teams/{team}/models/{id}/remove` | `/teams/{team}/environments/{env}/models/{id}/remove` | 25 | "Remove {model} from {environment}?" |
| **Environments** | | | |
| `/environments/{team}` | `/teams/{team}/environments` | 03 | The Environments table from 03. Title "Environments". "Switch team" goes |
| `/environments/{team}/{env}` | `/teams/{team}/environments/{env}` | 04 | Redirect |
| `/environments/{team}/{env}/usage` | `/teams/{team}/usage?environment={env}` | 06 | Redirect |
| `/environments/{team}/{env}/limits`, `/check` | `/teams/{team}/environments/{env}/limits`, `/check` | 00 | h1 "Change the limits in {environment}" |
| `/environments/{team}/{env}/client-secrets/add`, `/added` | `/teams/{team}/environments/{env}/client-secrets/new` | 16 | "Create a client secret" on 04 goes straight here |
| `/teams/{team}/client-secrets/{id}/view` | `/teams/{team}/environments/{env}/client-secrets/{id}/view` | 00 | Layout only. Keep the reason question |
| `/teams/{team}/client-secrets/{id}/revealed` | `/teams/{team}/environments/{env}/client-secrets/{id}/revealed` | 16 | |
| `/teams/{team}/client-secrets/{id}/rotate`, `/rotated` | `/teams/{team}/environments/{env}/client-secrets/{id}/rotate` | 25 | Then 16. The "Client secret rotated" page goes |
| `/teams/{team}/client-secrets/{id}/revoke` | `/teams/{team}/environments/{env}/client-secrets/{id}/revoke` | 25 | |
| `/environments/{team}/{env}/applications/{id}/remove` | `/teams/{team}/environments/{env}/applications/{id}/remove` | 25 | |
| `/environments/{team}/federate` | `/teams/{team}/environments/{env}/connect` | 12 | |
| `/environments/{team}/federate/environments` | none | 13 | Skipped while only one environment exists |
| `/environments/{team}/federate/service` | `/teams/{team}/environments/{env}/connect/service` | 13 | |
| `/environments/{team}/federate/principal-id`, `/name` | `/teams/{team}/environments/{env}/connect/principal-id`, `/name` | 00 | Layout only (the Azure answer on 12) |
| `/environments/{team}/federate/check` | `/teams/{team}/environments/{env}/connect/check` | 14 | |
| `/environments/{team}/federate/progress/{id}` | `/teams/{team}/environments/{env}/connect/progress/{id}` | 10 | As 10, then 15 |
| `/environments/{team}/qa/set-up/...` | `/teams/{team}/environments/test/set-up` | 00 | Not drawn: Test is not available yet. Layout only |
| **Add a model** | | | |
| `/connect/team/select` | `/start/team` | 08 | Only from Home, for people in more than one team |
| `/connect/team/model` | `/teams/{team}/environments/{env}/add-model` | 08 | |
| `/connect/team/details` | `/teams/{team}/environments/{env}/add-model/details` | 08 | Purpose answer kept (D16) |
| `/connect/team/check` | `/teams/{team}/environments/{env}/add-model/check` | 09 | |
| `/connect/team/request/{team}/{id}` | `/teams/{team}/environments/{env}/add-model/progress/{id}` | 10 | Then 11 |
| **Usage** | | | |
| `/usage/{team}` | `/teams/{team}/usage` | 06 | Redirect |
| `/usage/{team}/costs`, `/carbon` | `/teams/{team}/usage` | 06 | Sections on 06. Redirect |
| **Admin** | | | |
| `/admin/teams` | same | 17 | |
| `/admin/teams/{id}` | same | 18 | As 18: "Disable team" at the end, with a line on what it does |
| `/admin/teams/{id}/members/add`, `/remove` | same | 25 | Add: layout only. Remove: as 25 |
| `/admin/teams/{id}/disable` | same | 00 | One warning, not two |
| `/admin/deployments` | same | 00 | Layout only. Development, not Infradev |
| `/admin/deployments/{id}/{env}` | same | 18 | |
| `/admin/deployments/{id}/{env}/credentials/{id}/revoke`, `/federations/{id}/remove` | same | 25 | |
| `/admin/deployments/{id}/{env}/credentials/disable`, `/reason`, `/disabled`, `/enable` | same | 00 | Skip "Which environments?" while there is one. Red button on the final step only. Back link, no Cancel |
| `/admin/platform` | same | 00 | Development, not Infradev. Registry name once, in grey secondary text |
| `/admin/platform/{env}/deploy` | same | 20 | |
| `/admin/platform/{env}/deploy/check` | same | 09 | Used after choosing an older release. Summary list as 09. Warning text as 20 |
| `/admin/platform/operations/{id}` | same | 10 | Steps as 10 |
| `/admin/usage` | same | 06 | As 06: no tiles, a Show button |
| `/admin/audit` | same | 19 | |

---

## 8. Page specs

Each spec lists: route, what it replaces, files today (all under `src/`), GOV.UK parts, content in order, behaviour, states, and checks.

Example values such as "Flood risk mapping", "GPT-4o" and "6e14" show the shape of the data only.

### 01 Home

- Route: `/`
- Files today: `server/routes/home/index.njk`
- Parts: Defra hero and support box (copy from the AI toolkit), `govukTable`

Content:

1. Hero band (Defra green, full width):
   - `h1`: "Get AI model access"
   - Lead: "Use approved AI models in your Defra service."
   - One start button: "Get started", to `/start`. It is white on the green band.
2. `h2`: "Needs your attention". A dated list (6.7) across all the person's teams and their own keys. Each item: when, a link that names the problem and goes to the fix, then context.
   - Model failed: link "{model} could not be set up", context "{team}, {environment}". Goes to the failed page.
   - Calls refused: link "{n} calls refused for going over the limit", context "{team}, {environment}". Goes to Usage.
   - Key expiring within 7 days: date of expiry, link "Your {model} key expires", context "Renew it to keep using it". Goes to `/keys`.
3. `h2`: "Your teams". Table: Team (link to the team's Overview), Your role, Models, Tokens this month. Sorted A to Z.
   - Models cell: names with commas. A model being set up reads "{model}, setting up".
4. Support box: `h2` "Need help?", then "Read the guides or email AICapabilityAndEnablement@defra.gov.uk". "Read the guides" goes to `/help`.

Remove: the second start button, usage tiles, the "Your own keys" section.

States:

- Nothing needs attention: leave section 2 out.
- Not in a team (sheet 32, frame 1): under `h2` "Your teams" show "You’re not in a team yet. Ask a team admin to add you, or create a team." and a grey button "Create a team" to `/teams/new`. No table.
- Signed out: hero only, with the start button leading to sign-in, as today.

Checks:

- [ ] One button in the hero.
- [ ] No tiles or cards.
- [ ] Every attention link goes to the page where the problem is fixed.

### 01b Get started

- Route: `/start` (new)
- Parts: `govukBackLink`, `govukRadios` with hints, `govukButton`

Content (one-half column):

1. Back link to `/`.
2. `h1` as the radios legend: "What do you want to do?"
3. Radios:
   - "Add models to a team", hint "For a service your team is building"
   - "Try a model on your own", hint "You’ll get a key that lasts 7 days"
4. Green button: "Continue".

Behaviour:

- "Add models to a team":
  - in one team: go to `/teams/{team}/environments/{env}/add-model` (08), with the team's first available environment;
  - in more than one team: go to `/start/team` ("Which team is this for?", today's `connect/team/select.njk` in the new layout), then 08;
  - in no team: go to `/teams/new`.
- "Try a model on your own": go to `/keys/new`.
- Error if nothing is selected: "Select what you want to do".

### 02 Your teams

- Route: `/teams`
- Files today: `server/routes/teams/index.njk`
- Parts: `govukTable`, grey `govukButton`

Content:

1. `h1`: "Your teams"
2. Table: Team (link), Your role, Members, Models. Sorted A to Z by team.
3. Grey button under the table: "Create a team", to `/teams/new`.

Remove: the line about one client secret for each environment.

Behaviour: do not skip this page for people in one team. "Teams" always opens this page, so they can reach "Create a team" (D26).

States: not in a team: "You’re not in a team yet. Ask a team admin to add you, or create a team." then the grey button.

### 03 Team overview

- Route: `/teams/{team}`
- Files today: `server/routes/teams/team.njk`, `server/routes/environments/overview.njk`, `server/routes/environments/partials/recent.njk`
- Parts: `govukButton`, `govukTable`, dated list

Content:

1. Team bar, then team menu with Overview current.
2. `h1`: "Overview"
3. Green button: "Add a model", to `/teams/{team}/environments/{env}/add-model`.
4. `h2`: "Needs your attention". Dated list for this team: when, link, environment.
5. `h2`: "Environments". Table: Environment (link to the environment page), Models, Ways to connect.
   - Ways to connect cell: "{n} client secret(s), {n} connected application(s)". Leave out a part that is zero.
   - List only environments that are available. Under the table, in grey secondary text: "Test, pre-production and production are not available yet." Build the sentence from the slots that are not available.
6. `h2`: "Recent changes". Dated list: date, link naming the change ("{model} added", "{application} connected"), then "{environment}, by {person's display name}".

`/teams/{team}/environments` shows items 1 and 5 only, with `h1` "Environments" and Environments current in the team menu.

States (sheet 32, frame 2):

- No models: under the `h1` show "Your team has no models yet." then the green button. Table cells read "None yet". Leave out Needs your attention and Recent changes.
- Team credentials disabled: keep today's notice (`team-lock-banner.njk`), in the new layout.

Checks:

- [ ] The team name is in the team bar, not the `h1`.
- [ ] One green button.
- [ ] No "Infradev".

### 04 Environment page (Development)

- Route: `/teams/{team}/environments/{env}`
- Replaces: `/environments/{team}/{env}`
- Files today: `server/routes/environments/environment.njk`, `partials/environment-status.njk`, `partials/connection.njk`, `partials/changes.njk`
- Parts: `govukTable`, `govukSummaryList`, grey `govukButton`, red `govukTag`, `govukNotificationBanner`

Content:

1. Team bar, team menu with Environments current.
2. Caption "Environment", `h1` "{environment name}".
3. If a change is in progress: a notification banner that names it and links to its progress page. Otherwise nothing.
4. `h2` "Models". Table without a header row: model name in bold, status, then "Remove" link.
   - Status is plain text "Ready" or "Setting up".
   - A failed model: red tag "Could not be set up" and a link "See what happened" to the failed page.
   - Grey button: "Add a model".
5. `h2` "Client secrets". Line: "For code on your own computer. Each lasts up to 3 months. {n} of {max} in use."
   - Rows: "Secret ending {last 4}" in bold, "Expires {date}" (left out if none, D11), then links "View", "Rotate", "Revoke".
   - Grey button: "Create a client secret", to `.../client-secrets/new`.
6. `h2` "Connected applications". Line: "For services on CDP or Azure. There is no secret to store."
   - Rows: application name in bold, "{CDP service or Azure service}, connected {date}", then "Remove" link.
   - Grey button: "Connect an application", to `.../connect` (12).
7. `h2` "Limits". Summary list, one row: key "Each minute", value "{n} requests and {n} tokens", action "Change" with hidden text "limits".
8. `h2` "Connection details". Summary list: "Gateway address" and "Client ID", each with a "Copy" action. Values in a monospace font. Then a link "See all connection details".

Each table's first column is 30% wide so the sections line up.

States (sheet 32, frame 3):

- No models: "None yet." under the heading, and "Add a model" is green.
- No client secrets: keep the heading and the line (without the "in use" count), then "None yet." Keep the grey button.
- No connected applications: the same pattern.
- Role: people without the admin role do not see View, Rotate, Revoke, Remove or the create buttons, as today.

Checks:

- [ ] Heading "Development", not "Infradev".
- [ ] "Client secrets" and "Connected applications" in sentence case.
- [ ] No cards, no collapsed sections.
- [ ] Row actions are links with hidden text naming the row.

### 05 Members

- Route: `/teams/{team}/members`
- Files today: `server/routes/teams/members.njk`
- Parts: `govukButton`, `govukTable`, members table component

Content:

1. Team bar, team menu with Members current.
2. `h1`: "Members"
3. Green button: "Add a member" (admins only).
4. Today's table, unchanged: Name, Email, Role, and the row links as today. The signed-in person's row reads "{name} (you)".
5. Today's roles sentence, unchanged: "Members can use the team’s models and add new ones. Admins can also see and rotate client secrets, add people, change roles and remove models."

Do not add or remove any link in this table.

### 06 Usage

- Route: `/teams/{team}/usage`
- Replaces: `/usage/{team}`, `/usage/{team}/costs`, `/usage/{team}/carbon`, `/environments/{team}/{env}/usage`
- Files today: `server/routes/usage/overview.njk`, `costs.njk`, `carbon.njk`, `partials/cards.njk`, `server/routes/environments/usage.njk`, `client/stylesheets/components/usage/_usage.scss:194`
- Parts: `govukSelect`, grey `govukButton`, inline SVG chart, `govukDetails`, `govukTable`

Content:

1. Team bar, team menu with Usage current.
2. `h1`: "Usage"
3. A GET form on one row: select "Period" (months), a select "Environment" only when the team has more than one, then a grey button "Show".
4. `h2` "Tokens".
   - Sentence: "{n} tokens from {first day} to {last day} {month}. {n} calls were refused for going over the limit." Leave the second sentence out when the count is 0.
   - `h3` "Tokens each day".
   - Bar chart: inline SVG, one colour `#12436D`, the value printed on or above every bar, day labels under the bars. `aria-hidden="true"`. No legend, no gridlines beyond a baseline, no tooltip-only data.
   - `govukDetails` "Show tokens each day as a table": a table of Day and Tokens with the same numbers.
   - Table by model: Model, Tokens, Calls, Calls refused, Estimated cost. Numbers right-aligned (`govuk-table__cell--numeric`). Model names, not deployment codes.
5. `h2` "Cost".
   - "About {amount} so far. At this rate, about {amount} for {month}."
   - Grey secondary line: "Estimates from list prices. Your team is not charged."
6. `h2` "Carbon".
   - "About {n}g of carbon dioxide (CO2e) so far. At this rate, about {n}g for {month}."
   - Grey secondary line: "An estimate from the electricity your team’s calls use."

Remove: the team picker, tiles, the "Near limit" tag, "Usage in Infradev", the submit-on-change script and its hint text.

States:

- No usage in the period: "No usage in {month}." under the form. No chart, no tables.
- Data cannot load (sheet 33, frame 3): under the `h1` show only "Usage is not available right now. Try again in a few minutes." Never show zeros in place of missing data.

Checks:

- [ ] One page. The old Costs and Carbon URLs redirect here.
- [ ] The chart is hidden from assistive technology and its numbers are in the table.
- [ ] The Environment select shows only with more than one environment.
- [ ] The page works with JavaScript off.

### 07 Your keys

- Route: `/keys`
- Replaces: `/manage`
- Files today: `server/routes/manage/index.njk`, `server/routes/manage/partials/key-usage.njk`
- Parts: `govukTable`, grey `govukButton`

Content:

1. `h1`: "Your keys"
2. Lead: "Keys for trying models on your own. A key works for 7 days. You can renew it 3 times." Take 7 and 3 from config, not from this file.
3. Table: Model (bold), Expires, Renewals left, then row links "View", "Renew", "Revoke" as today.
   - Live key: "{date}, in {n} days".
   - Expired key: "Expired on {date}". Links "View" and "Renew" only.
4. Grey button: "Try another model", to `/keys/new`.
5. `h2`: "What your {model} key has used"
   - Line: "You can use {n} tokens a day and make {n} calls a minute."
   - Table of the last 7 days: Day, Tokens, Share of your daily allowance (a percentage). The last row reads "{date}, today".
   - With more than one key: a select "Key" and a grey button "Show" above this section choose the key.

Remove: the Period select, tiles, the colour-only chart, the inset pointing to Teams and Usage.

States (sheet 32, frame 4): no keys: lead, then "You have no keys." and a green button "Try a model on your own". No tables.

### 08 Which models do you need?

- Route: `/teams/{team}/environments/{env}/add-model`
- Replaces: `/connect/team/model`. `/connect/team/select` becomes `/start/team`. Keep `/connect/team/details` as the following "What will your team use it for?" page.
- Files today: `server/routes/connect/team/model.njk`, `select.njk`, `details.njk`, `server/routes/connect/team-schemas.js`
- Parts: `govukBackLink`, `govukCheckboxes` with hints, `govukButton`

Content (one-half column):

1. Team bar. Back link.
2. Caption: "{environment name}". `h1` as the legend: "Which models do you need?"
3. Hint: "Select all that apply."
4. Checkboxes: one per model the environment does not have. Label is the model name. Hint is the model's "Good for" text, as today.
5. Grey secondary line: "{environment name} already has {model}, {model} and {model}." Leave it out if the environment has none.
6. Green button: "Continue".

Behaviour:

- Models the environment already has are not shown as checkboxes.
- If every model is already added: no checkboxes and no button. Show "{environment name} already has every model." and a link back to the environment.
- Continue to the "What will your team use it for?" page, then check the answers.
- Errors: "Select at least one model". Keep today's other messages in `team-schemas.js`.

### 09 Check your answers (add a model)

- Route: `.../add-model/check`
- Files today: `server/routes/connect/team/check.njk`
- Parts: `govukBackLink`, `govukSummaryList`, `govukButton`

Content (one-half column):

1. Back link. `h1`: "Check your answers"
2. Summary list: "Team" {team name}; "Environment" {environment name}; "Models" {names}, with a "Change" link (hidden text "models") back to 08; "What it is for" {purpose}, with a "Change" link (hidden text "what it is for") back to the purpose page.
3. Green button: "Add model" (or "Add models" for more than one).

Remove: the "Now request access" heading and paragraph, and the "Request access" button text.

### 10 Setting up a model

- Route: `.../add-model/progress/{id}`
- Files today: `server/routes/connect/team/request.njk`, `partials/status.njk`, `server/routes/connect/team-request-view.js`
- Parts: the existing step list component

Content (one-half column):

1. Team bar. No Back link, no team menu.
2. `h1`: "Setting up {model}". For more than one model: "Setting up your models", with an `h2` and a list for each model.
3. Line: "This usually takes about 2 minutes. You can leave this page and come back."
4. Step list with 3 steps: "Request received", "Setting up the model", "Checking it works". The current step shows "In progress".

Behaviour:

- Map the backend's steps to the 3 labels in the view (`team-request-view.js`). Do not change the API. The step "Preparing your client secret" is not shown (D15).
- Keep each step marker as useful progress information: done is a green tick, current is a blue ring spinner, and waiting is a grey ring. Do not replace the step list with a single spinner.
- Keep today's refresh behaviour.
- When every model is ready, go to 11. If one fails, go to the failed page (sheet 33, frame 4).
- Remove the "Back to Infradev" link.

The same 3-step pattern is used for connecting an application (`.../connect/progress/{id}`) and admin operations (`/admin/platform/operations/{id}`), with their own step labels mapped in the view.

### 11 Model ready

- Route: `.../add-model/ready`
- Files today: `server/routes/connect/team/ready.njk`
- Parts: `govukPanel` (blue, 6.10), `govukButton`

Content (one-half column):

1. Blue panel. Title: "{model} is ready". Body: "in {environment name}".
2. `h2`: "Next, connect your code"
3. "Tell us where your code will run. We’ll give you the right way to connect."
4. Green button: "Continue", to `.../connect` (12).
5. Link: "Go to {environment name}".

Remove: "Get your client secret", "Show the client secret", and the two ways to connect (D15).

### 12 Where will your code run?

- Route: `/teams/{team}/environments/{env}/connect`
- Replaces: `/environments/{team}/federate`
- Files today: `server/routes/environments/federate-where.njk`, `federation-answers.js`, `federate-questions.js`
- Parts: `govukBackLink`, `govukRadios` with hints, `govukButton`

Content (one-half column):

1. Team bar. Back link.
2. Caption: "{environment name}". `h1` as the legend: "Where will your code run?"
3. Radios:
   - "A service on the Core Delivery Platform (CDP)", hint "For example, flood-risk-api"
   - "An Azure service", hint "It must have a managed identity"
4. Green button: "Continue".

Behaviour:

- CDP: go to 13.
- Azure: go to today's principal ID and name questions, in the new layout, then 14.
- Error (sheet 33, frame 1): "Select where your code will run". Replace today's "Select where your application runs".

### 13 What is your CDP service called?

- Route: `.../connect/service`
- Files today: `server/routes/environments/federate-text.njk`, `federate-environments.njk`, `federation-answers.js`
- Parts: `govukBackLink`, `govukInput` (`govuk-input--width-20`), `govukButton`

Content (one-half column):

1. Team bar. Back link.
2. Caption: "{environment name}". `h1` as the label: "What is your CDP service called?"
3. Hint: "As it appears in the CDP portal, for example flood-risk-api."
4. Text input. `spellcheck="false"`, `autocapitalize="none"`.
5. Green button: "Continue".

Behaviour:

- "Which environments should trust your application?" is skipped while the team has one environment. Send that environment.
- Errors (sheet 33, frame 2):
  - empty: "Enter the name of your CDP service"
  - backend says no such service: "No CDP service is called {name}. Check the name in the CDP portal". Keep what the person typed in the box.

### 14 Check your answers (connect)

- Route: `.../connect/check`
- Files today: `server/routes/environments/federate-check.njk`
- Parts: `govukBackLink`, `govukSummaryList`, `govukButton`

Content (one-half column):

1. Back link. `h1`: "Check your answers"
2. Summary list: "Runs on" {CDP or Azure} with "Change"; "Service" {name} with "Change"; "Environment" {environment name}, no link.
3. Green button: "Connect".

### 15 Connected

- Route: `.../connect/done`
- Replaces: the end state of `/environments/{team}/federate/progress/{id}`
- Files today: `server/routes/environments/federate-progress.njk`
- Parts: `govukPanel` (blue)

Content (one-half column):

1. Blue panel. Title: "{application} is connected". Body: "to {environment name}".
2. `h2`: "What happens next"
3. "Your service can now call the models in {environment name}. There is no secret to store."
4. Link: "See an example call", to the code examples for this environment.
5. Link: "Go to {environment name}".

If connecting takes time, show the progress page first (as 10), then this page. Never say "has a passwordless credential".

### 16 Your client secret

- Route: `.../client-secrets/{id}/revealed`. Also the end of `.../client-secrets/new` and of rotate.
- Files today: `server/routes/teams/rotated.njk`, `server/routes/environments/client-secret-added.njk`, `server/routes/manage/revealed.njk`
- Parts: `govukWarningText`, `govukButton`, copy value component

Build the shared template in 6.12. For a key, the `h1` is "Your key" and the copy control is "Copy key".

### 17 Admin: teams

- Route: `/admin/teams`
- Files today: `server/routes/admin/teams.njk`
- Parts: `appSubNavigation`, `govukInput`, `govukSelect`, grey `govukButton`, `govukTable`, grey `govukTag`

Content:

1. Admin menu with Teams current. No breadcrumbs, no "Admin" caption.
2. `h1`: "Teams"
3. A GET form on one row: text input "Team name", select "Status" (first option "All"), grey button "Search".
4. Table: Team (link), Status, Environments, Members.
   - Status is plain text "Active". A grey tag for "Disabled" only.

Do not add a Models column.

### 18 Admin: team deployment

- Route: `/admin/deployments/{team id}/{env}`
- Files today: `server/routes/admin/deployment.njk`, `deployment-credential-rows.js`
- Parts: `govukTable`, red `govukTag`, grey `govukButton`

Content:

1. Admin menu with Team deployments current.
2. Caption: "{team name}". `h1`: "{environment name}".
3. Line: "{n} members." then links "View team" and "View activity".
4. `h2` "Models". Table: Model (bold), Status, Updated, Actions.
   - Status "Ready" as plain text. A failed row: red tag "Could not be set up", then the reason on a second line.
   - Actions are grey buttons: "Reconcile", and "Retry" on a failed row. Each button has hidden text naming the model.
5. `h2` "Client secrets". Rows: "Secret ending {last 4}", "Expires {date}" (left out if none), "Revoke" link.
6. `h2` "Connected applications". Rows: name, "CDP service" or "Azure service", "Remove" link.
7. `h2` "Stop this team’s access"
   - "This stops every client secret and connected application for this team in {environment name}. You’ll be asked for a reason. You can turn them back on."
   - Grey button: "Disable credentials". It starts the disable journey. The red button is on that journey's final page only.

Remove: "Deployment health", the "Needs attention" tag, the "Active" and "Ready to use" tags, "Never".
Change "1 of 3 places used" to "1 of 3 in use" (`deployment-credential-rows.js:43`).

### 19 Admin: audit log

- Route: `/admin/audit`
- Files today: `server/routes/admin/audit.njk`, `server/common/templates/partials/filter-bar.njk`, `audit-labels.js`
- Parts: `govukDetails`, `govukTable`, red `govukTag`, `govukPagination`

Content:

1. Admin menu with Audit log current.
2. `h1`: "Audit log"
3. `govukDetails` "Filter events" holding today's filter fields, labels above, with a grey button "Apply filters" and a link "Clear filters". It is open when any filter is on.
4. Table with 4 columns: When, Who, What happened, Team.
   - What happened: the event on the first line. The detail or reason on a second line in grey secondary text, with no "Reason:" prefix.
   - A red tag "Failed" before the event only when it failed. No "Done" tags.
   - Who is "System" for platform events.
5. `govukPagination`, as today.

Role and environment are filters only, not columns, until there is more than one environment.
Error: "The to date must be the same as or after the from date".

### 20 Admin: deploy the platform

- Route: `/admin/platform/{env}/deploy`
- Files today: `server/routes/admin/platform-deploy.njk`, `platform-deploy-check.njk`
- Parts: `govukBackLink`, `govukTable`, `govukWarningText`, `govukButton`, `govukRadios` (older releases)

Content:

1. Back link. Caption: "Platform deployments". `h1`: "Deploy to {environment name}".
2. Table with a header row: empty, "Running now", "Newest".
   - Row "Release": {running version}; "{newest version}, released {date}" then a link "See what changed (opens in new tab)".
   - Row "Settings": {running version}; "{newest version}" or "{version}, up to date".
3. Warning text: "This changes {environment name} for every team."
4. Green button: "Deploy release {newest version}". It starts the deployment, so this page is also the check page.
5. Link: "Choose an older release or settings". It opens a page with radios for the release and the settings version, then today's check page (summary list as 09, the same warning text).

States: already on the newest release and settings: no button. Show "{environment name} is up to date." and keep the link in 5.

Remove: the selects, the breadcrumbs, the Cancel link.

### 21 Model catalogue

- Route: `/models`
- Files today: `server/routes/models/index.njk`
- Parts: `govukTable`

Content:

1. `h1`: "Model catalogue"
2. Lead: "Models approved for use at Defra."
3. Table: Model (the only link in a row), Good for, For a team, On your own. The last two cells read "Yes" or "Not yet".
4. Grey secondary line under the table: "Every model runs in the UK or the EU."

Remove: the two buttons at the top, the filter, the per-row region text.

### 22 Model page

- Route: `/models/{model}`
- Files today: `server/routes/models/detail.njk`
- Parts: `govukBackLink`, `govukButton`, `govukSummaryList`, code examples component

Content:

1. Back link to `/models`. Caption: {provider}. `h1`: {model name}.
2. Lead: "Good for {good for text}."
3. Green button "Add to a team" and, beside it, a link "Try it on your own". As today, on the left. Show each only when the catalogue says the model is available that way.
4. `h2` "How you can use it". Summary list without actions:
   - "In a team": "A deployment for your team, in {region}."
   - "On your own": "A key for 7 days. Calls may run in the UK or the EU, so do not send OFFICIAL-SENSITIVE data."
   - "Version": "{version}. It will not change."
5. `h2` "Call it from your code". Today's code examples, unchanged, with the real endpoint from config and a placeholder for the key.

Remove: "Shared by the team through one client secret". Change "Pinned, so it will not change under you" to "It will not change".

### 23 Details

- Route: `/teams/{team}/details`
- Files today: `server/routes/teams/details.njk`, `change-detail.njk`
- Parts: `govukSummaryList`

Content:

1. Team bar, team menu with Details current. `h1`: "Details"
2. Summary list, as today:
   - "Team name": {name}
   - "Team ID": {slug}, with a second line in grey "Part of your gateway address. It cannot change."
   - "Service code": {code}, action "Change" (hidden text "service code")
   - "What the team does": {description}, action "Change" (hidden text "what the team does")

Remove "Not checked yet" under the service code, unless the page can say what is checked.
The two Change pages are layout only.

### 24 Help

- Route: `/help`
- Replaces: `/about`
- Files today: `server/routes/about/index.njk`
- Parts: a link list and the Defra support box

Content (two-thirds column):

1. `h1`: "Help"
2. Support box: `h2` "Contact the AI Platform team", then "Email AICapabilityAndEnablement@defra.gov.uk".

There are no Help guide pages. Do not build guide links or write guide content (D18).

### 25 Confirm an action that cannot be undone

Build the shared template in 6.11. Route for the drawn example: `.../client-secrets/{id}/rotate`.

### 26 Your key is ready

- Route: `/keys/new/ready`
- Replaces: `/connect/shared/credential`
- Files today: `server/routes/connect/shared/credential.njk`
- Parts: `govukPanel` (blue), `govukWarningText`, `govukSummaryList`, code examples component, `govukButton`

Content (one-half column):

1. Blue panel. Title: "Your key is ready". Body: {model name}.
2. Warning text: "Copy it now. To see it again, you’ll need to give a reason."
3. The key, with a "Copy key" control (6.12).
4. Summary list: "Endpoint", "Deployment name", "API version", "Limit" ("{n} requests a minute"), "Expires" ({date}). An SDK needs the first three, so keep them all.
5. `h2`: "Try it now". Today's code examples.
6. Green button at the end: "Go to your keys".

Change "Runs out" to "Expires" and "Rate limit" to "Limit".

### 27 Page not found and other errors

- Files today: `server/routes/error/index.njk`, `server/common/helpers/errors.js:87`, `server/routes/admin/admin-page.js`, `server/routes/teams/team-view.js`

Page not found (two-thirds column), the GOV.UK pattern:

1. `h1`: "Page not found"
2. "If you typed the web address, check it is correct."
3. "If you pasted the web address, check you copied the entire address."
4. "If the web address is correct or you selected a link or button, contact the AI Platform team." with "contact the AI Platform team" as a `mailto:` link to the team mailbox.

Changes:

- `errors.js:87` passes the status code as the heading. Pass a heading in words. Never show a status code as a heading.
- Unknown model and unknown team use this same page and wording, with status 404.
- 400 and 500: `h1` "Sorry, there is a problem with the service", then "Try again later." and the contact link. Never "Bad Request".
- 403 on admin pages: "Only platform admins can use this page".

---

## 9. States

### 9.1 Empty states (sheet 32)

- An empty section keeps its heading and says "None yet". No empty boxes, no zeros, no empty tables.
- On an empty page, the action that fills it is the green button.
- "Needs your attention" and "Recent changes" are left out, heading included, when empty.
- Someone in no team sees how to join one on Home.

| Page | Copy | Button |
|---|---|---|
| Home, not in a team | "You’re not in a team yet. Ask a team admin to add you, or create a team." | Grey: "Create a team" |
| Overview, no models | "Your team has no models yet." | Green: "Add a model" |
| Environment, no models | "None yet." | Green: "Add a model" |
| Environment, no client secrets | "None yet." | Grey: "Create a client secret" |
| Environment, no connected applications | "None yet." | Grey: "Connect an application" |
| Your keys, no keys | "You have no keys." | Green: "Try a model on your own" |
| Usage, nothing in the period | "No usage in {month}." | none |

### 9.2 Error states (sheet 33)

Validation errors:

- Show `govukErrorSummary` at the top of the main column, under the Back link and above the `h1`. Title "There is a problem". Show it even for one error.
- Each summary item links to the field in error.
- Show the same words in `errorMessage` on the field. The summary text and the field text match exactly.
- Prefix the page title with "Error: ".
- Keep what the person typed.

Data cannot load:

- Say so in one line where the data would be. Never show zeros, empty charts or empty tables in place of missing data.
- Usage: "Usage is not available right now. Try again in a few minutes."

A model could not be set up (`server/routes/connect/team/failed.njk`), in the one-half column:

1. Caption: "{environment name}". `h1`: "{model} could not be set up"
2. Lead: the reason, as today ("The deployment failed.").
3. `h2`: "If it fails again"
4. "Contact the AI Platform team and quote {reference}." with the first 5 words as a `mailto:` link. Leave out "and quote {reference}" if there is none.
5. `govukDetails` "Technical details", with today's content.

Do not show "Try again" to team users. Retry remains an admin operation (D19).

### 9.3 Error messages

| Page | When | Message |
|---|---|---|
| 01b | Nothing selected | Select what you want to do |
| 08 | Nothing selected | Select at least one model |
| 12 | Nothing selected | Select where your code will run |
| 13 | Empty | Enter the name of your CDP service |
| 13 | No such service | No CDP service is called {name}. Check the name in the CDP portal |
| Limits | Tokens out of range | Tokens a minute must be between {min} and {max} |
| Limits | Requests out of range | Requests a minute must be between {min} and {max} |
| Add a member | Empty | Enter a name or email address |
| Add a member | Already a member | {name} is already in this team |
| Any team select | Nothing selected | Select a team |
| Audit log | Dates the wrong way round | The to date must be the same as or after the from date |

Messages not in this table stay as they are today, if they follow the rules in section 5.

---

## 10. Words to change

| Today | Next | Where (under `src/`) |
|---|---|---|
| "Infradev" on team pages | Development | Every caller of `environmentRegistryName()` or `.registryName` outside `server/routes/admin/` (list below). Use `environmentName()`. Admin platform pages can keep the registry name |
| Client Secrets, Passwordless Credentials, Create Passwordless Credential | Client secrets, Connected applications, Connect an application | `server/routes/environments/partials/environment-status.njk` |
| Federated credentials, Federate, passwordless credential | connected application | `server/routes/admin/deployment.njk`, `server/routes/connect/team/ready.njk`, `server/routes/environments/federate-*.js` |
| Runs out, Stops working, ends 6e14 | Expires, Secret ending 6e14 | `server/routes/teams/rotated.njk`, `server/routes/connect/shared/credential.njk`, `server/routes/connect/controller.js`, `server/routes/environments/client-secret-added.njk` |
| Does not expire, Never | Leave the row out (D11) | `server/routes/environments/client-secrets-view.js` lines 47 and 268, `server/routes/admin/deployment.njk` line 106 |
| Near limit (tag on refused calls) | "{n} calls were refused for going over the limit" | `server/routes/usage/overview.njk` line 17 |
| Switch team | Change team | `server/routes/environments/overview.njk` line 28 |
| Deploy a model, Request access, Add models to a team | Add a model. Check page button: Add model | `server/routes/connect/start-controller.js`, `server/routes/connect/team/check.njk`, `server/routes/environments/overview.njk`, `environment-status.njk` |
| Environments, deployments and credentials | Environments | `server/routes/environments/controller.js`, `server/routes/teams/team.njk` |
| Are you sure you want to rotate / revoke…? | "Rotate the client secret ending {last 4}?" (6.11) | `server/routes/teams/client-secrets-controller.js`, `server/routes/manage/controller.js` |
| Yes, rotate the client secret / No, keep… | Red button "Rotate client secret" and a Cancel link | `server/routes/teams/rotate.njk` |
| Show the client secret | Goes (11) | `server/routes/connect/team/ready.njk` |
| On your own (free trial) | On your own | `server/routes/manage/credential.njk` |
| Team Admin, Platform Admin, Only a Platform Admin can use this page | Team admin, Platform admin, Only platform admins can use this page | `server/routes/admin/audit-labels.js`, `server/routes/admin/admin-page.js`, `server/routes/admin/members.js` |
| 404 as the heading | Page not found (27) | `server/common/helpers/errors.js` line 87 |
| Bad Request | Sorry, there is a problem with the service | `server/common/helpers/errors.js` |
| "Period :", "Team :" | Label above the box, no colon | `client/stylesheets/components/_filter-row.scss` line 40 |
| Choosing a period updates the page. With a keyboard, press Enter after choosing. | Goes. Add a Show button | `server/routes/usage/controller.js`, `server/routes/environments/usage-controller.js`, `server/routes/admin/usage.js` |
| About (Help page) | Help (24) | `server/routes/about` |
| Dates like 2026-12-16T10:42:36.601Z | 16 December 2026 | `server/routes/manage/credential.njk` |
| 1 of 3 places used (admin) | 1 of 3 in use | `server/routes/admin/deployment-credential-rows.js:43` |
| Choose a team from the list (and every other select) | Select a team | `server/routes/admin/*-query.js`, `server/routes/connect/team-schemas.js`, `server/routes/environments/federat*.js` |
| Select where your application runs | Select where your code will run | `server/routes/environments/federation-answers.js:16` |
| Enter your CDP service name | Enter the name of your CDP service | `server/routes/environments/federation-answers.js:39` |
| Technical details for the AI Platform team | Technical details | `server/routes/connect/team/failed.njk` |
| What you can do (failed page) | If it fails again | `server/routes/connect/team/failed.njk` |

Files outside `server/routes/admin/` that use the registry name today (20 callers):

```
server/routes/connect/start-controller.js
server/routes/connect/team-request-controller.js
server/routes/environments/application-controller.js
server/routes/environments/client-secret-add.js
server/routes/environments/client-secrets-view.js
server/routes/environments/environment-view.js
server/routes/environments/federate-check.js
server/routes/environments/federate-environments.js
server/routes/environments/federate-progress.js
server/routes/environments/federate-questions.js
server/routes/environments/federation-follow-up.js
server/routes/environments/federation-view.js
server/routes/environments/limits-controller.js
server/routes/environments/operation-view.js
server/routes/environments/set-up-controller.js
server/routes/environments/usage-controller.js
server/routes/teams/client-secrets-controller.js
server/routes/teams/models-controller.js
server/routes/teams/overview-tab.js
server/routes/usage/usage-pages.js
```

After the change, this search returns no team-facing result:
`grep -rnE "environmentRegistryName\(|\.registryName" src --include=*.js --include=*.njk | grep -v routes/admin/`
(the helper's own definition in `server/common/helpers/environment-names.js` stays).

---

## 11. Accessibility

The portal must meet WCAG 2.2 AA. It is a staff service and the same duty applies.

- One `h1` a page. Headings go down in order: `h1`, `h2`, `h3`.
- Every page has a unique `<title>` (6.14).
- Each menu is a `<nav>` with its own `aria-label`: "Menu", "Team", "Admin". The current item has `aria-current="page"`.
- Radios and checkboxes sit in a `fieldset`. On a question page the legend is the `h1`.
- Every input has a visible label. Hints are tied with `aria-describedby` (the macros do this).
- Row links and buttons that repeat ("View", "Remove", "Change", "Copy", "Reconcile") carry visually hidden text that names the row.
- Charts are `aria-hidden="true"` and their numbers are in a table on the same page.
- Colour is never the only signal. A tag always has words. A chart always has values.
- Text contrast is at least 4.5 to 1. The blue panel is 5.2 to 1. Chart blue on white is 10.24 to 1.
- Focus is visible on every control and is not hidden behind the header or team bar.
- Nothing submits or changes on select or on focus.
- The page works at 200% and 400% zoom and at 320px wide with no sideways scroll, except inside wide tables, which scroll in their own container.
- The page works with keyboard only and with JavaScript off.
- Links that open a new tab say "(opens in new tab)".
- Copy controls announce the result in an `aria-live="polite"` region, for example "Copied".
- Keep the session timeout warning as it is.

---

## 12. Not in this spec

- Phone layouts are not drawn. Use GOV.UK responsive behaviour and check at 320px.
- Not drawn, take the new layout only: Set up Test, Azure principal ID and name pages, admin team detail, the disable journey, the platform list, operation progress, the "older release" page.
- Guide content for Help.
- No frontend-only change for D15 or D19. Adding team retry or storing team-deployment purposes would require separate backend decisions.
- Welsh.
- No change to sign-in, sign-out, session timeout, cookies or privacy pages beyond the layout.

---

## 13. Tests and definition of done

For every work package:

- [ ] `npm run lint` passes (ESLint and stylelint).
- [ ] `npm test` passes. Coverage does not drop.
- [ ] Unit tests in `tests/unit/server/routes/...` are updated for each changed controller and view: headings, button text, link text, and that removed text is gone.
- [ ] Each redirect has a test for status and target.
- [ ] Each new validation message has a test, including the error summary and the "Error: " title.
- [ ] Each empty state and each "cannot load" state has a test.
- [ ] Tests use `data-testid` hooks as today. Keep existing ones where the element still exists.
- [ ] No "Infradev", "passwordless", "federat", "Runs out", "Request access", "Switch team" in team-facing templates. Add a test that fails if any of these strings returns.
- [ ] No `justify-content: flex-end` on button groups.
- [ ] No test or fixture holds personal data or a real secret (2.1).
- [ ] Checked by hand: keyboard only, 200% zoom, JavaScript off, and an automated check (axe or similar) on each changed page.
- [ ] Compared with the sheet for each changed page.
- [ ] `docs/plans/` updated as the README there asks.
- [ ] If the agents repo is in use: run its `aip-gds-ui` and `aip-validate` skills on the change.

Definition of done for the whole build:

- [ ] Every row in the route map (7.3) is done or has a redirect.
- [ ] Every string in section 10 is changed.
- [ ] The rules on sheet 31 are added to the `aip-gds-ui` agent skill, so later builds are checked against them.

---

## 14. Work packages

One pull request each, in this order.

| No | Work package | Sheets | Depends on |
|---|---|---|---|
| 1 | Layout and chrome: page width, header, top menu text, footer, no phase banner, no breadcrumbs, buttons left, filter labels, blue panel, team bar and dated list components, error pages (27) | 00, 27 | None |
| 2 | Words: every row in section 10 that does not need a route change. `environmentName()` on team pages | 30 | 1 |
| 3 | Team routes: environment slug helpers, `/teams/{team}/environments/...`, team menu with 5 items, redirects, top menu hrefs | 28, 29 | D21 (tree test) |
| 4 | Team home pages: Home, Get started, Your teams, Overview, Environment, Members, Details | 01, 01b, 02, 03, 04, 05, 23 | 3 |
| 5 | Usage as one page | 06 | 3 |
| 6 | Your keys, new key journey, key ready | 07, 26 | 1 |
| 7 | Add a model journey | 08, 09, 10, 11 | 3, D15, D16 |
| 8 | Connect journey | 12, 13, 14, 15 | 3, D15 |
| 9 | Shared secret page and shared confirm page | 16, 25 | 3 |
| 10 | Model catalogue, model page, Help | 21, 22, 24 | 1 |
| 11 | Admin pages | 17, 18, 19, 20 | 1 |
| 12 | Empty and error states not yet covered, then remove dead components and styles | 32, 33 | 4 to 11 |
| 13 | Add the rules to the `aip-gds-ui` skill | 31 | 12 |

Work packages 1 and 2 are low risk and can ship first.

---

## 15. Test the team menu first (sheet 34)

Before work package 3, test the team menu with 5 developers who use the portal. Use a tree test tool, or the menus on paper.

Pass: 4 of 5 go straight to the expected place for each task.

| Task | Where we expect people to go |
|---|---|
| Find the client secret your team uses in Development | Teams, your team, Environments, Development |
| See how many tokens your team used this month | Teams, your team, Usage |
| Add a colleague to your team | Teams, your team, Members |
| Change how many calls your team can make a minute | Teams, your team, Environments, Development |
| See who last changed your team’s models | Teams, your team, Overview |
| Try GPT-4o on your own | Model catalogue, GPT-4o |

How we will know the build worked. Take starting numbers before release:

- Time from sign-in to a first working call: down.
- Questions to the team about credentials: down.
- Add a model finished without help: up.

---

## 16. Sheets

| Sheet | File | Shows |
|---|---|---|
| A0 | `A0-what-changes.png` | Summary |
| 00 | `00-every-page.png` | Layout |
| 01 | `01-home.png` | Home |
| 01b | `01b-get-started.png` | Get started |
| 02 | `02-your-teams.png` | Your teams |
| 03 | `03-overview.png` | Team overview |
| 04 | `04-development.png` | Environment page |
| 05 | `05-members.png` | Members |
| 06 | `06-usage.png` | Usage |
| 07 | `07-your-keys.png` | Your keys |
| 08 | `08-which-models.png` | Which models do you need? |
| 09 | `09-check-model.png` | Check your answers |
| 10 | `10-setting-up.png` | Setting up a model |
| 11 | `11-model-ready.png` | Model ready |
| 12 | `12-where-code-runs.png` | Where will your code run? |
| 13 | `13-cdp-service.png` | What is your CDP service called? |
| 14 | `14-check-connect.png` | Check your answers |
| 15 | `15-connected.png` | Connected |
| 16 | `16-client-secret.png` | Your client secret |
| 17 | `17-admin-teams.png` | Admin: teams |
| 18 | `18-admin-team-deployment.png` | Admin: team deployment |
| 19 | `19-admin-audit-log.png` | Admin: audit log |
| 20 | `20-admin-deploy-platform.png` | Admin: deploy the platform |
| 21 | `21-model-catalogue.png` | Model catalogue |
| 22 | `22-model-page.png` | Model page |
| 23 | `23-details.png` | Details |
| 24 | `24-help.png` | Help |
| 25 | `25-confirm.png` | Confirm an action |
| 26 | `26-key-ready.png` | Your key is ready |
| 27 | `27-page-not-found.png` | Page not found |
| 28 | `28-every-page-people-and-teams.png` | Route map, part 1 |
| 29 | `29-every-page-environments-usage-admin.png` | Route map, part 2 |
| 30 | `30-words-to-change.png` | Words to change |
| 31 | `31-standards.png` | Rules and sources |
| 32 | `32-empty-states.png` | Empty states |
| 33 | `33-error-states.png` | Error states |
| 34 | `34-test-the-team-menu.png` | Tree test |

The sheets use made-up names and values. Do not copy them into code or fixtures.

---

## 17. The rules we used (sheet 31)

| What we did | Where it comes from | Link |
|---|---|---|
| Buttons start at the left. One green button a page. | GOV.UK Design System, Button | https://design-system.service.gov.uk/components/button |
| Button text says what happens. | GOV.UK Design System, Button | https://design-system.service.gov.uk/components/button |
| Red buttons only on the final step of something serious. | GOV.UK Design System, Button (warning buttons) | https://design-system.service.gov.uk/components/button |
| Back link or breadcrumbs, never both. | GOV.UK Design System, Back link | https://design-system.service.gov.uk/components/back-link |
| Tags for exceptions. Grey for Disabled. | GOV.UK Design System, Tag | https://design-system.service.gov.uk/components/tag |
| Radios before selects. | GOV.UK Design System, Select | https://design-system.service.gov.uk/components/select |
| A wider page, with text kept to two-thirds. | GOV.UK Design System, Layout | https://design-system.service.gov.uk/styles/layout |
| One thing per page on question pages. | GOV.UK Design System, Question pages | https://design-system.service.gov.uk/patterns/question-pages |
| Error summary and error message. | GOV.UK Design System, Error summary, Error message | https://design-system.service.gov.uk/components/error-summary |
| Page not found wording. | GOV.UK Design System, Page not found pages | https://design-system.service.gov.uk/patterns/page-not-found-pages |
| Team bar and menus. | MOJ Design System, organisation switcher and sub navigation | https://design-patterns.service.justice.gov.uk/components/organisation-switcher |
| Chart colour, and not relying on colour. | Government Analysis Function, colours in charts | https://analysisfunction.civilservice.gov.uk/policy-store/data-visualisation-colours-in-charts |
| Chart data also as a table. | Defra digital service manual | https://digital.defra.gov.uk/service-manual |
| Hero band, dated list, support box. | Defra AI toolkit | https://digital.defra.gov.uk/ai-toolkit |

Where we differ from GOV.UK, on purpose:

| What | The standard | Why |
|---|---|---|
| Page width 1,280px | GOV.UK default is 1,020px | Tables and charts need the room. Text stays at two-thirds. |
| No phase banner | GOV.UK expects one in alpha and beta | 5 stacked bands with the team bar. Feedback moves to the footer. An assessment may ask. |
| Blue confirmation panel | GOV.UK's panel is green | It sits under the Defra green menu. White on `#1D70B8` is 5.2 to 1. |
| Team bar with a grey fill | The MOJ switcher is white with a bottom border | Chosen deliberately (D23). |
