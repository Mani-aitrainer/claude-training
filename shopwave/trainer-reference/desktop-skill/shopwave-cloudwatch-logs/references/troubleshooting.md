# Troubleshooting (Claude Desktop)

| Problem | What to do |
|---|---|
| No file attached | Ask the user to attach `shopwave-logs.jsonl`. A developer creates it in the CLI with `bash .claude/skills/cloudwatch-logs/scripts/export.sh 24`. For practice, use `sample-logs/shopwave-logs.sample.jsonl`. |
| "File not found" | Use the uploaded file's real path in the sandbox, not just its name. List the uploads folder if unsure. |
| `0 events` or lots of "unreadable lines" | The file is not JSON Lines (one JSON object per line). A CloudWatch console CSV or a JSON array won't work: re-export with `export.sh`. |
| Numbers look old | The file is a snapshot from when it was exported. Desktop cannot read CloudWatch live; ask for a fresh export. |
| User asks to "check CloudWatch now" | Explain that Desktop has no AWS access. Live queries need the CLI `cloudwatch-logs` skill. |
| Skill isn't used | Check that code execution and this skill are turned on in Settings → Capabilities. |
