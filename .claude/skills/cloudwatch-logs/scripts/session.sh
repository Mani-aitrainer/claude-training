#!/usr/bin/env bash
# Every event from one browser session, in order.  Usage: session.sh <sessionId> [hours=24]
source "$(dirname "$0")/_common.sh"
SID="${1:?Usage: session.sh <sessionId> [hours]}"
HOURS="${2:-24}"

# Allow only hex IDs so the value can't change the query.
[[ "$SID" =~ ^[a-f0-9]{6,32}$ ]] || { echo "sessionId must be hex" >&2; exit 2; }

echo "# Session $SID, last ${HOURS}h"
run_insights "
fields @timestamp, level, event, data.productId as product, data.total as total, data.reason as reason
| filter sessionId = '$SID'
| sort @timestamp asc
| limit 200" "$HOURS"
