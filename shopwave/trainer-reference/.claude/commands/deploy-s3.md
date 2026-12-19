---
description: Run the tests, then deploy ShopWave to S3 behind CloudFront (HTTPS)
argument-hint: <bucket-name>
allowed-tools: Bash(git branch --show-current), Bash(git status --short *), Bash(node tests/cart.test.js), Bash(bash infra/deploy-cloudfront.sh *)
---

Current branch: !`git branch --show-current`
Uncommitted changes: !`git status --short .`

Deploy ShopWave to the S3 bucket `$0`:

1. Run `node tests/cart.test.js`. If any test fails, stop and show the failures.
2. Check `js/config.js` has a non-empty `identityPoolId`. If it's empty, warn me that the
   site will log locally only, and ask whether to continue.
3. Run `bash infra/deploy-cloudfront.sh $0`.
4. Reply with the https:// CloudFront URL, and remind me to open it and check the footer chip says "Logs → CloudWatch".
