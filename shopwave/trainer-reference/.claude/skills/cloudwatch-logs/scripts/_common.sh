#!/usr/bin/env bash
# Shared settings for the cloudwatch-logs skill scripts.
set -euo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash: don't rewrite paths inside arguments
export AWS_PAGER=""

REGION="${AWS_REGION:-ap-southeast-2}"
LOG_GROUP="${LOG_GROUP:-shopwave-web}"

aws_() { aws --region "$REGION" "$@" | tr -d '\r'; }

# run_insights "<query>" <hours>  → prints results as a tab-separated table with a header
run_insights() {
  local query="$1" hours="${2:-24}"
  local end start qid status
  end="$(date +%s)"
  start=$(( end - hours * 3600 ))

  qid="$(aws_ logs start-query --log-group-name "$LOG_GROUP" \
          --start-time "$start" --end-time "$end" \
          --query-string "$query" --query queryId --output text)"

  for _ in $(seq 1 60); do
    status="$(aws_ logs get-query-results --query-id "$qid" --query status --output text)"
    case "$status" in
      Complete) break ;;
      Failed|Cancelled|Timeout) echo "Query $status" >&2; return 1 ;;
      *) sleep 1 ;;
    esac
  done

  aws_ logs get-query-results --query-id "$qid" --output json | "$PY" -c "$TABLE_PY"
}

# Python turns JSON results into an aligned table. Pick the first interpreter that actually runs:
# on Windows, "python3" is often the Microsoft Store placeholder, which exists but only prints an error.
PY=""
for cand in python3 python py; do
  if command -v "$cand" >/dev/null 2>&1 && "$cand" -c "import sys" >/dev/null 2>&1; then PY="$cand"; break; fi
done
[ -n "$PY" ] || { echo "Python 3 not found. Install it, or disable the Store alias (Settings > Apps > App execution aliases)." >&2; exit 1; }
TABLE_PY='
import sys, json
rows = [{c["field"]: c["value"] for c in r if c["field"] != "@ptr"} for r in json.load(sys.stdin)["results"]]
if not rows:
    print("(0 rows)"); sys.exit()
cols = []
for r in rows:
    cols += [k for k in r if k not in cols]
w = {c: max([len(c)] + [len(r.get(c, "")) for r in rows]) for c in cols}
print("  ".join(c.ljust(w[c]) for c in cols))
print("  ".join("-" * w[c] for c in cols))
for r in rows:
    print("  ".join(r.get(c, "").ljust(w[c]) for c in cols))
'
