build:
	@echo ⌛ building...
	yarn run build
	@echo done

.PHONY: client
client:
	@echo ⌛ building client...
	yarn workspace @ki-cl/client run build
	@echo done

codegen:
	@echo ⌛ generating...
	yarn run codegen
	@echo done

install:
	@echo ⌛ installing...
	yarn
	@echo done

lint:
	@echo ⌛ linting...
	yarn run lint
	@echo done

omr.install:
	@echo ⌛ installing the sheet reader...
	python3.12 -m venv Omr/.venv
	Omr/.venv/bin/pip install -q -r Omr/requirements.txt
	Omr/.venv/bin/homr --init
	@echo done

omr.run:
	Omr/.venv/bin/python Omr/server.py

run:
	@echo ⌛ running development...
	yarn run development

run.production:
	@echo ⌛ running production...
	yarn run production

start:
	@echo ⌛ starting...
	yarn install && yarn run start
	@echo ✅ done

REGISTRY ?= ki-cl-registry

# Writes Codegen/schema.graphql, the public schema of the services this client
# covers, from their records in REGISTRY (production by default). Run it, then `make codegen`,
# when a service publishes a field the client needs.
schema:
	@rm -rf .registry && mkdir -p .registry/services
	@gcloud storage cp -q "gs://$(REGISTRY)/services/*.json" .registry/services/
	npx tsx Server/scripts/schema.ts ./.registry

