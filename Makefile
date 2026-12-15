.DEFAULT_GOAL := help
.PHONY: help share start test backup

help: ## Show available targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*## "}{printf "  \033[1m%-8s\033[0m %s\n",$$1,$$2}'

node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

share: node_modules ## Server + Cloudflare tunnel, prints the invite link (Ctrl+C stops both)
	@bash scripts/share.sh

start: node_modules ## Server only, reachable on this machine (http://127.0.0.1:8787)
	npm start

test: node_modules ## Syntax-check all JS, then run the tests
	@for f in server/*.js client/js/*.js test/*.js; do node --check $$f || exit 1; done
	npm test

backup: ## Copy data/twine.json to data/backup-<timestamp>.json
	@test -f data/twine.json || { echo "nothing to back up"; exit 1; }
	cp data/twine.json data/backup-$$(date +%Y%m%d-%H%M%S).json
