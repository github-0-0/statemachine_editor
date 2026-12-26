"""Shows where the tokens of a chat went: py usage.py <session .jsonl>

Reads the counts that Claude Code saves with each chat. Prints no chat text and changes nothing.
Weighted tokens count each kind by its price relative to plain input.
"""
import collections
import datetime
import json
import pathlib
import sys

WEIGHTS = {"input": 1, "write_5m": 1.25, "write_1h": 2, "read": 0.1, "output": 5}
LONG_WAIT = 300  # seconds: how long an agent's cache lasts by default

sys.stdout.reconfigure(errors="backslashreplace")


def records(path):
    with open(path, encoding="utf-8", errors="replace") as lines:
        for line in lines:
            try:
                record = json.loads(line)
            except json.JSONDecodeError:
                continue  # the last line of a running chat can be cut off
            if isinstance(record, dict) and isinstance(record.get("message"), dict):
                yield record


def calls(path):
    """The usage of each call to the model, with its start time and the time of the previous line."""
    found, previous = {}, None
    for record in records(path):
        message = record["message"]
        if record.get("type") != "assistant" or not message.get("usage"):
            continue
        now = previous  # without a time, the tokens still count, but no wait is measured
        if record.get("timestamp"):
            now = datetime.datetime.fromisoformat(record["timestamp"].replace("Z", "+00:00")).timestamp()
        # One message is saved as several lines. The last one has the final counts.
        first, before = found.get(message["id"], (now, previous, None))[:2]
        found[message["id"]] = (first, before, message["usage"])
        previous = now
    return found.values()


def measure(path):
    total, last_context = collections.Counter(), 0
    for started, before, usage in calls(path):
        write = usage.get("cache_creation_input_tokens", 0)
        write_1h = (usage.get("cache_creation") or {}).get("ephemeral_1h_input_tokens", 0)
        read = usage.get("cache_read_input_tokens", 0)
        context = usage.get("input_tokens", 0) + write + read
        total.update(calls=1, input=usage.get("input_tokens", 0), write_5m=write - write_1h, write_1h=write_1h,
                     read=read, output=usage.get("output_tokens", 0))
        if before and started - before > LONG_WAIT and read < last_context * 0.6:
            total["rewritten"] += write
        total["largest"] = max(total["largest"], context)
        last_context = context
    total["weighted"] = sum(total[kind] * weight for kind, weight in WEIGHTS.items())
    return total


def row(name, task, total, everything):
    print(f"{name[:18]:18} {task[:40]:40} {total['calls']:5} {total['largest'] / 1e3:8.0f}k {total['output'] / 1e3:7.0f}k"
          f" {(total['write_5m'] + total['write_1h']) / 1e3:7.0f}k {total['read'] / 1e6:6.1f}M"
          f" {total['rewritten'] / 1e3:9.0f}k {100 * total['weighted'] / everything:5.1f}%")


def main():
    if len(sys.argv) != 2 or not pathlib.Path(sys.argv[1]).is_file():
        raise SystemExit("Usage: py usage.py <session .jsonl>")
    session = pathlib.Path(sys.argv[1])
    runs = [("main chat", "", measure(session))]
    for path in sorted((session.with_suffix("") / "subagents").glob("agent-*.jsonl")):
        about_path = path.with_suffix("").with_suffix(".meta.json")
        about = json.loads(about_path.read_text(encoding="utf-8")) if about_path.exists() else {}
        runs.append((about.get("agentType") or "agent", about.get("description") or "", measure(path)))
    everything = sum(total["weighted"] for _, _, total in runs)
    if not everything:
        raise SystemExit("No token counts in this file")

    print(f"{'role':18} {'task':40} {'calls':>5} {'largest':>9} {'output':>8} {'written':>8} {'read':>7} {'rewritten':>10} share")
    roles, counts = {}, collections.Counter()
    for name, task, total in sorted(runs, key=lambda run: -run[2]["weighted"]):
        row(name, task, total, everything)
        counts[name] += 1
        role = roles.setdefault(name, collections.Counter())
        largest = max(role["largest"], total["largest"])
        role.update(total)
        role["largest"] = largest
    print("\nPer role")
    for name, total in roles.items():
        row(name, f"{counts[name]} runs", total, everything)
    print(f"\n{everything / 1e6:.1f}M weighted tokens. "
          f"{sum(total['rewritten'] for total in roles.values()) / 1e6:.1f}M tokens were written again after waits of over 5 minutes.")


main()
