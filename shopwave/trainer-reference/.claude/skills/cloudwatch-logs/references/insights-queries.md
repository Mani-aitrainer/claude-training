# Logs Insights queries that work on shopwave-web

Load this file only when none of the bundled scripts answers the question.
Run any query with `scripts/insights.sh "<query>" [hours]`.

## Slowest successful orders
```
filter event = "order_placed"
| fields @timestamp, data.orderId as order, data.total as total, data.latencyMs as ms
| sort ms desc
| limit 10
```

## Searches that found nothing (catalogue gaps)
```
filter event = "search_no_results"
| stats count(*) as times by data.term as term
| sort times desc
| limit 15
```

## Most-added products
```
filter event = "add_to_cart"
| stats count(*) as adds, count_distinct(sessionId) as sessions by data.productId as product
| sort adds desc
```

## Checkout attempts by PIN code prefix (delivery coverage)
```
filter event = "checkout_started"
| fields substr(data.pincode, 0, 3) as prefix
| stats count(*) as attempts by prefix
| sort attempts desc
```

## JavaScript errors grouped by message
```
filter event in ["js_error", "unhandled_rejection"]
| stats count(*) as n, earliest(@timestamp) as first, latest(@timestamp) as last by data.message as message
| sort n desc
```

## PII leak check: events that carry an email or phone
```
filter @message like /"email":|"phone":/
| stats count(*) as leaking by event
```

## Syntax notes
- JSON fields are found automatically: `data.total`, `data.reason`, …
- `count_distinct` is approximate. That's fine for funnels.
- `bin(5m)` groups by time. `sort` must come after `stats`.
- String literals use double quotes. Regex goes in `/…/`.
