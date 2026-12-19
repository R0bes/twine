.DEFAULT_GOAL := help
.PHONY: help share start test format backup

# Local settings (PORT, HOST, TWINE_DATA, TWINE_ADMIN), see .env.example.
# A value on the command line wins: make start PORT=9000
-include .env
export $(filter PORT HOST TWINE_DATA TWINE_ADMIN TWINE_EXPERIMENT_FILE TWINE_RECONSTRUCTION_MODEL OLLAMA_PROMPT_FILE AUDIOPSY_URL AUDIOPSY_API_TOKEN AUDIOPSY_TOKEN AUDIOPSY_MODEL,$(.VARIABLES))
DATA := $(or $(TWINE_DATA),data)

help: ## Show available targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*## "}{printf "  \033[1m%-8s\033[0m %s\n",$$1,$$2}'

node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

share: node_modules ## Server + Cloudflare tunnel, prints the public address, Ctrl+C stops both
	@bash scripts/share.sh

start: node_modules ## Server on this machine, Ctrl+C stops it
	npm start

test: node_modules ## Syntax-check all JS, then run the tests
	@for f in server/*.js client/js/*.js test/*.js; do node --check $$f || exit 1; done
	npm test

format: node_modules ## Format JS and CSS with Prettier
	npx prettier --write --log-level warn "client/**/*.{js,css}" "server/**/*.js" "test/**/*.js"

backup: ## Copy all boards to backup-<timestamp>/ in the data directory
	@test -d $(DATA)/boards || { echo "nothing to back up in $(DATA)/"; exit 1; }
	@d=$(DATA)/backup-$$(date +%Y%m%d-%H%M%S) && cp -a $(DATA)/boards $$d && echo $$d
