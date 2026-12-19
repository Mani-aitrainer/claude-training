---
name: cloudwatch-logs
description: Read and analyse ShopWave's browser logs in AWS CloudWatch (log group shopwave-web). Use when the user asks what is happening in production or on the S3 site, wants recent errors, a checkout failure breakdown, a conversion funnel, a specific session traced, or logs exported for someone else. Read-only: it never changes AWS resources.
allowed-tools: Bash(bash .claude/skills/cloudwatch-logs/scripts/*), Bash(aws logs tail *), Bash(aws sts get-caller-identity*), Read
---

# CloudWatch logs for ShopWave

The app writes one JSON event per user action to CloudWatch Logs.
- Log group: `shopwave-web` (change it with env `LOG_GROUP`)
- Region: `AWS_REGION`, or `ap-southeast-2` if unset
- Event names and fields: see `docs/event-schema.md` in the repo. Read it only if you need a field name.

## Pick the script that fits the question

| The user asks… | Run |
|---|---|
| "What's happening right now?" / "show recent logs" | `bash .claude/skills/cloudwatch-logs/scripts/tail.sh [minutes] [filter]` |
| "Any errors?" / "why are checkouts failing?" | `bash .claude/skills/cloudwatch-logs/scripts/errors.sh [hours]` |
| "How is conversion?" / "where do users drop off?" | `bash .claude/skills/cloudwatch-logs/scripts/funnel.sh [hours]` |
| "What did session X do?" | `bash .claude/skills/cloudwatch-logs/scripts/session.sh <sessionId> [hours]` |
| "Export logs for the team / for Claude Desktop" | `bash .claude/skills/cloudwatch-logs/scripts/export.sh [hours] [outfile]` |
| Anything else | Write a Logs Insights query, then run `bash .claude/skills/cloudwatch-logs/scripts/insights.sh "<query>" [hours]`. Read `references/insights-queries.md` first for working examples. |

Defaults: 15 minutes for `tail`, 24 hours for everything else.

## Steps
1. If this is the first run in the session, check credentials with `aws sts get-caller-identity`.
   If it fails, stop and read `references/troubleshooting.md`.
2. Run the matching script. Scripts print plain tables. Don't re-query to "double check".
3. Answer in this shape:
   - **Headline**: one sentence ("Checkout failures doubled in the last hour, mostly `payment_gateway_timeout`").
   - **Numbers**: a small table, at most 10 rows.
   - **Likely cause**: link the failure reason to the code path in `js/app.js` when you can.
   - **Next step**: one concrete suggestion.
4. Never print raw session tokens or credentials. Session IDs are fine.

## Rules
- Read-only. Do not create, delete or change log groups, streams, retention or IAM.
- If a query returns 0 rows, say so plainly and suggest widening the time range.
  Don't invent data.
