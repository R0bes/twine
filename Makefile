.DEFAULT_GOAL := help
.PHONY: help share start buddy tunnel-start tunnel-stop tunnel-status tunnel-logs tunnel-install test format backup

# Node loads .env itself. These targets also need settings before Node starts.
ifneq ($(filter backup,$(MAKECMDGOALS)),)
-include .env
export $(filter PORT HOST TWINE_DATA,$(.VARIABLES))
endif
DATA := $(or $(TWINE_DATA),data)

help: ## Show available targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*## "}{printf "  \033[1m%-14s\033[0m %s\n",$$1,$$2}'

node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

start: node_modules ## Twine on this machine, Ctrl+C stops it. MCP=1 adds the OpenAI tunnel, WEB=1 a public address (Cloudflare)
	@node scripts/start.js

share: node_modules ## The same as make start WEB=1
	@WEB=1 node scripts/start.js

buddy: node_modules ## Chat with Buddy in this console, connected to the open board (AGENT=codex, BOARD=<address>)
	@node scripts/buddy.js

tunnel-start: node_modules ## ChatGPT: start the OpenAI tunnel, and Twine if it is not running; again to share another open board
	@node scripts/tunnel.js start

tunnel-stop: node_modules ## Stop the tunnel, take ChatGPT's access back, and stop Twine if the tunnel started it
	@node scripts/tunnel.js stop

tunnel-status: node_modules ## Is Twine there, does MCP answer, is the tunnel connected, which boards
	@node scripts/tunnel.js status

tunnel-logs: node_modules ## Log of the tunnel, Ctrl+C ends it
	@node scripts/tunnel.js logs

tunnel-install: node_modules ## Download or update OpenAI's tunnel-client
	@node scripts/tunnel.js install

test: node_modules ## Syntax-check all JS, then run the tests
	@printf "%s\n" server/*.js client/js/*.js test/*.js | xargs -P 8 -n 1 node --check
	npm test

format: node_modules ## Format JS and CSS with Prettier
	npx prettier --write --log-level warn "client/**/*.{js,css}" "server/**/*.js" "test/**/*.js"

backup: ## Copy all boards to backup-<timestamp>/ in the data directory
	@test -d $(DATA)/boards || { echo "nothing to back up in $(DATA)/"; exit 1; }
	@d=$(DATA)/backup-$$(date +%Y%m%d-%H%M%S) && cp -a $(DATA)/boards $$d && echo $$d
