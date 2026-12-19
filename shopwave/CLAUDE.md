# ShopWave: demo storefront (Sections 3 & 4)

A single-page shop: plain HTML, jQuery 3.7, no build step. It runs from S3 and logs to AWS CloudWatch.

## Files
- `index.html`: markup only, no inline JS
- `js/cart.js`: pure cart and pricing logic, no DOM (UMD, so it runs in Node and in the browser)
- `js/app.js`: jQuery UI and event logging
- `js/cloudwatch-logger.js`: `ShopLogger`, which sends logs to CloudWatch (Cognito plus SigV4). Edit with care.
- `js/config.js`: region, identity pool and log group. Written by `infra/setup-aws.sh`.
- `docs/event-schema.md`: every log event name and its fields
- `tests/cart.test.js`: run with `node tests/cart.test.js` or open `tests/index.html`

## Conventions
- Money is whole rupees (integers). Format it only in the UI, with `rupees()`.
- Business rules go in `cart.js`. `app.js` only wires the DOM to them.
- Build DOM with `$("<tag>").text(value)`. Never use `.html()` with user input.
- Every new user action logs **one** event in `snake_case`, through `ShopLogger.info|warn|error`.
  Add it to `docs/event-schema.md` in the same change.
- Never log PII: no email, phone, address or name. PIN code is allowed (needed for delivery analytics).
- Read prices from the `PRODUCTS` catalogue, never from DOM attributes.
- Keep it to one page: no frameworks and no bundler.

## Commands
- Run locally: `python -m http.server 8080`, then open http://localhost:8080
- Tests: `node tests/cart.test.js`
- AWS setup: `bash infra/setup-aws.sh`. Deploy (HTTPS, needed for CloudWatch logging): `bash infra/deploy-cloudfront.sh <bucket>`
