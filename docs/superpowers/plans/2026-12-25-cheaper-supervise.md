# Cheaper /supervise Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cut what `/supervise` spends without losing the bugs its reviewer catches.

**Architecture:** One script runs the tests and saves the results with a snapshot ID, so nobody repeats a full run on identical files. Agents keep their cache for an hour and compact earlier. The supervisor makes small changes itself, and later reviews cover only what changed.

**Tech Stack:** Bash, Python 3, Claude Code agents and skills (2.1.358).

**Spec:** the evidence and decisions below. There is no separate spec.

## Evidence

Measured in the chat of 2026-12-24: 39 coder and reviewer runs. Shares are weighted by cost: cache write 1.25 (5 minutes) or 2 (1 hour), cache read 0.1, output 5, relative to input.

| Finding | Number |
|---|---|
| Share by role | reviewers 45%, coders 37%, supervisor 17% |
| Share by type | cache writes 45%, cache reads 35%, output 20% |
| Rewriting a cache that expired during a wait of over 5 minutes | 8.9M of 15.2M tokens the agents wrote, about 24% of the total |
| Cause of those waits | 34 long commands (mostly tests), 20 agents resumed later |
| Largest contexts | coder 316k, reviewer 316k, supervisor 366k tokens |
| Screenshots opened by agents | 163 |
| First reviews that found a blocking problem | 9 of 13 |

- **The loop works.** The blocking problems were mostly real bugs, such as deleting the wrong project. Keep an independent reviewer.
- **Part of the cost was requested.** The systematic review of the whole app was about 22% of the total.
- **The test lists are out of date.** Neither agent file names `building_test.py` or `machines_test.py`.

## Decisions

| Change | Why |
|---|---|
| Keep agents' cache for 1 hour | Subagents default to 5 minutes. Applied to this chat, it would have saved roughly 10% |
| Compact agents at 150k tokens | Every call pays again for the whole context |
| One test script | Prints only failures, and always includes every suite |
| Coder runs affected suites while working, all suites once at the end | Shorter waits, same final check |
| Reviewer reads the saved results if the snapshot ID matches, and repeats only new or changed suites | Avoids a second full run on identical files, and still catches flaky tests |
| Supervisor makes small changes itself | Saves a coder's context. The reviewer still checks them |
| Later reviews cover only the fix | The rest was already reviewed |
| Final review covers only how the tasks interact | Each task was already reviewed |
| Keep both agents on the session's model | A cheaper coder may cause more review rounds. Try Sonnet after measuring one run |

## Global Constraints

- The reviewer never edits project files and has no edit tools.
- Every suite still runs on the final state of every task, in Chromium and Firefox. `files_test.py` runs in Chromium only, as now.
- At most three browser suites run at once.
- `py` on Windows, `python3` elsewhere. Node is at `/c/Program Files/nodejs` on this PC.
- Do not commit unless the user asks. This replaces the usual commit steps.

## Review Focus

- Files change after the tests ran: the saved results must not count for the new files.
- A suite crashes before printing a summary: it must count as failed.
- A misspelled suite name: an error, not a pass with nothing run.
- A new `*_test.py` file: included without editing a list.
- Two runs at once: they must not mix their results.

---

### Task 1: Test script

**Files:**
- Create: `.claude/skills/supervise/test.sh`
- Test: `tests/test_script.test.js`

**Interfaces:**
- Consumes: `snapshot.sh`, which prints a tree ID.
- Produces: `bash .claude/skills/supervise/test.sh [suite...]`
  - A suite is `node`, `<name>` or `<name>:firefox`, such as `saves_test:firefox`. No arguments means all.
  - Prints one `PASS` or `FAIL` line per suite with its seconds, the last 40 lines of each failed suite, then `RESULTS <file>`. Exits 1 if any failed, 2 for an unknown suite.
  - The results file is `$(git rev-parse --git-path supervise)/<tree ID>-<all|part>-<process ID>.txt`, and holds the same text. Inside `.git`, it never shows up as a change.
  - `test.sh --list` prints the suites, one per line, and runs nothing.

- [x] **Step 1: Write the failing tests**, running the script with `spawnSync("bash", ...)`. If `bash` is not on the PATH, skip them.

```js
test("lists every browser suite in the folder", () => {
    const suites = run("--list").stdout.trim().split(/\s+/);
    for (const file of readdirSync("tests").filter((name) => name.endsWith("_test.py"))) {
        assert.ok(suites.includes(file.replace(".py", "")), file);
    }
    assert.ok(suites.includes("node"));
    assert.ok(suites.includes("saves_test:firefox"));
    assert.ok(!suites.includes("files_test:firefox"));
});
test("refuses an unknown suite", () => {
    const result = run("savs_test");
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Unknown suite: savs_test/);
});
```

- [x] **Step 2: Run them.** `PATH="/c/Program Files/nodejs:$PATH" node --test tests/test_script.test.js`. Expected: both fail, because the script does not exist.

- [x] **Step 3: Write `test.sh`.**
  - Find the browser suites with `tests/*_test.py`.
  - Take the snapshot before the tests and again after. If they differ, print `FILES CHANGED DURING THE RUN`, exit 1 and write no results file.
  - Run `node` first, then the browser suites through `xargs -P 3`, slowest first: `model_test`, `editing_test`, `board_test`, then the rest.
  - Judge each suite only by its exit code. Keep its output in its own temporary file.

- [x] **Step 4: Run the tests again.** Expected: both pass.

- [x] **Step 5: Check failures by hand** in a throwaway copy of the repo in the scratchpad.
  - Add `raise SystemExit(3)` as the first line of `tests/files_test.py`, then run `test.sh files_test`. Expected: `FAIL files_test`, exit 1.
  - Edit a file while `test.sh files_test` runs on the original suite. Expected: `FILES CHANGED DURING THE RUN`, and no results file.
  - Start `test.sh files_test` twice at once. Expected: two separate results files.

- [x] **Step 6: Run everything once** with `test.sh` and a 10 minute timeout. Expected: all `PASS`. Note the total time.

---

### Task 2: Agent files

**Files:**
- Modify: `.claude/agents/coder.md`, `.claude/agents/reviewer.md`

**Interfaces:**
- Consumes: `test.sh` from Task 1.
- Produces: the coder's report has a `Results:` line with the results file. The reviewer accepts a `results` path and, for later rounds, a `reviewed` snapshot ID.

- [x] **Step 1: Add to the frontmatter of both files:**

```yaml
autoCompactWindow: 150000
experimental:
  cacheTtl: 1h
```

- [x] **Step 2: Add this section to both files:**

```markdown
## Keep your context small

- Find code with Grep, then read only that range. Read whole files only when they are short.
- In `docs/ARCHITECTURE.md`, read the headings first, then the sections the task touches.
- Put independent commands in one message.
- Send long output to a file and print only the part you need.
- Take a screenshot only to judge how something looks. Check everything else with assertions.
- Keep the report under 300 words. Put longer evidence in a scratchpad file and give its path.
```

- [x] **Step 3: Replace the test list in `coder.md`** with:

```markdown
While working, run only the suites your change affects, for example:

    bash .claude/skills/supervise/test.sh node saves_test

Before reporting, run every suite once with no arguments and a 10 minute timeout. If you change anything afterwards, run them all again.
```

Keep "Never weaken or delete a test to make it pass." Add `building_test.py` (building a path on the board) and `machines_test.py` (several state machines) to the list of where tests go. Replace "Read `docs/ARCHITECTURE.md`" with a pointer to the new section.

- [x] **Step 4: Replace step 3 of `reviewer.md`** with:

```markdown
3. Check the results file you were given. Its name must start with the `after` ID and contain `-all-`, and every suite must say PASS. Otherwise, run `bash .claude/skills/supervise/test.sh` yourself with a 10 minute timeout.
   Then run each suite with new or changed tests twice more, to catch flaky tests.
   Spend the rest of your effort on what the tests miss: try the change yourself, with odd input and in both browsers where that matters.
```

And add after step 1:

```markdown
   In a later round you also get a `reviewed` ID. Review only `git diff <reviewed> <after>`, whether your findings are fixed, and whether the fix broke anything near it.
```

- [x] **Step 5: Check that both agents load.** In a new session, dispatch each with "Reply with the names of your tools." Expected: the reviewer lists no Edit or Write.

---

### Task 3: Supervisor skill

**Files:**
- Modify: `.claude/skills/supervise/SKILL.md`

**Interfaces:**
- Consumes: `test.sh`, and the `results` and `reviewed` inputs from Task 2.

- [x] **Step 1: Replace "You do not write the code yourself."** with "You write code yourself only for small tasks."

- [x] **Step 2: Add to "Plan":**

```markdown
- Mark each task **small** or **normal**. Small means one or two files, an obvious solution, and no change to saving, undo or the project format.
- Size normal tasks so that a coder can finish without reading most of the app.
- Name the sections of `docs/ARCHITECTURE.md` and the line ranges each task needs, so agents do not search for what you already found.
```

- [x] **Step 3: Update "Build each task":**
  - Small task: make the change yourself, following the rules in `coder.md`, and run `test.sh`. Then review it as usual.
  - Give the reviewer the results file along with the task, the criteria and both IDs.
  - In a later round, message the same reviewer with the new `after`, the new results file, and the previous `after` as `reviewed`.
  - If an agent's last result shows over 150k `subagent_tokens`, start a new one with the task, the open findings and the IDs instead of messaging the old one.
  - Do not read full diffs or repeat a review yourself. Check only the lines a blocking finding names.
  - While an agent works, wait for its notification. Do not poll.

- [x] **Step 4: Update "Finish":**
  - Run the final review only if tasks touched the same files or depend on each other. Ask only about how they interact.
  - Always finish with one full `test.sh` result for the final snapshot. Reuse the last one if the ID matches.
  - Suggest a new session for the next goal, because a long chat makes every later step cost more.

- [x] **Step 5: Read the whole file once** for contradictions, such as the old line that the supervisor never writes code.

---

### Task 4: Measure it

**Files:**
- Create: `.claude/skills/supervise/usage.py`
- Modify: `.claude/skills/supervise/SKILL.md` ("Finish")

**Interfaces:**
- Produces: `py .claude/skills/supervise/usage.py <session .jsonl>`. Prints one row per agent (role, task, calls, largest context, output, cache writes, cache reads, share), totals per role, and tokens rewritten after waits of over 5 minutes. It reads only the counts, never prints chat text, and changes nothing.

- [x] **Step 1: Write the script.** Count each message ID once, because one message is saved as several lines. Use the weights from Evidence. Read agents from `<session>/subagents/agent-*.jsonl` and their `.meta.json`.

- [x] **Step 2: Check it against the known chat**, `0e052e52-e36b-4cac-8274-89fedecc34bc.jsonl`. Expected: 46.3M weighted tokens, with reviewers 45%, coders 37% and the main chat 17%.

- [x] **Step 3: Add to "Finish":** "If the user asks what a run cost, run `usage.py` on this session's file."

- [ ] **Step 4: Compare after the next real goal.** Look at weighted tokens per approved task, tokens rewritten after waits, and how many first reviews found a blocking problem. If that last number drops sharply, the reviewer may have become too light, so restore its full test run first.

## Sources

- [Claude Code: manage costs](https://code.claude.com/docs/en/costs)
- [Claude Code: prompt caching](https://code.claude.com/docs/en/prompt-caching.md)
- [Claude Code: subagents](https://code.claude.com/docs/en/sub-agents)
- [Anthropic: context engineering for agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
