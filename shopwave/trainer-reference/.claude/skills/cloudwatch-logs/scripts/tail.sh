#!/usr/bin/env bash
# Recent log lines.  Usage: tail.sh [minutes=15] [filter-pattern]
#   tail.sh 30 '{ $.level = "ERROR" }'
#   tail.sh 10 checkout_failed
source "$(dirname "$0")/_common.sh"

MINUTES="${1:-15}"
FILTER="${2:-}"

args=(logs tail "$LOG_GROUP" --since "${MINUTES}m" --format short)
[ -n "$FILTER" ] && args+=(--filter-pattern "$FILTER")

echo "# $LOG_GROUP, last ${MINUTES}m${FILTER:+, filter: $FILTER}"
aws_ "${args[@]}" | tail -n 200
