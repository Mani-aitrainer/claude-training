# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

QueryPilot is a multi-agent LangGraph service exposed over a FastAPI WebSocket (`/ws/agent`). An orchestrator routes each user query to one of three worker agents (Knowledge Brain / SQL / Research); every result then passes through an Author agent and an Evaluator. Stack: LangGraph 1.x, AWS Bedrock (ChatBedrock), OpenSearch, PostgreSQL (psycopg3), Google Custom Search. Deployed as a single container on ECS Fargate behind an ALB.

All commands below run from `querypilot/` — modules import each other as top-level packages (`from graph.state import ...`), so the project root must be the working directory / on `sys.path`.

## Commands

```bash
pip install -r requirements.txt
cp .env.example .env                       # then fill in values

# Full local stack: Postgres 16 (auto-seeded from sql/seed.sql) + API on :8000
docker-compose up --build
docker-compose down -v                     # also wipes the postgres volume

# API without Docker (POSTGRES_* in .env must point at a reachable DB)
uvicorn api.websocket_server:app --host 0.0.0.0 --port 8000 --reload

# Seed / inspect a Postgres DB using .env credentials
python sql/seed_db.py
python sql/show_seed_data.py

# Manual end-to-end check (server must be running); one query per route:
python test_client.py "How many orders were placed yesterday?"          # sql
python test_client.py "What does OTB's runbook say about incidents?"    # knowledge
python test_client.py "What are the latest AI agent frameworks?"        # research
python test_client.py "DROP TABLE orders;"                              # guardrail block

python test_google_search.py              # verify Google CSE key + ID
```

There is no unit-test suite, linter, or formatter configured. `guardrails/guardrail.py` functions are pure and are the easiest place to add tests. Bedrock, OpenSearch and Google CSE always hit real services (no local emulators) — only Postgres is local.

## Architecture

**Graph** (`graph/workflow.py`, compiled once via `get_graph()` singleton):
`START → guardrail_input → (blocked | orchestrator) → {knowledge | sql | research} → author → evaluator → END`; `blocked → evaluator` so blocked requests are still logged.

**State** (`graph/state.py`): a single `AgentState` TypedDict. Nodes return partial dicts that LangGraph merges. Contract every worker agent must follow:
- Write a normalized `agent_result = {"agent", "content", "sources", "raw"}` — this is the only thing the Author agent reads.
- Update `latency_ms` by spreading the existing dict (`{**state.get("latency_ms", {}), "<agent>": ms}`) — returning a bare dict overwrites other stages' timings.
- The WebSocket progress callback lives in state as `emit` (`await emit(event_type, agent, message, data=None)`); always guard with `if emit:`.

**Routing** (`agents/orchestrator.py`): rule-first, LLM-last — (1) any org name/alias from `agents.yaml` substring-matched in the query → `knowledge`; (2) any `routing.sql_keywords` substring → `sql`; (3) otherwise an LLM classifier; default `research`. Org match takes precedence over SQL keywords.

**Author agent is the single output point**: it polishes the draft with the LLM, applies PII masking (`mask_pii`), appends sources, and emits `agent_complete`. Never send responses to the client from another node — that would bypass PII masking. Drafts starting with "I couldn't" / "The query failed" / "I don't have" skip LLM polishing, so keep agent error messages in that form.

**SQL agent — defense in depth**: input regex guardrail (`guardrails/`) → `frame_query` (LLM, `tools/sql_tools.py`, table schemas are hardcoded in its prompt) → `verify_query` (SELECT-only + `postgres.allowed_tables` allowlist) → `execute_query`. Adding a table requires updating both the allowlist in `agents.yaml` and the schema text in `_SQL_SYSTEM_PROMPT`.

**Async**: nodes are `async`, but LLM/DB/HTTP tool calls are synchronous and are wrapped in `asyncio.to_thread(...)` to avoid blocking other WebSocket clients. Follow this pattern for new blocking calls. The container runs a single uvicorn worker by design; scale by adding ECS tasks.

**Evaluator** (`evaluation/evaluator.py`): writes each run to the `agent_traces` Postgres table (created at startup by `ensure_table_exists()` in the FastAPI lifespan) and prints an `EVAL_TRACE` JSON line to stdout for CloudWatch.

## Configuration

- `config/agents.yaml` holds all business/environment config (orgs, model, OpenSearch index, allowed tables, routing keywords, guardrail regexes, PII rules). Prefer editing it over code.
- `config/settings.py` loads the YAML once, resolves `${ENV_VAR}` placeholders (unset vars become `""` with a warning), and exposes the `settings` singleton. Other modules read config only through `settings`, not `os.environ` (exception: Bedrock credential vars in `tools/llm.py`).
- Guardrail patterns, org aliases and allowed tables are compiled/read at **import time** — restart the server after editing `agents.yaml`.
- `tools/llm.py::get_llm()` is the only LLM factory (cached). The model ID comes from `BEDROCK_MODEL_ID` (not listed in `.env.example` — must be set). Credential priority: `BEDROCK_AWS_ACCESS_KEY_ID`/`BEDROCK_AWS_SECRET_ACCESS_KEY` → `BEDROCK_AWS_PROFILE` → default boto3 chain (ECS task role in production).

## Dependency rule

`langgraph`, `langchain-core`, and `langchain-aws` are pinned in `requirements.txt` and must be upgraded **together**. Do not pin `langgraph-checkpoint`, `langgraph-prebuilt`, or `langgraph-sdk` — let `langgraph` resolve them (pinning them causes version-mismatch errors). Run `pip check` after any change.

## Deployment notes

- `Dockerfile` copies only the package directories (`config/ agents/ graph/ guardrails/ evaluation/ tools/ api/`); a new top-level package must be added there too.
- `task-definition.json` is the ECS Fargate task; secrets come from AWS Secrets Manager (`querypilot/*`). The ALB needs a raised idle timeout (300s+) and stickiness for WebSockets; `/health` is the target-group health check.
- WebSocket event protocol (`agent_selected`, `agent_progress`, `agent_complete`, `guardrail_blocked`, `eval_captured`, `error`, `turn_complete`) is consumed by an Angular client — treat event names and `data.response` as a public contract. See `README.md` / `PROJECT_WALKTHROUGH.md` for full deployment steps.
