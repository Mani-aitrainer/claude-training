#!/usr/bin/env bash
# Run any Logs Insights query.  Usage: insights.sh "<query>" [hours=24]
source "$(dirname "$0")/_common.sh"
QUERY="${1:?Usage: insights.sh \"<query>\" [hours]}"
HOURS="${2:-24}"

echo "# Insights on $LOG_GROUP, last ${HOURS}h"
run_insights "$QUERY" "$HOURS"
