# Trainer notes: ShopWave (Sections 3 & 4)

> Leave this file out of the learners' copy. It lists the seeded bugs.

## Seeded bugs: the subagents should find these

| # | Bug | Where | Found by |
|---|---|---|---|
| B1 | **PII in logs**: `checkout_started` logs `email` and `phone` to CloudWatch, against CLAUDE.md and the event schema | `js/app.js` checkout submit | security-reviewer, cloudwatch-logs skill (PII query) |
| B2 | **Stored/reflected XSS**: gift message is rendered with `.html()` (try `<img src=x onerror=alert(1)>`) | `js/app.js` order confirmation | security-reviewer, code-reviewer |
| B3 | **Price tampering**: cart reads the price from the button's `data-price` attribute, so a DevTools edit changes what you pay | `js/app.js` add-to-cart handler | security-reviewer, code-reviewer |
| B4 | **Coupon stacking**: applying `SAVE10` twice doubles the discount (no de-duplication) | `js/cart.js` `applyCoupon` | tester |
| B5 | **Stale coupon / negative total**: FLAT200 stays applied after items are removed below ₹1499, and with stacking (B4) the total goes below ₹0 (e.g. FLAT200 ×2 on a ₹299 cart) | `js/cart.js` `totals` | tester |

Reset between batches: `git checkout -- shopwave/js shopwave/tests`.

## Section 3: Slash commands & Skills (Claude CLI in VS Code)

| Step | Concept | Do this |
|---|---|---|
| 1 | Custom slash command | Copy `trainer-reference/.claude/commands/add-feature.md` → `.claude/commands/`. Run `/add-feature wishlist button on each product card` |
| 2 | Arguments `$0 $1 $2` (0-based) | `/log-event wishlist_added INFO "user clicks the heart icon"` |
| 3 | Bash pre-run `!` + `allowed-tools` | `/deploy-s3 shopwave-demo-mani-2026`. Shows git status inline, runs tests, then deploys |
| 4 | SKILL.md structure | Build `cloudwatch-logs` live: start from an empty folder, write the frontmatter (name and description), then the body |
| 5 | Progressive disclosure | Show that only the `description` sits in context at start. `references/insights-queries.md` loads only for unusual questions. Ask "which searches found nothing?" and watch it open the reference |
| 6 | Bundled scripts | "Why are checkouts failing in the last hour?" → it runs `errors.sh` and doesn't write ad-hoc AWS commands |
| 7 | Skills vs. prompts | The same question as a raw prompt: Claude improvises AWS CLI calls, the output format varies, and it asks for more permissions. With the skill: one script, the same shape every time |
| 8 | Team conventions | `CLAUDE.md` = always-on rules. Skill = loaded on demand. Command = run when typed. Commit all three in `.claude/` |

**Live demo script for the CloudWatch skill**
1. Turn on chaos mode on the S3 site, place 6–8 orders, and use PIN code `000111` once.
2. In Claude: *"What's going wrong with checkout on the live site?"* → the skill auto-triggers.
3. *"Trace the session that hit pincode_not_serviceable"* → `session.sh`.
4. *"Are we leaking any PII into CloudWatch?"* → it reads references and runs the PII query, which finds B1.
5. *"Export the last 24h so I can share it with the business team"* → `export.sh` (hands off to the Desktop block).

## Section 3: Claude Desktop block (about 10 min)
1. Settings → Capabilities → Skills → **Upload skill** → `trainer-reference/desktop-skill/shopwave-log-analyst.zip`.
2. New chat. Upload `sample-logs/shopwave-logs.sample.jsonl`, or the real export from step 5 above.
3. Prompt: *"Give me a one-page summary of this for the store manager."*
4. Teaching points:
   - The skill runs in Desktop's sandbox: it has your **file**, not your AWS account. CLI skill = acts on your machine. Desktop skill = analyses what you give it.
   - **Project instructions vs. Skill**: put "always use ₹, always flag PII" in a Desktop Project and it applies to every chat in that Project. A skill applies wherever its description matches, in any chat.
   - Same SKILL.md format in both places. Only the runtime differs.

## Section 4: Subagents (Claude CLI)

| Step | Concept | Do this |
|---|---|---|
| 1 | Definitions in `.claude/agents` | Copy the 3 agents. Run `/agents` to list them. Open one and point at the frontmatter |
| 2 | Tool scoping | security-reviewer = `Read, Grep, Glob` only, so it can't edit or run anything. tester has `Edit` (it only edits tests, per its prompt). Settings.json `deny` still applies to subagents |
| 3 | Model scoping | code-reviewer and tester → `sonnet`, security-reviewer → `opus`. A cost vs. depth discussion |
| 4 | Context isolation | Before: `/context` shows main-session usage. Run the security review. After: main context grew by the **summary** only, not the files it read |
| 5 | Parallel delegation | *"Use the code-reviewer, tester and security-reviewer subagents in parallel on the checkout flow, then merge their findings into one table."* All three run at once |
| 6 | When to delegate | Delegate: broad read-only sweeps, independent reviews, noisy test runs. Main session: small edits, anything that needs back-and-forth with you, and work where the context *is* the point (fixing B4 after the tester finds it) |

**Flow:** parallel review finds B1–B5 → fix B1 + B2 in the main session → rerun the tester only → `/deploy-s3` → CloudWatch skill confirms no more PII.

## Section 4: Claude Desktop block (about 5 min)
- Desktop chat has no `.claude/agents`. Show research mode, or a long analysis, where Claude splits the work itself.
- Prompt: *"Compare CloudWatch Logs, Datadog and Grafana Loki for a small team's browser logging: cost, setup and retention."* Point out the parallel searches.
- Takeaway: in the CLI **you** design the specialists (tools, model, prompt). In Desktop the delegation is built in and not configurable.

## Gotchas
- Logs arrive in 5-second batches. `aws logs tail --follow` shows them about 5–10 s after a click.
- Opening `index.html` from `file://` works in Chrome, but use `python -m http.server` to be safe.
- If Cognito returns `AccessDenied` for logs, check that the role was attached: rerun `setup-aws.sh` (it's safe to rerun).
- Unauthenticated Cognito credentials last 1 hour. The logger refreshes them automatically.
