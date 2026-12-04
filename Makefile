# ════════════════════════════════════════════════════════════════════════════
# Evidentia — developer task runner
# `make help` lists every target.
# ════════════════════════════════════════════════════════════════════════════
.DEFAULT_GOAL := help
COMPOSE := docker compose
COMPOSE_PROD := docker compose -f docker-compose.yml -f docker-compose.prod.yml

.PHONY: help
help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-22s\033[0m %s\n", $$1, $$2}'

# ── Environment ─────────────────────────────────────────────────────────────
.PHONY: init
init: ## Copy .env.example -> .env if missing
	@test -f .env || (cp .env.example .env && echo "Created .env — edit secrets before running.")

# ── Compose lifecycle ─────────────────────────────────────────────────────--
.PHONY: up
up: ## Start the full stack (dev)
	$(COMPOSE) up -d --build

.PHONY: down
down: ## Stop the stack
	$(COMPOSE) down

.PHONY: logs
logs: ## Tail all logs
	$(COMPOSE) logs -f --tail=100

.PHONY: ps
ps: ## Show container status
	$(COMPOSE) ps

.PHONY: prod-up
prod-up: ## Start the production stack
	$(COMPOSE_PROD) up -d --build

# ── Database ──────────────────────────────────────────────────────────────--
.PHONY: migrate
migrate: ## Apply Alembic migrations
	$(COMPOSE) exec api alembic upgrade head

.PHONY: makemigration
makemigration: ## Autogenerate a migration: make makemigration m="message"
	$(COMPOSE) exec api alembic revision --autogenerate -m "$(m)"

.PHONY: seed
seed: ## Seed DB with roles + first superuser
	$(COMPOSE) exec api python -m app.scripts.seed_db

# ── Quality ─────────────────────────────────────────────────────────────────
.PHONY: lint
lint: ## Lint backend, worker, frontend
	$(COMPOSE) exec api ruff check app && $(COMPOSE) exec api black --check app
	$(COMPOSE) exec worker ruff check .
	cd frontend && npm run lint

.PHONY: fmt
fmt: ## Auto-format everything
	$(COMPOSE) exec api ruff check --fix app && $(COMPOSE) exec api black app
	cd frontend && npm run format

.PHONY: test
test: ## Run backend + frontend test suites
	$(COMPOSE) exec api pytest -q
	cd frontend && npm run test -- --run

.PHONY: typecheck
typecheck: ## mypy (backend) + tsc (frontend)
	$(COMPOSE) exec api mypy app
	cd frontend && npm run typecheck

# ── Docs ──────────────────────────────────────────────────────────────────--
.PHONY: docs
docs: ## Serve MkDocs locally on :8001
	mkdocs serve -a 0.0.0.0:8001

# ── OVA ──────────────────────────────────────────────────────────────────---
.PHONY: ova
ova: ## Build the VMware OVA appliance (requires Packer)
	cd infrastructure/ova && packer build evidentia.pkr.hcl

.PHONY: clean
clean: ## Remove build artifacts & caches
	find . -type d -name __pycache__ -prune -exec rm -rf {} + 2>/dev/null || true
	rm -rf frontend/dist site backend/.ruff_cache backend/.pytest_cache
