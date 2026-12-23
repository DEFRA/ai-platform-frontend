# Plans

What is built, and what is left, in two places only.

| Where                        | Holds                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| [implemented/](implemented/) | One file per category of built work. Read these to learn how a feature works today. |
| [remaining.md](remaining.md) | Every feature not yet built, in one file, by category.                              |

## Implemented

| File                                                                                 | Category                     | What it covers                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------ | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [01-portal-journeys.md](implemented/01-portal-journeys.md)                           | Portal journeys              | Routes 0 to 3, sign-in, pages, flat Defra design, the to-be layout and shared components (C0), Your keys, the catalogue and Help (C3) |
| [02-research-tier.md](implemented/02-research-tier.md)                               | Research tier                | Personal API keys, real Azure, Key Vault, environments, Infradev IaC                                                                                                                                |
| [03-team-tier.md](implemented/03-team-tier.md)                                       | Team tier                    | Teams and roles, dedicated models, GitOps provisioning, status, client secrets, add a member from the directory                                                                                     |
| [04-catalogue-and-gateway.md](implemented/04-catalogue-and-gateway.md)               | Catalogue and gateway        | Catalogue from `ai-platform-infra`, hosting and gateway shape, gateway authorisation layers (B23)                                                                                                   |
| [05-platform-and-gitops-pipeline.md](implemented/05-platform-and-gitops-pipeline.md) | Platform infrastructure      | The repositories and the GitOps worker, how a change flows (B28), Infradev, CDP dev, operating notes                                                                                                |
| [06-shared-services-and-security.md](implemented/06-shared-services-and-security.md) | Shared services and security | Idempotency, audit, locks, backfills, security baseline, federated auth, portal sign-in (B27), session renewal                                                                                      |
| [07-environments-and-deployments.md](implemented/07-environments-and-deployments.md) | Environments and deployments | The Environments section (B30), under `/teams/{team}/environments` (C1a): list, an environment's page, deploy, limits, progress, the team menu; add a model and connect an application in an environment's address (C1b); the Environments list and an environment's page as sections (C1c); client secrets, rotate, revoke and the remove pages in an environment's address (C1d); B18's applications and connection details |
| [08-platform-admin.md](implemented/08-platform-admin.md)                             | Platform admin               | The Admin area's Teams, Team deployments, Platform deployments and Audit log tabs, disable and enable a team, and what a team sees when its credentials are disabled (B31 in part; B24 P7a and P7b) |

## Remaining

[remaining.md](remaining.md): identity and credentials (B18, B15, the Graph switch-on), limits and reporting (B17, B19), observability (B20 to B22),
research tier follow-ups, quality and delivery, platform operations, the portal to-be design (chunks after C0), and the discovery-docs
record.

## Keeping this current

- When a feature is built, move its entry from `remaining.md` into the matching `implemented/` file (add a new numbered
  file for a new category), date it, and update the tables above.
- When a feature is left out on purpose, say so in `remaining.md` ("deferred, not removed") rather than deleting it.
- Link, do not copy: design direction is in `ai-platform-discovery-docs`, acceptance criteria are its `build-stories.md`.

The source UI flow is [../flat-design-updates/v3/build-plan.md](../flat-design-updates/v3/build-plan.md), and the to-be design is [../flat-design-updates/v4/portal-to-be-build-spec.md](../flat-design-updates/v4/portal-to-be-build-spec.md); the one-page index for new joiners is
[implemented/implemented-features.md](implemented/implemented-features.md).
