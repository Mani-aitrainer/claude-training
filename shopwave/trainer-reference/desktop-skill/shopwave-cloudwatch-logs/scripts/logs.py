"""Query a ShopWave CloudWatch export (JSON Lines) offline: the Desktop twin of the CLI scripts.

Usage: python logs.py <file.jsonl> <command> [args]
  errors                      ERROR/WARN by event and reason, plus errors per hour
  funnel                      visit -> cart -> checkout -> order (unique sessions), revenue
  session <sessionId>         every event of one session, in order
  session --event <name>      sessions that hit an event (e.g. checkout_failed), then trace the first
  recent [n=20]               latest n events
  coupons                     coupon applied/failed by code and reason
  searches                    searches with no results, by term
  pii                         events that carry email or phone (counts only, values never printed)
  summary                     event counts by level, the quick overview
Standard library only, so it runs in any sandbox.
"""
import json
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

FUNNEL = ["page_view", "add_to_cart", "checkout_opened", "order_placed"]
PII_KEYS = ("email", "phone", "name", "address")


def load(path):
    events, bad = [], 0
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                bad += 1
                continue
            if isinstance(e, dict) and "event" in e:
                e["data"] = e.get("data") or {}
                events.append(e)
            else:
                bad += 1
    events.sort(key=lambda e: e.get("ts") or 0)
    return events, bad


def when(ts):
    return datetime.fromtimestamp(ts / 1000, timezone.utc).strftime("%Y-%m-%d %H:%M:%S") if ts else "-"


def table(rows, cols, title=None):
    if title:
        print(f"# {title}")
    if not rows:
        print("(0 rows)\n")
        return
    rows = [[str(r.get(c, "")) for c in cols] for r in rows]
    w = [max(len(c), *(len(r[i]) for r in rows)) for i, c in enumerate(cols)]
    print("  ".join(c.ljust(w[i]) for i, c in enumerate(cols)))
    print("  ".join("-" * w[i] for i in range(len(cols))))
    for r in rows:
        print("  ".join(v.ljust(w[i]) for i, v in enumerate(r)))
    print()


def reason(e):
    d = e["data"]
    return d.get("reason") or d.get("message") or "-"


def cmd_errors(ev, _):
    c, s = Counter(), defaultdict(set)
    per_hour = Counter()
    for e in ev:
        if e.get("level") in ("ERROR", "WARN"):
            k = (e["level"], e["event"], reason(e))
            c[k] += 1
            s[k].add(e.get("sessionId"))
            if e["level"] == "ERROR":
                per_hour[when(e.get("ts"))[:13] + ":00"] += 1
    table([{"level": k[0], "event": k[1], "reason": k[2], "count": n, "sessions": len(s[k])}
           for k, n in c.most_common(20)], ["level", "event", "reason", "count", "sessions"],
          "Errors and warnings by event and reason")
    table([{"hour_utc": h, "errors": n} for h, n in sorted(per_hour.items(), reverse=True)[:24]],
          ["hour_utc", "errors"], "Errors per hour (UTC)")


def cmd_funnel(ev, _):
    by = defaultdict(set)
    for e in ev:
        by[e["event"]].add(e.get("sessionId"))
    rows, prev = [], None
    for step in FUNNEL:
        n = len(by.get(step, ()))
        rows.append({"step": step, "sessions": n,
                     "drop_from_previous": "-" if not prev else f"{round(100 * (1 - n / prev), 1)}%"})
        prev = n or prev
    table(rows, ["step", "sessions", "drop_from_previous"], "Funnel by unique sessions")
    orders = [e for e in ev if e["event"] == "order_placed"]
    rev = sum(int(e["data"].get("total", 0)) for e in orders)
    lat = [e["data"]["latencyMs"] for e in orders if "latencyMs" in e["data"]]
    table([{"orders": len(orders), "revenue_inr": rev,
            "avg_order_inr": round(rev / len(orders)) if orders else 0,
            "avg_latency_ms": round(sum(lat) / len(lat)) if lat else "-"}],
          ["orders", "revenue_inr", "avg_order_inr", "avg_latency_ms"], "Revenue and order stats")


def cmd_session(ev, args):
    if not args:
        sys.exit("Usage: session <sessionId> | session --event <event_name>")
    if args[0] == "--event":
        name = args[1] if len(args) > 1 else sys.exit("Usage: session --event <event_name>")
        sids = []
        for e in ev:
            if e["event"] == name and e.get("sessionId") not in sids:
                sids.append(e.get("sessionId"))
        print(f"# Sessions that hit {name}: {len(sids)}")
        print(", ".join(map(str, sids[:20])) or "(none)")
        print()
        if not sids:
            return
        sid = sids[0]
    else:
        sid = args[0]
    rows = [{"time_utc": when(e.get("ts")), "level": e.get("level"), "event": e["event"],
             "product": e["data"].get("productId", ""), "total": e["data"].get("total", ""),
             "reason": e["data"].get("reason", "")}
            for e in ev if e.get("sessionId") == sid]
    table(rows, ["time_utc", "level", "event", "product", "total", "reason"], f"Session {sid}")


def cmd_recent(ev, args):
    n = int(args[0]) if args else 20
    table([{"time_utc": when(e.get("ts")), "level": e.get("level"), "event": e["event"],
            "session": e.get("sessionId"), "reason": e["data"].get("reason", "")} for e in ev[-n:]],
          ["time_utc", "level", "event", "session", "reason"], f"Latest {n} events")


def cmd_coupons(ev, _):
    c = Counter((e["event"], e["data"].get("code"), e["data"].get("reason", "-"))
                for e in ev if e["event"] in ("coupon_applied", "coupon_failed"))
    table([{"event": k[0], "code": k[1], "reason": k[2], "uses": n} for k, n in c.most_common(15)],
          ["event", "code", "reason", "uses"], "Coupon usage")


def cmd_searches(ev, _):
    c = Counter(str(e["data"].get("term", "")).lower() for e in ev if e["event"] == "search_no_results")
    table([{"term": t, "times": n} for t, n in c.most_common(15)], ["term", "times"],
          "Searches that found nothing")


def cmd_pii(ev, _):
    c, s = Counter(), defaultdict(set)
    for e in ev:
        found = [k for k in PII_KEYS if k in e["data"]]
        if found:
            k = (e["event"], "+".join(found))
            c[k] += 1
            s[k].add(e.get("sessionId"))
    table([{"event": k[0], "pii_fields": k[1], "events": n, "sessions": len(s[k])} for k, n in c.most_common()],
          ["event", "pii_fields", "events", "sessions"], "PII check (values are never printed)")


def cmd_summary(ev, _):
    c = Counter((e.get("level"), e["event"]) for e in ev)
    table([{"level": k[0], "event": k[1], "count": n} for k, n in c.most_common(30)],
          ["level", "event", "count"], "Event counts")


COMMANDS = {"errors": cmd_errors, "funnel": cmd_funnel, "session": cmd_session, "recent": cmd_recent,
            "coupons": cmd_coupons, "searches": cmd_searches, "pii": cmd_pii, "summary": cmd_summary}

if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[2] not in COMMANDS:
        sys.exit(__doc__)
    events, bad = load(sys.argv[1])
    stamps = [e["ts"] for e in events if e.get("ts")]
    first, last = (min(stamps), max(stamps)) if stamps else (None, None)
    sessions = len({e.get("sessionId") for e in events})
    print(f"File window (UTC): {when(first)} -> {when(last)} | {len(events)} events | {sessions} sessions"
          + (f" | {bad} unreadable lines skipped" if bad else "") + "\n")
    COMMANDS[sys.argv[2]](events, sys.argv[3:])
