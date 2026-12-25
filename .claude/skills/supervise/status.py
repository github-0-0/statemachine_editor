"""Shows what the agents of a /supervise run are doing, and keeps its list of tasks.

  status.py start "<goal>" "<task 1>" "<task 2>"...   begin a list
  status.py task <number> <STATUS> [--note ...] [--before <ID>] [--results <file>]
  status.py                                           print a report
  status.py watch                                     keep the status file fresh, print only what needs attention

What an agent does is read from the log that Claude Code writes for it, never from what the agent claims.
An agent belongs to a task when its description says "Task 1" or "Review 1".
"""
import argparse
import collections
import datetime
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import time

LIMITS = "5,10,15"  # minutes without an update: INSPECT, INVESTIGATE, STALLED
FLAGS = ("INSPECT", "INVESTIGATE", "STALLED")
STATUSES = ("QUEUED", "EXPLORING", "PLANNING", "IMPLEMENTING", "TESTING", "REVIEWING", "BLOCKED", "COMPLETED", "FAILED")
OVER = ("COMPLETED", "FAILED")
DEFAULT_TIMEOUT, LONGEST_TIMEOUT = 2, 10  # minutes a command may take in Claude Code
REPEATS = 5  # so many equal calls look like a loop
JOB_TIME = 30  # minutes a background command may run before it can be flagged
IDLE = 10  # minutes without any work after which the watcher ends

SHELLS = ("Bash", "PowerShell")
EDITS = ("Edit", "Write", "NotebookEdit")
IS_TEST = re.compile(r"test\.sh(?! --list)|node --test|npm test|\b(?:py|python3?)\s+\S*_test\.py")
WRITES = re.compile(r"\bsed -i|\.write\(|write_text\(|git apply|\btee |(?:cat|echo|printf)\b[^\n|]*[^2&]>")
STARTED_JOB = re.compile(r"background(?:ed by user)? (?:with ID: |\(ID: )(\w+)")
ENDED_JOB = re.compile(r"<task-id>(\w+)</task-id>.*?<status>(\w+)</status>\s*(?:<summary>(.*?)</summary>)?", re.S)
GIVEN = re.compile(r"\bafter\b\W+(?:\w+\W+){0,2}?([0-9a-f]{40})\b", re.I)
VERDICT = re.compile(r"Verdict[^A-Za-z]*(APPROVED|CHANGES REQUESTED)")

sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")


# --- Agents, from their logs -------------------------------------------------------------------------------------

def messages(path):
    """The time, role, blocks and stop reason of each message in a log."""
    with open(path, encoding="utf-8", errors="replace") as lines:
        for line in lines:
            if not ('"type":"assistant"' in line or '"type":"user"' in line or '"queued_command"' in line):
                continue
            try:
                record = json.loads(line)
                when = datetime.datetime.fromisoformat(record["timestamp"].replace("Z", "+00:00")).timestamp()
                if record["type"] == "attachment":
                    yield when, "notice", [{"type": "text", "text": str(record["attachment"].get("prompt"))}], None
                elif record["type"] in ("user", "assistant"):
                    content = record["message"]["content"]
                    blocks = content if isinstance(content, list) else [{"type": "text", "text": content}]
                    yield when, record["type"], [b for b in blocks if isinstance(b, dict)], record["message"].get("stop_reason")
            except (ValueError, KeyError, TypeError, AttributeError):
                continue  # a line that is still being written, or of a kind this script does not know


def text_of(content):
    if isinstance(content, list):
        return "\n".join(str(part.get("text", "")) for part in content if isinstance(part, dict))
    return str(content or "")


def short(text, length=90):
    text = " ".join(str(text).split())
    return text if len(text) <= length else text[:length - 1] + "…"


def test_summary(output):
    """Counts the results of test.sh or Node. None if the output has neither."""
    passed, failed = re.findall(r"^PASS (\S+)", output, re.M), re.findall(r"^FAIL (\S+)", output, re.M)
    if passed or failed:
        return f"Tests: {len(passed)} passed, {len(failed)} failed" + (f" ({', '.join(failed)})" if failed else "")
    counts = dict(re.findall(r"^\W*(pass|fail) (\d+)", output, re.M))
    return f"Tests: {counts['pass']} passed, {counts['fail']} failed" if len(counts) == 2 else None


class Agent:
    """What one agent has done so far."""

    def __init__(self, path):
        self.id = path.stem.removeprefix("agent-")
        try:
            about = json.loads(path.with_suffix(".meta.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            about = None
        about = about if isinstance(about, dict) else {}
        self.role, self.about = about.get("agentType") or "agent", about.get("description") or ""
        self.finished = bool(about.get("finished"))
        number = re.search(r"\b(?:task|review)\s+(\d+)\b", self.about, re.I)
        self.task = int(number[1]) if number else None
        self.started = self.last = None
        self.phase = "PLANNING" if self.role == "Plan" else "REVIEWING" if self.role == "reviewer" else "EXPLORING"
        self.results, self.files = [], []  # results: (time, text)
        self.given, self.verdicts = None, []  # the snapshot to review, and verdicts as (time, verdict, snapshot)
        self.report = self.changed = self.stopped = None  # changed: (time, text), from the files themselves
        self.pending, self.jobs = {}, {}  # calls without a result, and background commands that still run
        self.recent = collections.deque(maxlen=2 * REPEATS)
        ended = False
        for when, role, blocks, stop in messages(path):
            if role == "notice":  # can be older than the agent itself, so it does not count as activity
                self.end_jobs(when, blocks)
                continue
            self.started, self.last = self.started or when, when
            ended = role == "assistant" and stop == "end_turn"
            for block in blocks:
                if block.get("type") == "tool_use":
                    self.called(when, block)
                elif block.get("type") == "tool_result":
                    self.returned(when, block)
                elif block.get("type") == "text" and role == "user":
                    self.report = None
                    self.pending.clear()  # calls that were interrupted never get a result
                    self.given = (GIVEN.findall(str(block.get("text"))) or [self.given])[-1]
                    self.end_jobs(when, [block])
                elif block.get("type") == "text" and ended:
                    self.said = (when, str(block.get("text")))
        if self.finished and ended and not self.jobs and not self.report and hasattr(self, "said"):
            self.deliver(*self.said)

    def called(self, when, block):
        name, given = str(block.get("name")), block.get("input")
        given = given if isinstance(given, dict) else {}
        self.pending[block.get("id")] = (when, name, given)
        self.recent.append((name, json.dumps(given, sort_keys=True)))
        if self.phase in ("PLANNING", "REVIEWING"):
            return
        if name in EDITS:
            self.phase = "IMPLEMENTING"
        elif name in SHELLS and IS_TEST.search(str(given.get("command"))):
            self.phase = "TESTING"
        elif name in SHELLS and WRITES.search(str(given.get("command"))):
            self.phase = "IMPLEMENTING"

    def returned(self, when, block):
        _, name, given = self.pending.pop(block.get("tool_use_id"), (when, "", {}))
        output = text_of(block.get("content"))
        if name in SHELLS:
            for job in STARTED_JOB.findall(output[:400]):
                self.jobs[job] = (when, given)
                return
            if IS_TEST.search(str(given.get("command"))) and test_summary(output):
                self.results.append((when, test_summary(output)))
        if block.get("is_error"):
            return
        if name in EDITS:
            file = str(given.get("file_path") or given.get("notebook_path") or "?").replace("\\", "/")
            file = file.removeprefix(os.getcwd().replace("\\", "/") + "/")
            self.results.append((when, f"Changed {file}"))
            if file not in self.files:
                self.files.append(file)
        elif name == "SubagentHandback":
            self.deliver(when, str(given.get("message")))
        elif name == "TaskStop":
            self.jobs.pop(given.get("task_id"), None)

    def deliver(self, when, report):
        self.report = report
        found = VERDICT.findall(report)
        verdict = "CHANGES REQUESTED" if "CHANGES REQUESTED" in found else "APPROVED" if found else None
        if verdict:
            self.verdicts.append((when, verdict, self.given))
        self.results.append((when, f"Delivered its report{': ' + verdict if verdict else ''}"))

    def end_jobs(self, when, blocks):
        for block in blocks:
            for job, _, summary in ENDED_JOB.findall(str(block.get("text"))):
                if self.jobs.pop(job, None) and summary:
                    self.results.append((when, short(summary.replace("&amp;", "&"), 140)))

    @property
    def active(self):
        return self.report is None and not self.stopped and not (self.finished and not self.jobs)

    @property
    def latest(self):
        """The last thing it finished, with its time."""
        return max(self.results[-1:] + [self.changed] * bool(self.changed), default=None)

    @property
    def loop(self):
        """The call that it repeats: the same one over and over, or two in turns."""
        calls = list(self.recent)
        if len(calls) >= REPEATS and len(set(calls[-REPEATS:])) == 1 or len(calls) == 2 * REPEATS and len(set(calls)) <= 2:
            return f"made the same call {calls.count(calls[-1])} times: {short(calls[-1][1])}"
        return None

    def look(self, now, limits, awake_since=0):
        """The status now, what the agent waits for, and a flag with its reason if something may be wrong."""
        if self.report is not None:
            return "returned, not verified yet", None, None
        if not self.active:
            return "FAILED", None, ("FAILED", "stopped by the supervisor" if self.stopped else "stopped without a report")
        since, wait, reason = self.last or now, None, "no activity in its log, so it may have stopped responding"
        if self.pending:
            when, name, given = min(self.pending.values(), key=lambda entry: entry[0])
            minutes = (now - max(when, awake_since)) / 60
            what = short(given.get("description") or given.get("command") or given.get("file_path") or name)
            if name in SHELLS:
                timeout = given.get("timeout")
                allowed = min(timeout / 60000, LONGEST_TIMEOUT) if isinstance(timeout, (int, float)) else DEFAULT_TIMEOUT
                wait = f"waiting for a command: {what} ({minutes:.0f} min, limit {allowed:.0f})"
                since = when + allowed * 60
                reason = "a command is over its time limit. It may hang or wait for your permission"
            else:
                wait = f"waiting for {name}: {what} ({minutes:.0f} min)"
                if minutes >= limits[0]:
                    return "BLOCKED", wait, ("BLOCKED", f"{name} does not return. It may be waiting for your permission")
        elif self.jobs:
            when, given = min(self.jobs.values(), key=lambda entry: entry[0])
            wait = f"waiting for a background command: {short(given.get('description') or given.get('command'))}"
            since = max(since, when + JOB_TIME * 60)
            reason = f"a background command has run for {(now - when) / 60:.0f} min"
        quiet = (now - max(since, awake_since)) / 60
        flag = None
        for name, limit in zip(FLAGS, limits):
            if quiet >= limit:
                flag = (name, reason)
        if not flag and self.loop:
            flag = ("REPEATING", self.loop)
        latest = self.latest[0] if self.latest else self.started or now
        if not flag and not wait and (now - max(latest, awake_since)) / 60 >= limits[2]:
            flag = ("INSPECT", f"busy, but without a new result for {(now - latest) / 60:.0f} min")
        return self.phase, wait, flag


# --- The list of tasks -------------------------------------------------------------------------------------------

def git(*words, **more):
    return subprocess.run(["git", "-c", "core.quotepath=off", *words], capture_output=True, encoding="utf-8", **more).stdout.strip()


class Run:
    """The logs and the list of tasks of one session."""

    def __init__(self, session):
        self.folder = pathlib.Path(git("rev-parse", "--path-format=absolute", "--git-path", "supervise") or ".")
        if not session:  # started by hand in a terminal: show the latest run
            boards = sorted(self.folder.glob("tasks-*.json"), key=lambda path: path.stat().st_mtime)
            session = boards[-1].stem.removeprefix("tasks-") if boards else "none"
        self.session, self.path, self.cache = session, self.folder / f"tasks-{session}.json", {}
        self.status_file = self.folder / f"status-{session[:8]}.md"
        self.read, self.stopped = {}, {}  # how far the main chat's logs were read, and the agents it stopped
        self.projects = pathlib.Path(os.environ.get("CLAUDE_CONFIG_DIR") or pathlib.Path.home() / ".claude") / "projects"
        self.load()

    def load(self):
        try:
            self.board = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self.board = None

    def save(self):
        self.folder.mkdir(parents=True, exist_ok=True)
        write(self.path, json.dumps(self.board, indent=1))

    def agents(self):
        known = (self.board or {}).get("earlier", [])
        found = []
        for path in self.projects.glob(f"*/{self.session}/subagents/agent-*.jsonl"):
            if path.stem.removeprefix("agent-") in known:
                continue
            about = path.with_suffix(".meta.json")
            try:
                state = (path.stat().st_size, about.stat().st_mtime_ns if about.exists() else 0)
                if self.cache.get(path, (None,))[0] != state:
                    self.cache[path] = (state, Agent(path))
            except OSError:
                continue
            found.append(self.cache[path][1])
        found.sort(key=lambda agent: agent.started or 0)
        stops = self.stops()
        for agent in found:  # an agent's own log does not say that it was stopped
            agent.stopped = stops.get(agent.id, 0) > (agent.last or 0)
        for number, task in enumerate((self.board or {}).get("tasks", []), 1):
            workers = [agent for agent in found if agent.task == number and agent.role != "reviewer"]
            if workers and task.get("before") and task["status"] not in OVER:
                changed = self.changes(task["before"])
                workers[-1].changed = changed if changed and changed[0] >= (workers[-1].started or 0) else None
        return found

    def stops(self):
        """When the main chat stopped which agent."""
        for path in self.projects.glob(f"*/{self.session}.jsonl"):
            start = self.read.get(path, 0)
            with open(path, "rb") as file:
                file.seek(start)
                for line in file:
                    if not line.endswith(b"\n"):
                        break  # still being written
                    start += len(line)
                    if b'"TaskStop"' in line:
                        self.note_stop(line)
            self.read[path] = start
        return self.stopped

    def note_stop(self, line):
        try:
            record = json.loads(line)
            when = datetime.datetime.fromisoformat(record["timestamp"].replace("Z", "+00:00")).timestamp()
            for block in record["message"]["content"]:
                if block.get("name") == "TaskStop":
                    self.stopped[block["input"].get("task_id")] = when
        except (ValueError, KeyError, TypeError, AttributeError):
            pass

    def changes(self, before):
        """When a file last changed since the snapshot, and what changed. Agents often edit with shell commands,
        so their logs do not show this. Creates nothing in the repository, unlike snapshot()."""
        top = pathlib.Path(git("rev-parse", "--show-toplevel"))
        with tempfile.TemporaryDirectory() as folder:
            env = {**os.environ, "GIT_INDEX_FILE": str(pathlib.Path(folder) / "index")}
            git("read-tree", before, cwd=top, env=env)
            files = {*git("diff", "--name-only", cwd=top, env=env).splitlines(),
                     *git("ls-files", "--others", "--exclude-standard", cwd=top, env=env).splitlines()}
        times = []
        for file in files:
            try:
                times.append(((top / file).stat().st_mtime, file))
            except OSError:
                pass  # deleted
        if not times:
            return None
        when, last = max(times)
        return when, f"{len(files)} files changed in this task, last {last}"

    def supervisor(self, active):
        """What the main chat does, and when its log last changed."""
        logs = sorted(self.projects.glob(f"*/{self.session}.jsonl"), key=lambda path: path.stat().st_mtime)
        if not logs:
            return "unknown", 0
        waiting, open_question = False, set()
        with open(logs[-1], "rb") as file:
            file.seek(max(0, logs[-1].stat().st_size - 400_000))
            tail = file.read().decode("utf-8", "replace").splitlines()
        for line in tail:
            try:
                record = json.loads(line)
                content = record["message"]["content"]
            except (ValueError, KeyError, TypeError):
                continue
            waiting = record.get("type") == "assistant" and record["message"].get("stop_reason") == "end_turn"
            for block in content if isinstance(content, list) else []:
                if not isinstance(block, dict):
                    continue
                if block.get("type") == "tool_use" and block.get("name") in ("AskUserQuestion", "ExitPlanMode"):
                    open_question.add(block.get("id"))
                open_question.discard(block.get("tool_use_id"))
        state = "WAITING FOR YOUR ANSWER" if open_question else "working" if not waiting else \
            "waiting for an agent" if active else "waiting for you"
        return state, logs[-1].stat().st_mtime


def write(path, text):
    temporary = path.with_suffix(".tmp")
    try:
        temporary.write_text(text, encoding="utf-8", newline="\n")
        temporary.replace(path)
    except OSError:  # on Windows, a file that another program is reading cannot be replaced
        path.write_text(text, encoding="utf-8", newline="\n")


def snapshot():
    """The same ID as snapshot.sh, without needing Bash."""
    with tempfile.TemporaryDirectory() as folder:
        index = pathlib.Path(folder) / "index"
        index.write_bytes(pathlib.Path(git("rev-parse", "--path-format=absolute", "--git-path", "index")).read_bytes())
        env = {**os.environ, "GIT_INDEX_FILE": str(index)}
        top = git("rev-parse", "--show-toplevel")
        git("add", "-A", env=env, cwd=top)
        return git("write-tree", env=env, cwd=top)


def problem_with(run, number, task, results):
    """Why the task cannot be completed yet. Also fills in its deliverables."""
    if not task.get("before"):
        return "The task needs --before <snapshot ID>, to know what changed"
    now = snapshot()
    files = git("diff", "--name-only", task["before"], now).splitlines()
    if not files:
        return "No files changed, so there is no deliverable"
    path = pathlib.Path(results or "")
    if not results or not path.is_file():
        return "No results file. Give the one that test.sh printed with --results"
    if not path.name.startswith(now + "-"):
        return "These results are for other files than the current ones. Run test.sh again"
    if not path.name.startswith(now + "-all-"):
        return "These results do not cover every suite. Run test.sh without arguments"
    text = path.read_text(encoding="utf-8", errors="replace")
    if not re.search(r"^PASS ", text, re.M) or re.search(r"^FAIL ", text, re.M):
        return "A suite failed, or none ran"
    verdicts = [verdict for agent in run.agents() if agent.task == number and agent.role == "reviewer" for verdict in agent.verdicts]
    if not verdicts or max(verdicts, key=lambda entry: entry[0])[1:] != ("APPROVED", now):
        return (f"No approved review of the current files as the latest verdict. The reviewer needs \"Review {number}\" "
                f"in its description, and \"after: {now}\" in its message")
    task.update(files=files, tests=test_summary(text), results=str(path))
    return None


# --- Reports -----------------------------------------------------------------------------------------------------

def ago(now, when):
    minutes = int((now - when) / 60)
    return "just now" if minutes < 1 else f"{minutes} min ago"


def describe(agent, now, look):
    phase, wait, flag = look
    lines = []
    if agent.latest:
        lines.append(f"Last result: {agent.latest[1]} ({ago(now, agent.latest[0])})")
    elif agent.active:
        lines.append("Last result: no result yet")
    if wait:
        lines.append(wait[0].upper() + wait[1:])
    if flag:
        lines.append(f"{flag[0]}: {flag[1]}")
    facts = [agent.role, f"started {ago(now, agent.started or now)}", f"last activity {ago(now, agent.last or now)}"]
    if agent.files:
        facts.append(f"{len(agent.files)} files changed")
    return phase, ", ".join(facts), lines


def report(run, limits, awake_since=0):
    now, board, agents = time.time(), run.board, run.agents()
    looks = {agent.id: agent.look(now, limits, awake_since) for agent in agents}
    active = [agent for agent in agents if agent.active]
    lines, remaining, blockers, shown = [], [], [], set()
    if board:
        lines.append(f"STATUS: {board['goal']} ({(now - board['started']) / 60:.0f} min elapsed)")
    else:
        lines.append("STATUS: no list of tasks yet")
    lines += [f"Supervisor: {run.supervisor(active)[0]}", ""]
    for number, task in enumerate(board["tasks"] if board else [], 1):
        mine = [agent for agent in agents if agent.task == number]
        shown.update(agent.id for agent in mine)
        latest = ([agent for agent in mine if agent.active] or mine)[-1:]
        status, facts, details = task["status"], "", []
        if status in OVER:
            if task.get("files"):
                details.append(f"{len(task['files'])} files changed: {short(', '.join(task['files']), 160)}")
                details.append(f"{task['tests']}. Review: APPROVED")
        elif latest:
            phase, facts, details = describe(latest[0], now, looks[latest[0].id])
            status = status if status == "BLOCKED" else phase
            flag = looks[latest[0].id][2]
            if flag and flag[0] in ("BLOCKED", "STALLED", "FAILED"):
                blockers.append(f"- Task {number}: {flag[1]}")
        if task.get("note"):
            if task["status"] in ("BLOCKED", "FAILED"):
                blockers.append(f"- Task {number}: {task['note']}")
            else:
                details.append(f"Note: {task['note']}")
        lines.append(f"{number}. {task['title']}: {status}" + (f" ({facts})" if facts else ""))
        lines += [f"   {line}" for line in details]
        if task["status"] not in OVER:
            reviewed = any(agent.verdicts and agent.verdicts[-1][1] == "APPROVED" for agent in mine)
            left = "all of it" if status == "QUEUED" else "final checks" if reviewed else "tests and an approved review"
            remaining.append(f"- Task {number}: {left}")
    others = [agent for agent in active if agent.id not in shown]
    if others:
        lines.append("Other agents:")
    for agent in others:
        phase, facts, details = describe(agent, now, looks[agent.id])
        lines += [f"- {agent.about}: {phase} ({facts})", *(f"   {line}" for line in details)]
    if remaining:
        lines += ["", "Remaining:", *remaining]
    lines += ["", *(["Blockers:", *blockers] if blockers else ["Blockers: none"])]
    return "\n".join(lines)


class Watcher:
    """Prints only what someone should act on, because each line it prints costs the supervisor a step."""

    def __init__(self, run, limits, options):
        self.run, self.limits, self.options = run, limits, options
        self.begun = self.ticked = self.worked = self.reported = time.time()
        self.awake_since, self.told, self.last = 0, {}, None  # told: when each agent's flag was last printed

    def watch(self):
        failures = 0
        while True:
            try:
                end = self.look()
                failures = 0
            except Exception as error:  # must not die silently, because silence means that all is well
                failures += 1
                end = f"{type(error).__name__}: {error}" if failures == 5 else None
            if end:
                return print(f"WATCH ENDED: {end}", flush=True)
            time.sleep(self.options.every)

    def look(self):
        """One look at all agents. Returns why the watcher should end, if it should."""
        now, run, options = time.time(), self.run, self.options
        if now - self.ticked > max(120, options.every * 4):
            self.awake_since = now  # the computer slept, so the agents could not work either
        self.ticked = now
        run.load()
        text = report(run, self.limits, self.awake_since)
        if text != self.last:
            run.folder.mkdir(parents=True, exist_ok=True)
            write(run.status_file, f"```\n{text}\n```\n\nUpdated {time.strftime('%H:%M')}\n")
            self.last = text
        agents = [agent for agent in run.agents() if agent.active]
        for agent in agents:
            flag = agent.look(now, self.limits, self.awake_since)[2]
            if flag and flag[0] in ("STALLED", "BLOCKED", "REPEATING"):
                if now - self.told.get((agent.id, flag[0]), 0) >= self.limits[2] * 60:
                    self.told[agent.id, flag[0]] = now
                    print(f"{flag[0]}: {agent.role} {agent.id} ({agent.about}): {flag[1]}", flush=True)
        if agents or now - run.supervisor(agents)[1] < IDLE * 60:
            self.worked = now
        tasks = (run.board or {}).get("tasks")
        if tasks and all(task["status"] in OVER for task in tasks):
            return "all tasks are over"
        if now - self.worked > IDLE * 60:
            return f"nothing has run for {IDLE} minutes. Start it again before the next agent"
        if now - self.begun > options.minutes * 60:
            return "time is up. Start it again if an agent runs, or before the next one"
        if options.report and now - self.reported >= options.report * 60 and self.worked == now:
            print(text, flush=True)
            self.reported = now
        return None


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--session", default=os.environ.get("CLAUDE_CODE_SESSION_ID"))
    parser.add_argument("--limits", default=os.environ.get("SUPERVISE_LIMITS", LIMITS),
                        help="minutes without an update for INSPECT, INVESTIGATE and STALLED (default %(default)s)")
    commands = parser.add_subparsers(dest="command")
    start = commands.add_parser("start")
    start.add_argument("goal")
    start.add_argument("tasks", nargs="+")
    change = commands.add_parser("task")
    change.add_argument("number", type=int)
    change.add_argument("status", choices=STATUSES)
    change.add_argument("--note")
    change.add_argument("--before")
    change.add_argument("--results")
    watcher = commands.add_parser("watch")
    watcher.add_argument("--every", type=float, default=15, help="seconds between two looks")
    watcher.add_argument("--report", type=float, default=10, help="minutes between two reports, 0 for none")
    watcher.add_argument("--for", type=float, default=29, dest="minutes", help="minutes until it ends by itself")
    options = parser.parse_args()
    try:
        limits = [float(limit) for limit in options.limits.split(",")]
        assert len(limits) == 3 and limits == sorted(limits)
    except (ValueError, AssertionError):
        parser.error("--limits needs three rising numbers, such as 5,10,15")

    run = Run(options.session)
    if options.command == "watch":
        return Watcher(run, limits, options).watch()
    if options.command == "start":
        earlier = [agent.id for agent in run.agents()] + (run.board or {}).get("earlier", [])
        run.board = {"goal": options.goal, "started": time.time(), "earlier": earlier,
                     "tasks": [{"title": title, "status": "QUEUED"} for title in options.tasks]}
        run.save()
        return print(f"Live status: {run.status_file}")
    if options.command == "task":
        if not run.board:
            raise SystemExit("No list of tasks. Begin one with: status.py start")
        if not 1 <= options.number <= len(run.board["tasks"]):
            raise SystemExit(f"There is no task {options.number}")
        task = run.board["tasks"][options.number - 1]
        if options.status in ("BLOCKED", "FAILED") and not options.note:
            raise SystemExit(f"{options.status} needs a reason: --note")
        if options.before:
            if git("cat-file", "-t", options.before) not in ("tree", "commit"):
                raise SystemExit(f"{options.before} is not a snapshot. Use the ID that snapshot.sh prints")
            task["before"] = options.before
        if options.status == "COMPLETED":
            problem = problem_with(run, options.number, task, options.results)
            if problem:
                raise SystemExit(f"Not completed: {problem}")
        task.update(status=options.status, note=options.note)
        run.save()
        return print(f"Task {options.number}: {options.status}")
    print(report(run, limits))


if __name__ == "__main__":
    main()
