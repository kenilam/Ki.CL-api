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

Ki.CL-api is the api in front of the site's GraphQL services, and it serves the `api` federation remote, the browser client, at `/client`. It runs no resolvers, and it does every check, so the services check nothing. The services own their schemas and data; [Ki.CL-core](https://github.com/kenilam/Ki.CL-core) holds everything that hasn't moved into a service of its own.

- `Server/gateway.ts` runs Hive Gateway at `/api`, over HTTP and WebSocket. Every 30 seconds it asks each service in `Server/services.ts` for its schema, through Apollo Federation's `{ _service { sdl } }` on the service's `/api` with the client key, and composes them with `@theguild/federation-composition`. A service that doesn't answer, or a schema that won't compose, is logged, and the last good supergraph stays in place until it's fixed. A service's schema change never needs a release of the api; a new service is one entry there and its URL in `.env`.
- Every service checks `x-client-key` against its `KICL_CLIENT_KEY` before anything else, and so does the api (`Server/client-key.ts`), on HTTP and on the WebSocket upgrade. The visitor's headers go to every service as they came, `x-client-key` included, with any cookies the api issued for the request in place of the old ones. The headers that describe the request to the api itself (`content-type`, `accept`, `host` and the hop-by-hop ones) stay behind, since the api writes its own request to each service. The api's own calls to identity send its `KICL_CLIENT_KEY`. `content-language` comes back from every service that answered in a language, each language once, in order.
- Subscriptions reach a service over WebSocket with the visitor's cookie in `connectionParams` and the upgrade's `x-client-key` as a header, which is one upstream socket per visitor.
- Sessions belong to `Ki.CL-identity`, which signs the access tokens and keeps the `sessions` collection. The api has no database and no signing key. It reaches identity at `KICL_IDENTITY_URL`, verifies access tokens against the keys at its `/.well-known/jwks.json`, and asks it about a session only when the access token can't settle the request.
- Every HTTP request first passes `Server/admission.ts`, in an `onParams` hook, unless every root field it asks for is marked `@sessionless` by its service, such as the words the host loads before its first page. The api reads the marks from the supergraph, so it holds no list of its own:
  - A live access token is enough, with no call to identity.
  - An access token with a bad signature gets `UNAUTHORIZED` and removes the cookies.
  - With the access token missing or expired and no refresh token, a visitor whose readable `aud` cookie says `user` gets `UNAUTHORIZED` and the cookies are removed: their signed-in session ended, and `aud` lasts 400 days so they're told. Anyone else gets a new anonymous token set after a Turnstile check (`Server/turnstile.ts`). Identity issues it at `POST /internal/sessions` (`Server/sessions.ts`), and the api sends it on to the service in the cookie. Without a pass the answer is `CAPTCHA_REQUIRED`. Turnstile is checked only here, because Cloudflare accepts each token once.
  - With a refresh token, the api asks identity at `POST /internal/sessions/kind` whether that session is still live. A live one is admitted, and the client renews the access token as below. When the session has ended and the readable `aud` cookie says `user`, the answer is `UNAUTHORIZED` and the cookies are removed. Otherwise the visitor gets a new anonymous token set after a Turnstile check, and identity deletes the old session first.
- The access token is verified with identity's public keys (`Server/tokens.ts`). The api fetches them once and keeps them, and fetches them again when a token names a key it doesn't have, which is how a new key reaches it. Every root field needs a live access token unless its service marks it `@public`; a missing or expired one answers `EXPIRED`, which the client renews with `identityRefreshToken`. Hive's `genericAuth` applies the marks, and only on root fields; the fields under them follow their root. The same check runs on subscriptions, from the upgrade request's cookie.
- Every operation's name starts with `kicl_`, or it answers `BAD_REQUEST`.
- Introspection and the GraphQL playground at `/api` are open only when `GRAPHQL_INTROSPECTION` is `true`, so a deployment that doesn't set it stays closed. With it on, the playground's own schema query is let through without the prefix.
- A field that changes the session sends `authorization` in its response's `extensions`: a token set, or `revoke: true`. The api sets or removes the cookies from it and removes it from the response. Only cookies the api issued or received during a request are set on its response, so a slow response can't put back tokens a renewal replaced. The api is the only cookie writer; `set-cookie` from a service is still passed on until core stops sending it.
- A service's bare 401 becomes an `UNAUTHENTICATED` GraphQL error, so the client sees a code rather than an unexpected error.
- `/api/session` runs `Server/admission.ts` for clients that don't use GraphQL and answers `{ changed }`, or `{ error, code }` with 401 or 403.
- `cloudbuild.yaml` builds and deploys the api, for the `ki-cl-api-develop` and `ki-cl-api-main` triggers. Cloud Run lets anyone reach the api, so the client key is what keeps it closed.
- The image bundles the server with esbuild (`yarn build:server`, into `Server/dist/index.js`) and starts it with `node` alone, so no yarn or tsx process runs beside it. Server scripts run from the repo root, and the server opens its files by paths from there, because inside the bundle every module's `import.meta.url` is the bundle's own.
- `Server/index.ts` opens its port only once Hive has composed its first graph, asking `runtime.getSchema()` every second until it succeeds. Cloud Run sends an instance traffic as soon as its port is open, and Hive keeps a failed first composition until its next poll 30 s later, so an api that listened earlier answered every query with `{"errors":[]}` until then, and the page showed raw keys. The same call sets the schema a subscription needs when it arrives first. A service that never answers keeps the instance from starting, and Cloud Run's 240 s startup limit fails it.

## Environment

Every value that differs between machines or deployments comes from the environment: `.env` locally, the service's variables on Cloud Run. `.env.template` lists the names and nothing else. `Server/environment.ts` is the only place that reads them, and the api stops at startup with `<NAME> is not set in .env` when one it needs is missing. No value has a default in code.

- `NODE_ENV`: `development` or `production`. `make run` and `make run.production` set it, and so does the Dockerfile.
- `PORT`: the port the api listens on. Cloud Run sets it.
- `KICL_CLIENT_KEY`: the key every request must carry in `x-client-key`, and the one the api sends on its own calls. Each environment has its own; locally it's the same value as the services and hosts on this machine.
- `KICL_CORE_URL`, `KICL_IDENTITY_URL`, `KICL_I18N_URL`, `KICL_COLOR_SWATCHES_URL` and `KICL_NOTIFICATION_URL`: each service's root, the services the api composes. Locally they're dev's, or this machine's for a service you're running.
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
