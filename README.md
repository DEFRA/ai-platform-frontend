# ai-platform-frontend

[![Security Rating](https://sonarcloud.io/api/project_badges/measure?project=DEFRA_ai-platform-frontend&metric=security_rating)](https://sonarcloud.io/summary/new_code?id=DEFRA_ai-platform-frontend)
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=DEFRA_ai-platform-frontend&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=DEFRA_ai-platform-frontend)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=DEFRA_ai-platform-frontend&metric=coverage)](https://sonarcloud.io/summary/new_code?id=DEFRA_ai-platform-frontend)

Core delivery platform Node.js Frontend Template.

- [Documentation](#documentation)
- [Requirements](#requirements)
  - [Node.js](#nodejs)
- [Server-side Caching](#server-side-caching)
- [Redis](#redis)
- [How to set up local development](#how-to-set-up-local-development)
  - [Mock vs live at a glance](#mock-vs-live-at-a-glance)
  - [.env: mock vs live](#env-mock-vs-live)
- [Local Development](#local-development)
  - [Who can sign in](#who-can-sign-in)
  - [Production](#production)
  - [Npm scripts](#npm-scripts)
  - [Update dependencies](#update-dependencies)
  - [Formatting](#formatting)
    - [Windows line breaks](#windows-line-breaks)
- [Docker](#docker)
  - [Development image](#development-image)
  - [Production image](#production-image)
  - [Docker Compose](#docker-compose)
  - [Dependabot](#dependabot)
  - [SonarCloud](#sonarcloud)
- [Licence](#licence)
  - [About the licence](#about-the-licence)

## Documentation

- [Implemented features](docs/plans/implemented/implemented-features.md) — what's been built so far across this repo and
  `ai-platform-backend-api`, for new joiners.
- [UI flow build plan (v2 and v3)](docs/flat-design-updates/v3/build-plan.md) and the per-route plans in
  [docs/plans/](docs/plans/) — the authoritative design/build detail behind the journey.

## Requirements

### Node.js

Please install Node Version Manager [nvm](https://github.com/creationix/nvm)

To use the correct version of Node.js for this application, via nvm:

```bash
cd ai-platform-frontend
nvm use
```

## Server-side Caching

We use Catbox for server-side caching. By default the service will use CatboxRedis when deployed and CatboxMemory for
local development.
You can override the default behaviour by setting the `SESSION_CACHE_ENGINE` environment variable to either `redis` or
`memory`.

Please note: CatboxMemory (`memory`) is _not_ suitable for production use! The cache will not be shared between each
instance of the service and it will not persist between restarts.

Sessions are always held in this cache (the cookie carries only a session id), so a person, a half-made request and a
client secret awaiting display never sit in the browser, and signing out ends the session for good. The session ID is
renewed at sign-in, and a session ends after 30 minutes without a request from the person (a page polling for its status
in the background does not count) or 8 hours after sign-in
(`SESSION_IDLE_TIMEOUT_MS`, `SESSION_MAX_AGE_MS`). With JavaScript a dialog warns `SESSION_WARNING_LEAD_MS` (2 minutes)
before the end and lets the person stay signed in; without it the next request goes to the signed-out page. Signed-in
pages are sent with `Cache-Control: no-store`.

## Redis

Redis is an in-memory key-value store. Every instance of a service has access to the same Redis key-value store similar
to how services might have a database (or MongoDB). All frontend services are given access to a namespaced prefixed that
matches the service name. e.g. `my-service` will have access to everything in Redis that is prefixed with `my-service`.

## Backend API calls

Backend API calls through `api-client.js` have a 30-second timeout for slow platform pages; the value is kept and
revisited once the call lines (below) show real read times. A network failure or timeout remains
`502 upstream-unavailable`. This is per backend call, not per page.

## Logs, metrics and the request summary

Every call to another system goes through `observe(system, operation, fn)`
([`observability/observe.js`](src/server/common/helpers/observability/observe.js)): the backend (`backend.get`,
`backend.post` and so on, from `api-client.js`), Entra token requests (`entra.client_credentials`,
`entra.refresh_token`) and the Redis session store (`redis.get`, `redis.set`, `redis.drop`). Each call writes one ECS
line when it ends: `debug` when faster than `LOG_SLOW_CALL_MS` (default `1000`; `0` logs every call at `info`), `info`
when slower, `warn` when it failed. The line holds `event.action`, `event.duration` (nanoseconds),
`event.outcome`, `event.reason` on a failure, `http.response.status_code` and `error.type`/`error.code`; never a path,
body, token, session id or error message. A 4xx answer from the backend other than 401 is the backend's answer, not a
failed call.

Each call that reaches the other system also records `callDuration` (whole milliseconds) and `callCount` through
`@defra/cdp-metrics`, with the dimensions `operation` and `outcome` only. The frontend records them always, through
its own `Metrics` object, whatever the environment; the backend switches them on
with `ENABLE_METRICS` and the worker takes a client from its scope, so only this wiring differs between the three
services. When a page request ends it writes one `info` line,
`event.action` `request.summary`, with the whole request in `event.duration` and each system's calls and time in the
message (`Request summary: backend 5 calls 820 ms; redis 4 calls 6 ms`); a request with no calls (a health check, a
static file) writes none. Static files and the favicon skip the session (`plugins.yar.skip`), so they make no
`redis.get` call even with a session cookie. The field contract is design G
[`#portal-telemetry` and `#request-summary`](https://github.com/DEFRA/ai-platform-discovery-docs/blob/main/src/content/design-observability.md).
Only fields on CDP's ingestion allow-list are used; a new system or field goes into that contract first.

How a call is judged is the same in all three services: the status is read from `status`, then from an AWS
`$metadata.httpStatusCode`, on the answer (a fetch `Response`) or on the thrown error itself, never from an error's
`statusCode` (the answer our own code gives) or from a wrapped error; a timeout, abort or refused connection in the
error or the two errors it wraps (`cause`, three levels) gives the reason `timeout`, `aborted` or
`network`; a thrown status counts as a success only when the call site's `isExpectedStatus` says so. `error.code` is
a code such as `ETIMEDOUT`, read from the error itself, else from its direct `cause`; a numeric code is kept as text,
except a `DOMException`'s legacy number (23 for a timeout) and any code on a call that timed out, which are never
logged. A system name is one word with no dot and an operation is lowercase words joined by dots; any other name never
stops a call: it runs and is logged as `{system}.invalid` (`unknown.invalid` when the system is no word, a dotted
system included), with one warning per process that does not repeat the name.

### Saved searches and the Grafana panel

The saved searches for CDP's OpenSearch (slow calls, failed calls, request summaries) and the Grafana `callDuration`
p95 panel by `operation` are the same for the frontend and the backend; they are in the backend README's
[Logs and metrics](https://github.com/DEFRA/ai-platform-backend-api/blob/main/README.md#logs-and-metrics) section.
Use the same queries here, in the frontend's log group.

## Proxy

We are using forward-proxy which is set up by default. Services are automatically configured with the proxy environment variables when deployed.

Node.js 24 uses these variables to route outbound HTTP(S) requests through the proxy:

NODE_USE_ENV_PROXY=1
HTTPS_PROXY=...
NO_PROXY=...

No additional proxy configuration is required in the service.

## How to set up local development

The same guide, with each repo's own `.env`, is in the
[frontend](https://github.com/DEFRA/ai-platform-frontend#how-to-set-up-local-development),
[backend](https://github.com/DEFRA/ai-platform-backend-api#how-to-set-up-local-development) and
[worker](https://github.com/DEFRA/ai-platform-worker#how-to-set-up-local-development) READMEs. The stack is
MongoDB `:27017` ← backend `:3001` ← frontend `:3000`, plus the mock sign-in provider `:3100`. The worker `:3002` is
only needed to test real GitOps. Start them in this order: MongoDB, the mock sign-in provider (mock mode only), backend,
frontend.

1. **Prerequisites:** Node.js 24 (`nvm use`) and Docker. Run `npm install` (and `npm run git:hooks`, optional).
2. **MongoDB** is used by the backend only. Start it first (more in the
   [backend guide](https://github.com/DEFRA/ai-platform-backend-api#1-local-mongodb-in-docker)):
   `docker run -d --name aip-mongo -p 27017:27017 -v aip-mongo-data:/data/db mongo:7.0.28`
3. **Create `.env`** in the repo root (gitignored) from the table below. `npm run dev` and `npm run dev:mock-oidc` load it.
   Restart after any change, and sign out and in again to get a new token.

### Mock vs live at a glance

|                 | All mock (no Azure, GitHub or AWS access)                                                                                                           | Live (real Entra ID)                                                                                                                          |
| :-------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| Start, in order | MongoDB, `npm run dev:mock-oidc`, backend ([mock `.env`](https://github.com/DEFRA/ai-platform-backend-api#mock-vs-live-at-a-glance)), `npm run dev` | MongoDB, backend ([live `.env`](https://github.com/DEFRA/ai-platform-backend-api#mock-vs-live-at-a-glance)), `npm run dev` (no mock provider) |
| You sign in as  | the fixed user `dev.user@defra.gov.uk`                                                                                                              | yourself, against the dev instance's registrations                                                                                            |
| Needs           | nothing external; the mock issues Entra-shaped tokens signed with keys it serves at `/jwks`, and is refused in production                           | the two Entra app registrations (below), a member (not guest) account on an allowed email domain                                              |
| IDs must match  | the backend's `PORTAL_AUTH_*` use the same three mock IDs                                                                                           | backend `PORTAL_AUTH_AUDIENCE` is `AZURE_API_CLIENT_ID`; `PORTAL_AUTH_CLIENT_ID` is `AZURE_CLIENT_ID`                                         |

Live also needs the frontend registration to list `http://localhost:3000/auth/callback` as a redirect URI, and the API
registration to have the access token optional claims `idtyp` (with `include_user_token`), `acct` and `email`; without
`idtyp` the backend refuses the token and sign-in shows "You cannot sign in with this account" (see
[Who can sign in](#who-can-sign-in)). Keep the secret out of git.

### .env: mock vs live

Set these (leave unset or blank any that show a dash):

| Variable               | All mock                               | Live                         | Notes                                                                                                                        |
| :--------------------- | :------------------------------------- | :--------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| `OIDC_MOCK_ISSUER_URL` | `http://localhost:3100`                | -                            | Setting it switches sign-in to the mock; it must be unset for live, and is ignored in production                             |
| `AZURE_TENANT_ID`      | `22222222-2222-4222-8222-222222222222` | Entra tenant ID              | Required                                                                                                                     |
| `AZURE_CLIENT_ID`      | `33333333-3333-4333-8333-333333333333` | `app-aip-portal` client ID   | Required; the backend's `PORTAL_AUTH_CLIENT_ID`                                                                              |
| `AZURE_API_CLIENT_ID`  | `44444444-4444-4444-8444-444444444444` | `api-aip-portal` client ID   | Required; the backend's `PORTAL_AUTH_AUDIENCE`                                                                               |
| `AZURE_CLIENT_SECRET`  | `mock-secret`                          | frontend registration secret | Required with `client-secret`                                                                                                |
| `AZURE_AUTH_METHOD`    | `client-secret`                        | `client-secret`              | Default outside production, accepted only with `APP_BASE_URL` on `localhost`. Deployed instances use `federated` (no secret) |
| `API_BASE_URL`         | `http://localhost:3001`                | `http://localhost:3001`      | The backend; the default                                                                                                     |
| `APP_BASE_URL`         | `http://localhost:3000`                | `http://localhost:3000`      | Builds the sign-in redirect; the default                                                                                     |

Optional. These are the other variables a local `.env` can hold; the values shown are the local defaults, so you can
leave them all out:

| Variable                    | Local value                                 | Notes                                                                                                                                  |
| :-------------------------- | :------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                  | `development`                               | Anything but `production`; production turns on Redis, secure cookies and ECS logs                                                      |
| `HOST`, `PORT`              | `0.0.0.0`, `3000`                           |                                                                                                                                        |
| `STATIC_CACHE_TIMEOUT`      | `604800000`                                 | One week, in ms                                                                                                                        |
| `ASSET_PATH`                | `/public`                                   |                                                                                                                                        |
| `LOG_ENABLED`               | `true`                                      |                                                                                                                                        |
| `LOG_LEVEL`                 | `info`                                      |                                                                                                                                        |
| `LOG_SLOW_CALL_MS`          | `1000`                                      | A call to another system this slow or slower is logged at `info`, a faster one at `debug`; `0` logs every call at `info`               |
| `LOG_FORMAT`                | `pino-pretty`                               | `ecs` in production                                                                                                                    |
| `HTTP_PROXY`                | blank                                       | Leave blank locally                                                                                                                    |
| `ENABLE_SECURE_CONTEXT`     | `false`                                     |                                                                                                                                        |
| `TRACING_HEADER`            | `x-cdp-request-id`                          |                                                                                                                                        |
| `ALLOWED_EMAIL_DOMAINS`     | `defra.gov.uk,defra.onmicrosoft.com`        | Keep the same as the backend's `DIRECTORY_ALLOWED_DOMAINS`                                                                             |
| `RESEARCH_ENVIRONMENT`      | `infradev`                                  | Must match the backend's; wording only                                                                                                 |
| `TEAM_ENVIRONMENTS`         | `infradev`                                  | Must match the backend's; wording only                                                                                                 |
| `GATEWAY_BASE_URLS`         | JSON of gateway hosts, keyed by environment | `{"infradev":"https://apim-aip-infradev.azure-api.net","sandbox":"https://deploytestdefra.azure-api.net"}`; shown in code samples only |
| `SESSION_CACHE_ENGINE`      | `memory`                                    | `redis` for Redis (see below)                                                                                                          |
| `SESSION_CACHE_NAME`        | `session`                                   |                                                                                                                                        |
| `SESSION_CACHE_TTL`         | `28800000`                                  | 8 hours, in ms                                                                                                                         |
| `SESSION_COOKIE_TTL`        | `28800000`                                  | 8 hours, in ms                                                                                                                         |
| `SESSION_COOKIE_PASSWORD`   | a built-in password                         | Must be at least 32 characters                                                                                                         |
| `SESSION_COOKIE_SECURE`     | `false`                                     | `true` in production                                                                                                                   |
| `REDIS_HOST`                | `127.0.0.1`                                 | Used only with `SESSION_CACHE_ENGINE=redis`; start Redis with `docker compose up redis -d`                                             |
| `REDIS_USERNAME`            | blank                                       | Only with `SESSION_CACHE_ENGINE=redis`                                                                                                 |
| `REDIS_PASSWORD`            | blank                                       | Only with `SESSION_CACHE_ENGINE=redis`                                                                                                 |
| `REDIS_KEY_PREFIX`          | `ai-platform-frontend:`                     | Only with `SESSION_CACHE_ENGINE=redis`                                                                                                 |
| `USE_SINGLE_INSTANCE_CACHE` | `true`                                      | One Redis instance, not a cluster                                                                                                      |
| `REDIS_TLS`                 | `false`                                     | `true` in production                                                                                                                   |

Deployed instances also set `AZURE_FEDERATED_AUDIENCE` (default `api://AzureADTokenExchange`) and `NODE_USE_ENV_PROXY=1`
(see [Proxy](#proxy)).

## Local Development

### Git hooks

Install git hooks (optional)

```bash
npm run git:hooks
```

### Who can sign in

The frontend decides this in the sign-in callback, from the claims of the ID token, which is the only place they are
seen, and a refused account is not sent to the backend and nothing about it is logged. The checks, all of which must
pass:

- **Not a guest.** Microsoft's [ID token claims reference](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference)
  (read 4 Nov 2026) says `idp` "is identical to the value of the issuer claim unless the user account isn't in the same
  tenant as the issuer - guests, for instance", and that it "should always be sent in managed domain scenarios". A guest
  is refused when `idp` is present and is not this tenant (its tenant ID is not the token's `tid`, which for a guest is
  the resource tenant, and it is not `iss`; `live.com` and `google.com` have no tenant and are refused). `acct` is the
  other documented signal ([optional claims reference](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims-reference),
  `acct` 0 member, 1 guest): it is refused when it is present and not 0, but the app registration does not send it yet
  (a manual Entra step, a follow-up, which would remove the one gap below). An `#EXT#` name in any claim is refused by
  the address rule.
- **Eligible by address.** The domain is decided on the person's own sign-in name (`preferred_username`, else `upn`),
  and the `email` and `upn` claims, when present, must be eligible too: the claims Microsoft says are mutable can only
  refuse, never admit. The rule is the one in `eligibility-rule.js`, the same as the backend's `isEligible`: the whole
  address is trimmed and lower-cased, has exactly one `@`, no `#EXT#` anywhere, and a domain that is an exact match for
  one in `ALLOWED_EMAIL_DOMAINS` (a comma-separated list, default `defra.gov.uk,defra.onmicrosoft.com`), so a subdomain
  (`x@sub.defra.gov.uk`) or a look-alike (`x@defra.gov.uk.example.com`) is refused. A blank `email` is no email.

A refused account sees "You cannot sign in with this account".

**What this does not catch:** a guest whose token has no `idp`, no `acct` and no `#EXT#` name, and whose sign-in name
and email are both on an allowed domain, passes, because nothing in that token says it is a guest. Microsoft sends
`idp` for guests, so this should not happen; adding the `acct` optional claim to the ID token in the app registration
would close it. The backend does not close it: it is sent only the email, and applies the same address rule to that.
The backend validates the access token itself since B27 (deployed and validated in CDP dev, 5 Nov 2026), so it no longer
relies on this check, but the frontend still applies it at sign-in; whether to retire it is an open decision (see
[06 Shared services](docs/plans/implemented/06-shared-services-and-security.md#b27-decisions-and-evidence)).

The two sides run the same table of addresses (`eligibility-rule.test.js` here, `directory-eligibility.test.js` in the
backend); change one, change the other. They differ in what they see: the frontend sees the claims, the backend only
the address it is sent. Keep the list the same as the backend's.

### Production

To mimic the application running in `production` mode locally run:

```bash
npm start
```

### Npm scripts

All available Npm scripts can be seen in [package.json](./package.json)
To view them in your command line run:

```bash
npm run
```

### Update dependencies

To update dependencies use [npm-check-updates](https://github.com/raineorshine/npm-check-updates):

> The following script is a good start. Check out all the options on
> the [npm-check-updates](https://github.com/raineorshine/npm-check-updates)

```bash
ncu --interactive --format group
```

### Formatting

#### Windows line breaks

If you are having issues with line breaks on Windows update your global git config by running:

```bash
git config --global core.autocrlf false
```

## Docker

### Development image

> [!TIP]
> For Apple Silicon users, you may need to add `--platform linux/amd64` to the `docker run` command to ensure
> compatibility fEx: `docker build --platform=linux/arm64 --no-cache --tag ai-platform-frontend`

Build:

```bash
docker build --target development --no-cache --tag ai-platform-frontend:development .
```

Run:

```bash
docker run -p 3000:3000 ai-platform-frontend:development
```

### Production image

Build:

```bash
docker build --no-cache --tag ai-platform-frontend .
```

Run:

```bash
docker run -p 3000:3000 ai-platform-frontend
```

### Docker Compose

A local environment with:

- Floci (replacing Localstack) for AWS services (S3, SQS)
- Redis
- MongoDB
- This service.
- A commented out backend example.

```bash
docker compose up --build -d
```

To debug on `localhost:9229` (the inspector is published on loopback only):

```bash
docker compose -f compose.yml -f compose.debug.yaml up --build
```

### Dependabot

We have added an example dependabot configuration file to the repository. You can enable it by renaming
the [.github/example.dependabot.yml](.github/example.dependabot.yml) to `.github/dependabot.yml`

### SonarCloud

Instructions for setting up SonarCloud can be found in [sonar-project.properties](./sonar-project.properties).

## Licence

THIS INFORMATION IS LICENSED UNDER THE CONDITIONS OF THE OPEN GOVERNMENT LICENCE found at:

<http://www.nationalarchives.gov.uk/doc/open-government-licence/version/3>

The following attribution statement MUST be cited in your products and applications when using this information.

> Contains public sector information licensed under the Open Government license v3

### About the licence

The Open Government Licence (OGL) was developed by the Controller of Her Majesty's Stationery Office (HMSO) to enable
information providers in the public sector to license the use and re-use of their information under a common open
licence.

It is designed to encourage use and re-use of information freely and flexibly, with only a few conditions.
