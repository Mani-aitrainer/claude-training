"""Summarise a ShopWave JSON Lines log export.

Usage: python analyze_logs.py shopwave-logs.jsonl
Prints one JSON object with funnel, errors, revenue, coupons and PII findings.
"""
import json
import sys
from collections import Counter, defaultdict

FUNNEL = ["page_view", "add_to_cart", "checkout_opened", "order_placed"]


def main(path):
    sessions_by_event = defaultdict(set)
    errors = Counter()
    warnings = Counter()
    coupons = Counter()
    no_results = Counter()
    pii_events = Counter()
    orders, revenue, latencies = 0, 0, []
    first_ts, last_ts, bad_lines = None, None, 0

    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                bad_lines += 1
                continue
            ev, data, sid = e.get("event"), e.get("data") or {}, e.get("sessionId")
            ts = e.get("ts")
            if ts:
                first_ts = ts if first_ts is None else min(first_ts, ts)
                last_ts = ts if last_ts is None else max(last_ts, ts)

            sessions_by_event[ev].add(sid)
            if e.get("level") == "ERROR":
                errors[f"{ev}:{data.get('reason') or data.get('message', '-')}"] += 1
            elif e.get("level") == "WARN":
                warnings[f"{ev}:{data.get('reason', '-')}"] += 1
            if ev == "order_placed":
                orders += 1
                revenue += int(data.get("total", 0))
                if "latencyMs" in data:
                    latencies.append(data["latencyMs"])
            if ev in ("coupon_applied", "coupon_failed"):
                coupons[f"{data.get('code')}:{'ok' if ev == 'coupon_applied' else data.get('reason')}"] += 1
            if ev == "search_no_results":
                no_results[str(data.get("term", "")).lower()] += 1
            if "email" in data or "phone" in data:
                pii_events[ev] += 1

    funnel = []
    prev = None
    for step in FUNNEL:
        n = len(sessions_by_event.get(step, set()))
        drop = None if not prev else round(100 * (1 - n / prev), 1)
        funnel.append({"step": step, "sessions": n, "drop_pct_from_previous": drop})
        prev = n or prev

    print(json.dumps({
        "window": {"first_ts": first_ts, "last_ts": last_ts},
        "funnel": funnel,
        "orders": orders,
        "revenue_inr": revenue,
        "avg_order_inr": round(revenue / orders) if orders else 0,
        "avg_checkout_latency_ms": round(sum(latencies) / len(latencies)) if latencies else None,
        "errors": errors.most_common(10),
        "warnings": warnings.most_common(10),
        "coupons": coupons.most_common(10),
        "searches_with_no_results": no_results.most_common(10),
        "pii_events": sum(pii_events.values()),
        "pii_by_event": dict(pii_events),
        "unparseable_lines": bad_lines,
    }, indent=2))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python analyze_logs.py <file.jsonl>")
    main(sys.argv[1])
