---
description: Add a small storefront feature, following ShopWave conventions, with logging and a test
argument-hint: <feature description>
---

Add this feature to ShopWave: **$ARGUMENTS**

Follow CLAUDE.md. In particular:
1. Put business rules in `js/cart.js` (pure functions) and DOM wiring in `js/app.js` (jQuery).
2. Log exactly one new `snake_case` event per new user action, through `ShopLogger`,
   and add it to `docs/event-schema.md`. Don't log PII.
3. Add at least one test to `tests/cart.test.js` if you changed `cart.js`.
4. Don't add frameworks, build steps or new files unless they're really needed.

When done, list the files you changed and the new log event names.
