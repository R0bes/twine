.DEFAULT_GOAL := help
.PHONY: help share start stop test format backup

# Local settings (PORT, HOST, TWINE_DATA, TWINE_KEY), see .env.example.
# A value on the command line wins: make share PORT=9000
-include .env
TWINE_SESSIONS ?= 1
export $(filter PORT HOST TWINE_DATA TWINE_KEY TWINE_SESSIONS TWINE_ADMIN,$(.VARIABLES))
DATA := $(or $(TWINE_DATA),data)

help: ## Show available targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*## "}{printf "  \033[1m%-8s\033[0m %s\n",$$1,$$2}'

node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

share: node_modules ## Server + Cloudflare tunnel, prints the invite link (Ctrl+C or make stop ends both)
	@bash scripts/share.sh

start: node_modules ## Server only, reachable on this machine
	npm start

stop: ## Stop the server, and the tunnel if it was started with make share
	@bash scripts/stop.sh

test: node_modules ## Syntax-check all JS, then run the tests
	@for f in server/*.js client/js/*.js test/*.js; do node --check $$f || exit 1; done
	npm test

format: node_modules ## Format JS and CSS with Prettier
	npx prettier --write --log-level warn "client/**/*.{js,css}" "server/**/*.js" "test/**/*.js"

backup: ## Copy the data file to backup-<timestamp>.json next to it
	@test -f $(DATA)/twine.json || { echo "nothing to back up in $(DATA)/"; exit 1; }
	cp $(DATA)/twine.json $(DATA)/backup-$$(date +%Y%m%d-%H%M%S).json
