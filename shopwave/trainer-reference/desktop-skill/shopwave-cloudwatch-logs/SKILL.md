---
name: shopwave-cloudwatch-logs
description: Investigates ShopWave's CloudWatch logs from an uploaded export file (shopwave-logs.jsonl, made by export.sh in the CLI). Use when the user asks what went wrong on the store, wants errors or failures, a checkout failure breakdown, the conversion funnel, coupon or search problems, a session traced, or a PII check, and has uploaded or can upload the log export. Ops-style answers; for a one-page manager report use shopwave-log-analyst.
---

# ShopWave CloudWatch logs (Claude Desktop)

This is the Desktop version of the CLI `cloudwatch-logs` skill. Desktop runs in a cloud sandbox
with **no AWS access**, so it never calls CloudWatch. It reads the file the user uploads instead.

- Input: `shopwave-logs.jsonl`, one JSON event per line: `{ts, level, event, sessionId, data:{...}}`.
  A developer makes it with `bash .claude/skills/cloudwatch-logs/scripts/export.sh 24` in the CLI.
- No file attached? Ask for it (or for `sample-logs/shopwave-logs.sample.jsonl`). Don't guess numbers.
- Event names and fields: `references/event-schema.md`. Read it only if you need a field name.

## Pick the command that fits the question

Run `python scripts/logs.py <uploaded file> <command>` (use the uploaded file's actual path).

| The user asks… | Command |
|---|---|
| "Any errors?" / "why are checkouts failing?" | `errors` |
| "How is conversion?" / "where do users drop off?" | `funnel` |
| "What did session X do?" / "trace the session that hit Y" | `session <sessionId>` or `session --event <event_name>` |
| "Show the latest events" | `recent [n]` |
| "Which coupons fail?" / "what do people search for and not find?" | `coupons` · `searches` |
| "Are we leaking PII?" | `pii` |
| Anything else | `summary` first; if that doesn't answer it, read `references/recipes.md` |

Every command prints a plain table and the time window covered by the file.

## Steps
1. Run the matching command once. Don't re-run it to "double check".
2. Answer in this shape:
   - **Headline**: one sentence ("Checkout failures are mostly `payment_gateway_timeout`").
   - **Numbers**: a small table, at most 10 rows.
   - **Likely cause**: what the failure reason means for the customer.
   - **Next step**: one concrete suggestion, with an owner (Dev / Ops / Business).
3. Always say which time window the file covers. Data is as fresh as the export, not live.

## Rules
- Read-only: analyse the file, never edit it.
- 0 rows → say so plainly and suggest exporting a longer window. Don't invent data.
- If `pii` finds anything, put a **⚠ Compliance** line at the top of every answer.
  Never repeat the actual email addresses or phone numbers; give counts by event only.
- Money is whole rupees: show it as ₹ with Indian grouping (₹55,877).
- If the script fails, read `references/troubleshooting.md`.
