# Ki.CL-api

The gateway in front of the GraphQL services behind ki-cl.com, and the browser client the site loads as the `api` federation remote. See `CLAUDE.md` for how it works and `make run` to start it.

## Release

A merge into `develop` runs `cloudbuild.yaml` on the `ki-cl-api-develop` trigger, which deploys `ki-cl-api-dev`. The Release workflow fast-forwards `main` to `develop`, and `ki-cl-api-main` deploys `ki-cl-api`. Each build stops if the service lets anyone invoke it (`Private`), then deploys. The gateway has no words of its own, so it has no `Words` step.

Omr builds from `Omr/cloudbuild.yaml` on its own triggers, `ki-cl-omr-develop` and `ki-cl-omr-main`.
