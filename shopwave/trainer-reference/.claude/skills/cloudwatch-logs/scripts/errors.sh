#!/usr/bin/env bash
# Error and warning breakdown.  Usage: errors.sh [hours=24]
source "$(dirname "$0")/_common.sh"
HOURS="${1:-24}"

echo "# Errors and warnings by event and reason, last ${HOURS}h"
run_insights '
fields event, level, coalesce(data.reason, data.message, "-") as reason
| filter level in ["ERROR", "WARN"]
| stats count(*) as count, count_distinct(sessionId) as sessions by level, event, reason
| sort count desc
| limit 20' "$HOURS"

echo
echo "# Errors per 15 minutes"
run_insights '
filter level = "ERROR"
| stats count(*) as errors by bin(15m) as window
| sort window desc
| limit 16' "$HOURS"
