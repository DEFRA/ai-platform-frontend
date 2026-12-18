# 01 Portal journeys (routes 0 to 3)

What a person can do in the portal today. Every item is built and merged. The flow itself is in
[ui-flow-three-routes.md](../../flat-design-updates/v1/ui-flow-three-routes-v1.md); the tiers behind it are in
[02 Research tier](02-research-tier.md) and [03 Team tier](03-team-tier.md).

| Route | What it covers                                                                | Built                        |
| ----- | ----------------------------------------------------------------------------- | ---------------------------- |
| 0     | Home page `/`, the shared entry point                                         | 29 Sept 2026                 |
| 1     | Research tier: browse models, request a personal key, manage it               | 22 Sept 2026                 |
| 2     | Team tier: create or pick a team, request dedicated models for it             | 23 Sept 2026 (refactored 25) |
| 3     | Team tier: join a team that already has access, role rules, rotate and revoke | 25 Sept 2026                 |
| -     | Flat Defra design (header, navigation, footer, tables, label formatting)      | 29 Sept 2026                 |
| -     | Portal to-be design, chunk C0 (layout, chrome, words, shared components)      | 15 Dec 2026 (on a branch)    |
| -     | Portal to-be design, chunk C3 (Your keys, catalogue, model page, Help)        | 16 Dec 2026 (on a branch)    |

## Sign in

- Defra Entra ID through OIDC (`openid-client`), refused outside the allowed email domains (`defra.gov.uk` and
  `defra.onmicrosoft.com`, an exact match with no regard to case, no subdomains, never a guest: `idp` for another
  tenant, `acct` other than 0, or an `#EXT#` name; see `ALLOWED_EMAIL_DOMAINS` and "Who can sign in" in the README),
  session held server-side (`@hapi/yar`, `maxCookieSize: 0`).
- A person is keyed on the immutable Entra `oid` and `tid`. Email is for display only and is **not unique**,
  so never look a person up by email. Every GitOps change is attributed to `entra:{oid}`.

## Pages

| Page                                   | Does                                                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `/`                                    | Start page. Signed in: a green band with "Get started", what needs attention, Your teams and a "Need help?" box. Signed out: the green band alone, with a "Get started" that signs in. |
| `/models`, `/models/{slug}`            | Model catalogue (Yes or Not yet for a team and on your own) and model page, with unavailable models shown with their reason. |
| `/keys/new` to `/keys/new/ready`       | Get a key: model, purpose and terms, check, then the key on a blue panel (copy it, see it again with a reason). |
| `/start`, `/start/team`                | Get started: add models to a team or try one on your own; which team, when there are several.         |
| `/teams/{team}/environments/{env}/add-model/*` | Add models to a team in an environment: which models, what for, check, setting up, ready or failed. No client secret is shown. |
| `/teams`, `/teams/new`, `/teams/{id}`  | Your teams (a table; never skipped), create a team, a team's Overview, members and roles, service code.   |
| `/keys`                                | Your keys: a table of the person's own keys (expires, renewals left, View, Renew, Revoke), and what a key has used in the last 7 days. |
| `/keys/{id}` and `/view`               | Key detail, renew, revoke on its own confirm page, and an audited re-reveal with a required reason.   |
| `/help`                                | Help: how to contact the AI Platform team. There are no guides.                                       |

## Rules worth knowing

- Research keys are **renewed**, never rotated. Team secrets are **rotated**, never renewed. Rotate issues a new
  secret without changing expiry or the renewal count.
- Only a team Admin can rotate or revoke the team credential; a Member sees status only.
- Another team's credential returns `404`, not `403`, so its existence is not disclosed.
- A new request for a model whose key has `expired` is refused with `409 credential-expired-use-renew`.
- A key that never finished issuing is not listed as usable on `/keys`.
- A journey belongs to the person who started it and is dropped for anyone else; sign-out ends the whole session.
- Every posted form greys out its buttons while it waits for the server, and the pressed one shows a spinner
  (`src/client/javascripts/submit-lock.js`), so a slow renew or issue cannot be repeated by clicking again.

## Portal to-be design, chunk C0

Built on branch `feat/ui-c0-foundation` (15 Dec 2026), from [the v4 spec](../../flat-design-updates/v4/portal-to-be-build-spec.md). Every page gets:

- The 1,280px layout, a centred service name, a sticky footer, no phase banner and no breadcrumbs, and a Back link slot (`{% block beforeContent %}`).
- The top menu Teams, Environments, Usage, Model catalogue, Your keys, Help (and Admin), and a footer with Give feedback and the team mailbox (`supportEmail`).
- Error pages in words: Page not found with its three lines, and "Sorry, there is a problem with the service" for 400 and 500.
- Plain words: Development (never Infradev) on team pages, Connected applications, Add a model, Secret ending, Expires (left out when there is none), Change team. A test fails if a banned word returns to a team-facing template (`tests/unit/server/banned-words.test.js`).
- Shared components, built once: `team-bar`, `dated-list`, `confirm-action`, `show-secret`, and a blue `app-panel--blue` confirmation panel.

Not yet: team routes, the team menu, redesigned team pages and Usage as one page (see [remaining.md](../remaining.md), "Portal to-be design"). Admin pages lose only their breadcrumbs.

## Portal to-be design, chunk C3

Built on branch `feat/ui-c3-keys-catalogue-help` (16 Dec 2026), from the same spec. Old addresses answer a 301 for one release, keeping the query: `/manage` and `/manage/credentials/{id}...` go to `/keys`, `/connect/shared/*` to `/keys/new/*`, `/about` to `/help`. Posted forms use the new addresses.

- Your keys (`/keys`): the lead takes its days and renewals from the backend; a table (Model, Expires, Renewals left, row links with the key named in hidden text); a grey "Try another model"; for the key chosen, a table of the last 7 days against the daily allowance. A Key select with a grey Show button appears with more than one key and never submits on its own. With no key: "You have no keys." and a green "Try a model on your own".
- The new key journey (`/keys/new`, `/details`, `/check`, `/ready`) keeps the purpose question, which is stored. "Your key is ready" is the shared `show-secret` page under a blue panel, with Endpoint, Deployment name, API version, Limit and Expires, and the code examples. Seeing a key again asks for a reason first and ends on the same page (`pages/show-secret`). Revoke is the shared `confirm-action` page (`pages/confirm-action`): a red "Revoke key", a Cancel link, no radios.
- Model catalogue (`/models`): Model, Good for, For a team, On your own (Yes or Not yet), with no buttons or filter. The model page says "In a team", "On your own" and "Version. It will not change." and offers each action only when it is available.
- Help (`/help`): the contact box only (no guides, D18).
- Team client secrets still use their own revealed and revoke pages until chunk C1d moves them onto the shared pages.

## Where the code is

- Frontend: `src/server/routes/{home,models,connect,teams,keys,help,sign-in}/`, labels in
  `src/config/nunjucks/filters/format-label.js`, row shaping in `keys/access-view.js`, navigation in
  `src/config/nunjucks/context/build-navigation.js`.
- Backend: `src/routes/` and `src/services/` for `users`, `models`, `credentials`, `teams`, `team-deployments`.
- Design: `docs/flat-design-updates/v1/build-spec-v1.md` and `_govuk-frontend.scss`.
