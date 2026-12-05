# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Scope: the `agents/` package (LangGraph nodes). Project-wide commands, architecture and deployment live in `../CLAUDE.md`; this file covers only what you need when editing agents. Imports are top-level (`from graph.state import AgentState`), so run everything from `querypilot/`, not from this folder.

## Node contract

Every file here exports one `async def <name>_node(state: AgentState) -> dict` returning a **partial** state update. The wiring (node names, edges) is in `graph/workflow.py`; the state keys are in `graph/state.py`. A new worker agent needs all of:

1. A node registered in `graph/workflow.py` with an edge to `author`.
2. A route value added in `orchestrator.py` (`route_decision` returns `selected_agent` as the next node name, so the string must equal the node name) and in `_CLASSIFY_PROMPT` plus its normalisation `if/elif`.
3. An `agent_result` of exactly `{"agent", "content", "sources", "raw"}`. The Author reads only this.
4. `latency_ms` written as `{**state.get("latency_ms", {}), "<agent>": ms}`.

## Conventions the existing agents share

- Progress: `if emit: await emit("agent_progress", "<agent>", "<message>")`. `emit` may be absent. Event names are a public contract with the Angular client.
- Blocking calls (LLM `chain.invoke`, DB, HTTP, OpenSearch) go through `await asyncio.to_thread(...)`.
- Prompts are module-level `_UPPER_SNAKE` strings used via `ChatPromptTemplate.from_template(...) | get_llm()`. Any `{` or `}` in a prompt other than placeholders must be doubled.
- Failure is returned as a normal `agent_result`, never raised. Failure `content` must start with `I couldn't`, `The query failed` or `I don't have`. `author_agent.py` matches those prefixes (case-insensitive) to skip LLM polishing, so rewording them makes error text get rewritten by the LLM.
- `knowledge_output` / `sql_output` / `research_output` are per-agent debug payloads for tracing; only `agent_result` crosses to the Author.

## Per-file notes

- **orchestrator.py**: `_ORG_ALIASES` and `_SQL_KEYWORDS` are built at import time from `agents.yaml`, so config edits need a server restart. Matching is plain substring on the lowercased query (no word boundaries), so a short alias or keyword will match inside longer words; check new entries against the test queries. Org match wins over SQL keywords. The LLM classifier call (`chain.invoke`) is currently synchronous and not wrapped in `to_thread`; it blocks the event loop on the ambiguous path.
- **sql_agent.py**: pipeline is `frame_query` → `verify_query` → `execute_query` → LLM answer. Logic for safety lives in `tools/sql_tools.py`; do not add SQL checks here. Only the first 50 rows reach the answer prompt and `sql_output`. The SQL text is added to `sources`, so it is shown to the client.
- **knowledge_agent.py**: uses `state["detected_org"]` only for the progress message. The retrieval-failure branch returns `error` but no `latency_ms`. The answer prompt restricts the model to retrieved context and asks for file-name citations; `sources` is the de-duplicated `file_name` set.
- **research_agent.py**: search → read up to `settings.research["max_urls_to_read"]` pages sequentially → synthesis. If every page read fails it falls back to search snippets. Source numbering in the prompt (`[1]`, `[2]`) is by position in the list actually used, so keep prompt numbering and `source_urls` order aligned.
- **author_agent.py**: the only place that emits `agent_complete`. Order matters: polish, then `mask_pii`, then sources are appended. Sources are added after masking, so they are not PII-masked. Do not reorder without handling that.
