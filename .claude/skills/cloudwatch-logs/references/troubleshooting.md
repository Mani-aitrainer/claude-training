# Troubleshooting the cloudwatch-logs skill

Load this file only when a script fails.

| Symptom | Cause | Fix |
|---|---|---|
| `Unable to locate credentials` | AWS CLI not configured | `aws configure --profile training`, then `export AWS_PROFILE=training` |
| `ExpiredToken` / `The security token included in the request is expired` | SSO session expired | `aws sso login --profile <profile>` |
| `ResourceNotFoundException: The specified log group does not exist` | Wrong region or setup not run | Check `AWS_REGION` matches `js/config.js`, or run `bash infra/setup-aws.sh` |
| `AccessDeniedException ... logs:StartQuery` | Your IAM user cannot read logs | Ask for `CloudWatchLogsReadOnlyAccess` |
| `(0 rows)` | No traffic in the window | Open the site and click around, or widen the window (`errors.sh 72`) |
| `aws: command not found` (Windows) | AWS CLI not on Git Bash PATH | Install AWS CLI v2 and reopen VS Code |
| Paths like `C:/Program Files/Git/...` in an error | Git Bash path conversion | Scripts set `MSYS_NO_PATHCONV=1`. Keep the log group name without a leading `/` |

Report the exact error line to the user. Don't retry more than once.
