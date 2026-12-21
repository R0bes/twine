.DEFAULT_GOAL := help
.PHONY: help share start buddy test format backup

# Node loads .env itself. These targets also need settings before Node starts.
ifneq ($(filter share backup,$(MAKECMDGOALS)),)
-include .env
export $(filter PORT HOST TWINE_DATA,$(.VARIABLES))
endif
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

buddy: node_modules ## Chat with Buddy in this console, connected to the open board (AGENT=codex, BOARD=<address>)
	@node scripts/buddy.js

test: node_modules ## Syntax-check all JS, then run the tests
	@printf "%s\n" server/*.js client/js/*.js test/*.js | xargs -P 8 -n 1 node --check
	npm test

format: node_modules ## Format JS and CSS with Prettier
	npx prettier --write --log-level warn "client/**/*.{js,css}" "server/**/*.js" "test/**/*.js"

backup: ## Copy all boards to backup-<timestamp>/ in the data directory
	@test -d $(DATA)/boards || { echo "nothing to back up in $(DATA)/"; exit 1; }
	@d=$(DATA)/backup-$$(date +%Y%m%d-%H%M%S) && cp -a $(DATA)/boards $$d && echo $$d
