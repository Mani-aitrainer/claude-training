#!/usr/bin/env bash
# Export raw events to a JSON Lines file (one event per line), for sharing or
# uploading to Claude Desktop.  Usage: export.sh [hours=24] [outfile=shopwave-logs.jsonl]
source "$(dirname "$0")/_common.sh"
HOURS="${1:-24}"
OUT="${2:-shopwave-logs.jsonl}"

START_MS=$(( ($(date +%s) - HOURS * 3600) * 1000 ))

aws_ logs filter-log-events --log-group-name "$LOG_GROUP" \
  --start-time "$START_MS" --query 'events[*].message' --output json \
  | "$PY" -c "import sys, json; [print(m) for m in json.load(sys.stdin)]" > "$OUT"

echo "Wrote $(wc -l < "$OUT" | tr -d ' ') events to $OUT"
echo "Upload this file to Claude Desktop with the shopwave-log-analyst skill to analyse it."
