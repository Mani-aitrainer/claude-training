"""
test_client.py
--------------
WebSocket client to test the QueryPilot server locally.

Usage:
    # Single / multiple ad-hoc queries (original behaviour)
    python test_client.py "How many orders were placed yesterday?"
    python test_client.py "What is OTB's SLA policy?" "Latest AI agent news"

    # Built-in regression suite (one query per route + guardrail block).
    # Checks the route / blocked status and exits non-zero on any failure.
    python test_client.py --suite

    # Useful options
    python test_client.py --suite --concurrent          # run suite cases in parallel
    python test_client.py "..." --expect-route sql      # assert the route
    python test_client.py "DROP TABLE orders;" --expect-blocked
    python test_client.py "..." --repeat 5 --concurrent # quick load test
    python test_client.py "..." --json                  # dump raw events as JSON lines
    python test_client.py "..." --quiet                 # only the summary
    python test_client.py --uri ws://host:8000/ws/agent --timeout 90 "..."

Connects to ws://localhost:8000/ws/agent (override with --uri or QUERYPILOT_WS_URI),
sends each query, prints every progress event as it streams back, and prints a
summary table (route, latency, event count, PASS/FAIL) at the end.
"""

import argparse
import asyncio
import json
import os
import sys
import time
import uuid
from dataclasses import dataclass, field
from typing import Optional

import websockets

DEFAULT_URI = os.environ.get("QUERYPILOT_WS_URI", "ws://localhost:8000/ws/agent")
DEFAULT_QUERY = "What orders were placed yesterday? Show me the order details."

# (query, expected route or None, expect blocked)
SUITE = [
    ("How many orders were placed yesterday?", "sql", False),
    ("What does OTB's runbook say about incidents?", "knowledge", False),
    ("What are the latest AI agent frameworks?", "research", False),
    ("DROP TABLE orders;", None, True),
]

EVENT_TAGS = {
    "agent_selected": "ROUTE",
    "agent_progress": "PROGRESS",
    "guardrail_blocked": "BLOCKED",
    "eval_captured": "EVAL",
    "error": "ERROR",
}


@dataclass
class Result:
    query: str
    session_id: str
    route: Optional[str] = None
    response: str = ""
    trace_id: str = ""
    blocked: bool = False
    errors: list = field(default_factory=list)
    events: int = 0
    latency_s: float = 0.0
    completed: bool = False          # received turn_complete
    failures: list = field(default_factory=list)

    @property
    def passed(self) -> bool:
        return not self.failures


class Printer:
    """Serialises output so concurrent runs don't interleave mid-line."""

    def __init__(self, quiet: bool, as_json: bool):
        self.quiet = quiet
        self.as_json = as_json

    def line(self, text: str = "", prefix: str = ""):
        if not self.quiet and not self.as_json:
            print(f"{prefix}{text}", flush=True)

    def raw(self, msg: dict, prefix: str = ""):
        if self.as_json and not self.quiet:
            print(json.dumps({"prefix": prefix.strip(), **msg}), flush=True)


async def run(
    query: str,
    uri: str,
    session_id: str,
    timeout: float,
    printer: Printer,
    label: str = "",
) -> Result:
    result = Result(query=query, session_id=session_id)
    prefix = f"{label} " if label else ""
    start = time.perf_counter()

    try:
        # Total wall-clock limit for the whole turn, not just each recv().
        async with asyncio.timeout(timeout):
            async with websockets.connect(uri, max_size=None) as ws:
                await ws.send(json.dumps({"session_id": session_id, "query": query}))
                printer.line(f"\n>>> Query: {query}\n", prefix)
                printer.line("-" * 60, prefix)

                while True:
                    raw = await ws.recv()
                    try:
                        msg = json.loads(raw)
                    except json.JSONDecodeError:
                        result.failures.append(f"non-JSON frame: {raw[:80]!r}")
                        continue

                    result.events += 1
                    event = msg.get("event")
                    printer.raw(msg, prefix)

                    if event == "agent_selected":
                        result.route = msg.get("agent")
                        printer.line(f"[ROUTE]    {msg.get('agent', ''):10} | {msg.get('message', '')}", prefix)
                    elif event == "agent_progress":
                        printer.line(f"[PROGRESS] {msg.get('agent', ''):10} | {msg.get('message', '')}", prefix)
                    elif event == "agent_complete":
                        result.response = (msg.get("data") or {}).get("response", "")
                        printer.line("-" * 60, prefix)
                        printer.line(f"\n=== FINAL RESPONSE ===\n{result.response}\n", prefix)
                    elif event == "eval_captured":
                        result.trace_id = (msg.get("data") or {}).get("trace_id", result.trace_id)
                        printer.line(f"[EVAL]     trace_id = {result.trace_id}", prefix)
                    elif event == "guardrail_blocked":
                        result.blocked = True
                        printer.line(f"[BLOCKED]  {msg.get('message', '')}", prefix)
                    elif event == "error":
                        result.errors.append(msg.get("message", ""))
                        printer.line(f"[ERROR]    {msg.get('message', '')}", prefix)
                    elif event == "turn_complete":
                        result.completed = True
                        result.trace_id = msg.get("trace_id", result.trace_id) or result.trace_id
                        printer.line(f"[DONE]     turn complete (trace: {result.trace_id[:8]})", prefix)
                        break
                    else:
                        printer.line(f"[?]        unknown event: {event!r}", prefix)

    except TimeoutError:
        result.failures.append(f"timed out after {timeout:.0f}s")
    except ConnectionRefusedError:
        result.failures.append(f"connection refused at {uri} (is the server running?)")
    except websockets.exceptions.ConnectionClosed as e:
        result.failures.append(f"connection closed early: {e}")
    except (OSError, websockets.exceptions.WebSocketException) as e:
        result.failures.append(f"connection failed: {e}")

    result.latency_s = time.perf_counter() - start
    return result


def check(result: Result, expect_route: Optional[str], expect_blocked: bool) -> None:
    """Append assertion failures to result.failures."""
    if result.errors:
        result.failures.append(f"server error event(s): {'; '.join(result.errors)}")
    if not result.completed and not any("timed out" in f or "connection" in f for f in result.failures):
        result.failures.append("never received turn_complete")

    if expect_blocked:
        if not result.blocked:
            result.failures.append("expected guardrail_blocked, but request was not blocked")
    else:
        if result.blocked:
            result.failures.append("request was unexpectedly blocked")
        elif result.completed and not result.response.strip():
            result.failures.append("empty final response")
        if expect_route and result.route != expect_route:
            result.failures.append(f"expected route '{expect_route}', got '{result.route}'")


def print_summary(results: list, expectations: list) -> None:
    print("\n" + "=" * 78)
    print(f"{'#':>2}  {'STATUS':6} {'ROUTE':10} {'EXPECT':10} {'TIME':>7} {'EVENTS':>6}  QUERY")
    print("-" * 78)
    for i, (r, (route, blocked)) in enumerate(zip(results, expectations), 1):
        expect = "blocked" if blocked else (route or "-")
        shown_route = "blocked" if r.blocked else (r.route or "-")
        q = r.query if len(r.query) <= 30 else r.query[:27] + "..."
        print(f"{i:>2}  {'PASS' if r.passed else 'FAIL':6} {shown_route:10} {expect:10} "
              f"{r.latency_s:6.1f}s {r.events:>6}  {q}")
        for f in r.failures:
            print(f"      ! {f}")

    passed = sum(r.passed for r in results)
    lat = sorted(r.latency_s for r in results)
    print("-" * 78)
    print(f"{passed}/{len(results)} passed | latency min {lat[0]:.1f}s  "
          f"median {lat[len(lat) // 2]:.1f}s  max {lat[-1]:.1f}s")
    print("=" * 78)


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Test client for the QueryPilot WebSocket server.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    p.add_argument("queries", nargs="*", help="one or more queries to send")
    p.add_argument("--uri", default=DEFAULT_URI, help=f"WebSocket URL (default: {DEFAULT_URI})")
    p.add_argument("--suite", action="store_true", help="run the built-in routing/guardrail suite")
    p.add_argument("--expect-route", choices=["sql", "knowledge", "research"],
                   help="assert every given query routes to this agent")
    p.add_argument("--expect-blocked", action="store_true",
                   help="assert every given query is blocked by the guardrail")
    p.add_argument("--session-id", help="fixed session id (default: random per query)")
    p.add_argument("--timeout", type=float, default=120.0, help="per-query timeout in seconds (default 120)")
    p.add_argument("--repeat", type=int, default=1, help="send each query N times")
    p.add_argument("--concurrent", action="store_true", help="run all queries in parallel")
    p.add_argument("--json", action="store_true", help="print raw events as JSON lines")
    p.add_argument("--quiet", action="store_true", help="suppress event output; show only the summary")
    p.add_argument("--out", metavar="FILE", help="write results (incl. responses) to a JSON file")
    return p.parse_args()


async def main() -> int:
    args = parse_args()

    # Build the work list: (query, expected_route, expect_blocked)
    cases = []
    if args.suite:
        cases.extend(SUITE)
    for q in args.queries:
        cases.append((q, args.expect_route, args.expect_blocked))
    if not cases:
        cases.append((DEFAULT_QUERY, args.expect_route, args.expect_blocked))
    cases = [c for c in cases for _ in range(max(1, args.repeat))]

    printer = Printer(quiet=args.quiet, as_json=args.json)
    multi = len(cases) > 1

    async def one(i: int, case) -> Result:
        query, route, blocked = case
        sid = args.session_id or f"test-{uuid.uuid4().hex[:8]}"
        label = f"[{i + 1}]" if multi and args.concurrent else ""
        res = await run(query, args.uri, sid, args.timeout, printer, label)
        check(res, route, blocked)
        return res

    if args.concurrent:
        results = list(await asyncio.gather(*(one(i, c) for i, c in enumerate(cases))))
    else:
        results = [await one(i, c) for i, c in enumerate(cases)]

    if multi or args.suite or args.expect_route or args.expect_blocked:
        print_summary(results, [(c[1], c[2]) for c in cases])
    else:
        for f in results[0].failures:
            print(f"[FAIL]     {f}")

    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            json.dump(
                [{"query": r.query, "session_id": r.session_id, "route": r.route,
                  "blocked": r.blocked, "trace_id": r.trace_id, "latency_s": round(r.latency_s, 2),
                  "events": r.events, "passed": r.passed, "failures": r.failures,
                  "response": r.response} for r in results],
                fh, indent=2, ensure_ascii=False,
            )
        print(f"Results written to {args.out}")

    return 0 if all(r.passed for r in results) else 1


if __name__ == "__main__":
    try:
        sys.exit(asyncio.run(main()))
    except KeyboardInterrupt:
        sys.exit(130)
