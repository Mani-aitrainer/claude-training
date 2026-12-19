# ShopWave: demo storefront for Sections 3 & 4

A one-page shop (HTML and jQuery, no build) that **logs every user action to AWS CloudWatch**.
It is small on purpose: Claude loads it into context in seconds, which leaves the session free for
slash commands, skills and subagents.

```
shopwave/
├── index.html, css/, js/        ← the app (cart.js = pure logic, app.js = UI, cloudwatch-logger.js)
├── tests/                       ← node tests/cart.test.js  or open tests/index.html
├── docs/event-schema.md         ← every log event
├── infra/                       ← setup-aws.sh · deploy-cloudfront.sh · teardown-aws.sh (AWS CLI)
├── sample-logs/                 ← 325 fake events, used when AWS isn't available
└── trainer-reference/           ← finished .claude/ files: copy them in as you teach
    ├── .claude/commands/        add-feature · log-event · deploy-s3
    ├── .claude/skills/cloudwatch-logs/   SKILL.md + scripts/ + references/
    ├── .claude/agents/          code-reviewer · tester · security-reviewer
    ├── .claude/settings.json
    └── desktop-skill/           shopwave-log-analyst(.zip) for Claude Desktop
```

## Run it in 30 seconds (no AWS)
```bash
cd shopwave
python -m http.server 8080      # open http://localhost:8080
```
The footer chip says **Logs → local only**. Click **Show log events** to see each event live.

## Connect CloudWatch
Prerequisites: AWS CLI v2, Git Bash on Windows, and an IAM user allowed to create log groups, Cognito pools and IAM roles.

```bash
export AWS_PROFILE=training AWS_REGION=ap-southeast-2
bash infra/setup-aws.sh                 # log group + Cognito pool + guest role, then writes js/config.js
python -m http.server 8080              # footer chip now says "Logs → CloudWatch"
aws logs tail shopwave-web --follow     # watch events arrive (5-second batches)
bash infra/deploy-cloudfront.sh shopwave-demo-<yourname>-2026   # private S3 + CloudFront (HTTPS)
```

How it works: the browser asks Cognito for **temporary** credentials. The guest IAM role may only call
`logs:CreateLogStream` and `logs:PutLogEvents` on `shopwave-web`. The page holds no keys.
Requests are SigV4-signed with WebCrypto, so no AWS SDK is needed.

To generate errors for the demo, tick **Chaos mode** in the footer. About 50% of checkouts then fail. A PIN code starting `000` always fails.

Clean up: `bash infra/teardown-aws.sh shopwave-demo-<yourname>-2026`.

## Teaching
See [docs/TRAINER-NOTES.md](docs/TRAINER-NOTES.md) for the demo script, seeded bugs and the Claude Desktop block.
