---
description: Add a new tracked log event to ShopWave
argument-hint: <event_name> <INFO|WARN|ERROR> <where in the UI>
---

Add the log event `$0` at level `$1`, fired when: $2

- Call `ShopLogger.info|warn|error("$0", {...})` in the right handler in `js/app.js`.
- Keep `data` small: IDs, counts, amounts and reasons only. No email, phone, name or address.
- Add a row for `$0` to the table in `docs/event-schema.md`.
- Show me the diff. Don't change anything else.
