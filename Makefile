.DEFAULT_GOAL := help
.PHONY: help install start share dev test check tunnel key backup clean

PORT ?= 8787
DATA ?= data

help: ## Show available targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*## "}{printf "  \033[1m%-10s\033[0m %s\n",$$1,$$2}'

node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

install: node_modules ## Install dependencies (npm ci)

start: node_modules ## Start the server (PORT=8787)
	PORT=$(PORT) npm start

share: node_modules ## Start server + tunnel and print the invite link (Ctrl+C stops both)
	PORT=$(PORT) TWINE_DATA=$(DATA) bash scripts/share.sh

dev: node_modules ## Start the server and restart it on file changes
	PORT=$(PORT) node --watch-path=server server/index.js

test: node_modules ## Run the server tests
	npm test

check: node_modules ## Syntax-check all JS and run the tests
	@for f in server/*.js client/js/*.js test/*.js; do node --check $$f || exit 1; done
	@echo "syntax ok"
	npm test

tunnel: ## Expose the local server via a Cloudflare quick tunnel (needs cloudflared)
	@command -v cloudflared >/dev/null || { echo "cloudflared is not installed"; exit 1; }
	cloudflared tunnel --url http://localhost:$(PORT)

key: ## Print the current invite link
	@test -f $(DATA)/invite-key || { echo "no invite key yet - run 'make start' once"; exit 1; }
	@echo "http://127.0.0.1:$(PORT)/?k=$$(cat $(DATA)/invite-key)"

backup: ## Copy data/twine.json to data/backup-<timestamp>.json
	@test -f $(DATA)/twine.json || { echo "nothing to back up"; exit 1; }
	cp $(DATA)/twine.json $(DATA)/backup-$$(date +%Y%m%d-%H%M%S).json

clean: ## Remove node_modules (keeps data/)
	rm -rf node_modules
