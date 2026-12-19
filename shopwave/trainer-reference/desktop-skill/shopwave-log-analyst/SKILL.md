---
name: shopwave-log-analyst
description: Analyses an exported ShopWave log file (JSON Lines, made by the cloudwatch-logs skill's export.sh) and writes a short incident or business summary for managers. Use when the user uploads shopwave-logs.jsonl or asks for a ShopWave log report, funnel, or checkout-failure summary from a file.
---

# ShopWave log analyst (Claude Desktop)

The user uploads `shopwave-logs.jsonl`. Each line is one JSON event:
`{ts, level, event, sessionId, data:{...}}`.

## Steps
1. Run `python scripts/analyze_logs.py <uploaded file>`. It prints a JSON summary
   (funnel, errors by reason, revenue, coupons, top searches with no results).
2. Write the report in this shape. Keep it under one page:
   - **Headline**: one sentence on the business impact.
   - **Funnel**: Visit → Cart → Checkout → Order, with % drop at each step.
   - **Top problems**: at most 3, each with the count and who is affected.
   - **Recommended actions**: 3 bullets, each with an owner (Dev / Ops / Business).
3. If the user asks for a slide or a chart, build it from the script's JSON. Never invent numbers.

## Rules
- If `pii_events` in the summary is above 0, add a **⚠ Compliance** line at the top:
  PII (email or phone) was found in the logs and must be fixed.
- Use INR (₹) for money.
