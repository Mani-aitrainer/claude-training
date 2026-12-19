#!/usr/bin/env bash
# Conversion funnel: visit → cart → checkout → order.  Usage: funnel.sh [hours=24]
source "$(dirname "$0")/_common.sh"
HOURS="${1:-24}"

echo "# Funnel by unique sessions, last ${HOURS}h"
run_insights '
filter event in ["page_view", "add_to_cart", "checkout_opened", "order_placed"]
| stats count_distinct(sessionId) as sessions by event
| sort sessions desc' "$HOURS"

echo
echo "# Revenue and order stats"
run_insights '
filter event = "order_placed"
| stats count(*) as orders, sum(data.total) as revenue_inr, avg(data.total) as avg_order_inr,
        avg(data.latencyMs) as avg_latency_ms' "$HOURS"

echo
echo "# Coupon usage"
run_insights '
fields event, data.code as code, coalesce(data.reason, "-") as reason
| filter event in ["coupon_applied", "coupon_failed"]
| stats count(*) as uses by event, code, reason
| sort uses desc' "$HOURS"
