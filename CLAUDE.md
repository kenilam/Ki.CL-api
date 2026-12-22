# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

How code is written follows "Code" in `Ki.CL/CLAUDE.md`.

## Commands

A Yarn 4 workspace repo with three workspaces: `Server` (the api), `Codegen` and `Client`. Node >=24.

```bash
make run              # codegen + build Client + start the api (tsx watch)
make schema           # write Codegen/schema.graphql from core's and identity's own schemas
yarn codegen          # regenerate Client/src/operations.graphql and Client/src/generated from Codegen/schema.graphql
yarn build            # codegen + tsc --noEmit
yarn lint             # oxlint
```

## What this is

Ki.CL-api is the api in front of the site's GraphQL services, and it serves the `api` federation remote, the browser client, at `/client`. It runs no resolvers, and it does every check on the visitor, so the services check only the client key. The services own their schemas and data; [Ki.CL-core](https://github.com/kenilam/Ki.CL-core) holds everything that hasn't moved into a service of its own.

- `Server/gateway.ts` runs Hive Gateway at `/api`, over HTTP and WebSocket. Every 30 seconds it asks each service in `Server/services.ts` for its schema, through Apollo Federation's `{ _service { sdl } }` on the service's `/api` with the client key, and composes them with `@theguild/federation-composition`. A service that doesn't answer, or a schema that won't compose, is logged, and the last good supergraph stays in place until it's fixed. A service's schema change never needs a release of the api; a new service is one entry there and its URL in `.env`.
- Every service checks `x-client-key` against its `KICL_CLIENT_KEY` before anything else, and so does the api (`Server/client-key.ts`), on HTTP and on the WebSocket upgrade. The visitor's headers go to every service as they came, `x-client-key` included, with `Forwarded: proto=…` set to the scheme the browser reached the api on (`X-Forwarded-Proto` from Cloud Run's front end, or `http`), so identity knows whether its cookies can be `Secure`. The headers that describe the request to the api itself (`content-type`, `accept`, `host` and the hop-by-hop ones) stay behind, since the api writes its own request to each service. The api's own calls to identity send its `KICL_CLIENT_KEY`. `content-language` comes back from every service that answered in a language, each language once, in order.
- Subscriptions reach a service over WebSocket with the visitor's cookie in `connectionParams` and the upgrade's `x-client-key` as a header, which is one upstream socket per visitor.
- Sessions belong to `Ki.CL-identity`, which signs the access tokens and keeps the `sessions` collection. The api has no database and no signing key. It reaches identity at `KICL_IDENTITY_URL` and verifies access tokens against the keys at its `/.well-known/jwks.json`. Identity owns the session cookies: it decides which ones the browser holds and writes them in its own `Set-Cookie` headers, and the api passes those on from identity alone, so no other service can sign a visitor in or out.
- Every HTTP request first passes `Server/admission.ts`, in an `onParams` hook, unless every root field it asks for is marked `@sessionless` by its service, such as the words the host loads before its first page. The api reads the marks from the supergraph, so it holds no list of its own. A live access token is enough, with no call to identity; anything else answers `EXPIRED`, and the client repairs the session through `/api/session` and asks again.
- `/api/session` leaves the browser holding a whole session, and calling it again changes nothing. The api verifies the access token and asks identity at `POST /internal/sessions` (`Server/sessions.ts`) with the visitor it found live, if any, the cookies and the scheme. Identity sets the missing `aud` for a live token, renews a live refresh token, or says only a new session will do. Then the api checks Turnstile (`Server/turnstile.ts`) and asks identity at `POST /internal/sessions/new`, which replaces the browser's old session; without a pass the answer is `CAPTCHA_REQUIRED` with 403. Identity decides and the api runs the check, so identity never inspects a verdict, and Turnstile is checked only here, because Cloudflare accepts each token once. The answer is `{ ended }`, `true` when a signed-in session had ended and an anonymous one took its place, so the page can say so.
- The access token is verified with identity's public keys (`Server/tokens.ts`). The api fetches them once and keeps them, and fetches them again when a token names a key it doesn't have, which is how a new key reaches it. Every root field needs a live access token unless its service marks it `@public`; a missing or expired one answers `EXPIRED`, which the client repairs through `/api/session`. Hive's `genericAuth` applies the marks, and only on root fields; the fields under them follow their root. The same check runs on subscriptions, from the upgrade request's cookie.
- Every operation's name starts with `kicl_`, or it answers `BAD_REQUEST`.
- Introspection and the GraphQL playground at `/api` are open only when `GRAPHQL_INTROSPECTION` is `true`, so a deployment that doesn't set it stays closed. With it on, the playground's own schema query is let through without the prefix.
- A field that changes the session, such as `identitySignIn` or `identitySignOut`, has identity write or clear the cookies in its response's `Set-Cookie`, which the api passes on.
- A service's bare 401 becomes an `UNAUTHENTICATED` GraphQL error, so the client sees a code rather than an unexpected error.
- `cloudbuild.yaml` builds and deploys the api, for the `ki-cl-api-develop` and `ki-cl-api-main` triggers. Cloud Run lets anyone reach the api, so the client key is what keeps it closed.
- The image bundles the server with esbuild (`yarn build:server`, into `Server/dist/index.js`) and starts it with `node` alone, so no yarn or tsx process runs beside it. Server scripts run from the repo root, and the server opens its files by paths from there, because inside the bundle every module's `import.meta.url` is the bundle's own.
- `Server/index.ts` opens its port only once Hive has composed its first graph, asking `runtime.getSchema()` every second until it succeeds. Cloud Run sends an instance traffic as soon as its port is open, and Hive keeps a failed first composition until its next poll 30 s later, so an api that listened earlier answered every query with `{"errors":[]}` until then, and the page showed raw keys. The same call sets the schema a subscription needs when it arrives first. A service that never answers keeps the instance from starting, and Cloud Run's 240 s startup limit fails it.

## Environment

Every value that differs between machines or deployments comes from the environment: `.env` locally, the service's variables on Cloud Run. `.env.template` lists the names and nothing else. `Server/environment.ts` is the only place that reads them, and the api stops at startup with `<NAME> is not set in .env` when one it needs is missing. No value has a default in code.

- `NODE_ENV`: `development` or `production`. `make run` and `make run.production` set it, and so does the Dockerfile.
- `PORT`: the port the api listens on. Cloud Run sets it.
- `KICL_CLIENT_KEY`: the key every request must carry in `x-client-key`, and the one the api sends on its own calls. Each environment has its own; locally it's the same value as the services and hosts on this machine.
- `KICL_CORE_URL`, `KICL_IDENTITY_URL`, `KICL_I18N_URL`, `KICL_COLOR_SWATCHES_URL`, `KICL_NOTIFICATION_URL` and `KICL_ARM_URL`: each service's root, the services the api composes. Locally they're dev's, or this machine's for a service you're running.
- `GRAPHQL_INTROSPECTION`: optional. `true` opens introspection and the playground; empty keeps both closed.
- `TURNSTILE_SECRET_KEY`: optional. Cloudflare Turnstile's secret key. Empty lets every new session through outside production, and refuses every new session in production.
- `TURNSTILE_HOSTNAMES`: optional. The hostnames the widget may run on, comma-separated. Empty accepts any.

`make schema` reads core's and identity's schemas from those URLs too. The committed schema has to match what's deployed, so run it with the URLs and `KICL_CLIENT_KEY` set to production's.

## Client

`Client/` is `@ki-cl/client`, a React 19 and Apollo Client package built with Vite and exposed through Module Federation. `./client` exports `Provider`, `getClient`, the typed documents and Apollo's hooks.

The documents are generated from `Codegen/schema.graphql`, the public schema of the services the host calls through this client (`SERVICES` in `Server/scripts/schema.ts`, core and identity), which is committed so CI can build without reaching the services. Every other service's remote brings its own documents, so its fields stay out of this client. When a service publishes a field the client needs, the service releases first, then `make schema` and `yarn codegen` here, then the host.

## Omr

`Omr/` is Kinetic Light's sheet reader, a separate Python service around homr (AGPL-3.0, so it stays its own program), deployed by its own triggers from `Omr/cloudbuild.yaml` when a file under `Omr/` changes. Only core calls it, with the client key, and Cloud Run lets anyone reach it, so the key is what keeps it closed. Core calls it at `KINETIC_LIGHT_OMR_URL`. It moves with Kinetic Light.

## Writing

Comments, commit messages and docs are read by people. Keep them plain: say what and why in normal sentences, no flourishes, no rhythm tricks, no narrating what the code already shows. If it would sound odd said out loud to a teammate, rewrite it.
