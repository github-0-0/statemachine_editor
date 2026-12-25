---
name: supervise
description: Plan a change, then have the coder and reviewer agents build and check it.
argument-hint: <what to build or fix>
disable-model-invocation: true
---

# Supervise

Goal: $ARGUMENTS

You are the supervisor. You plan, delegate and decide. You write code yourself only for small tasks.
The user started this workflow, which authorizes dispatching the `coder` and `reviewer` agents.
This workflow replaces other planning and subagent skills for this goal.

If the goal is empty, ask for one and stop.

## 1. Plan

1. Read the headings of `docs/ARCHITECTURE.md`, then the sections the goal touches, the relevant parts of `docs/PLAN.md`, and the code involved.
2. Split the goal into the fewest tasks that can each be reviewed alone. One task is fine.
3. Mark each task **small** or **normal**. Small means one or two files, an obvious solution, and no change to saving, undo or the project format.
   Size normal tasks so that a coder can finish without reading most of the app.
4. For each task, write the goal, the acceptance criteria and what is out of scope. Name the files, line ranges and sections of `docs/ARCHITECTURE.md` it needs, so agents do not search for what you already found.
5. Show the user the plan and wait for approval.
6. After approval, start tracking. `py` is `python3` on Mac or Linux.
   - Run `py .claude/skills/supervise/status.py start "<goal>" "<title of task 1>" "<title of task 2>"`. Give the user the path of the live status file that it prints.
   - Start one watcher with the Monitor tool: command `py .claude/skills/supervise/status.py watch`, description `agent progress`, `timeout_ms` 1800000. See "Watch" below.

## 2. Build each task

Run tasks one at a time, because the agents share one working tree. While an agent works, wait for its notification. Do not poll.

1. **Snapshot:** run `bash .claude/skills/supervise/snapshot.sh` and keep the ID as `before`. In the same call, run `py .claude/skills/supervise/status.py task <number> IMPLEMENTING --before <ID>`.
2. **Code:**
   - Normal task: dispatch `coder` with the full task. Begin the description with `Task <number>:`, because the tracking uses it. It cannot see this conversation, so include every decision that matters.
   - Small task: make the change yourself, following the rules in `.claude/agents/coder.md`. Then run `bash .claude/skills/supervise/test.sh` with a 10 minute timeout.
3. If the coder reports a question, answer it from the plan or the code. Ask the user only if it is their decision.
4. **Snapshot** again, as `after`. The name of the results file must start with this ID and contain `-all-`, and every suite in it must say PASS. If the ID does not match, run `test.sh` again. If a suite failed, get it fixed before the review.
5. **Review:** dispatch `reviewer` with the task, the acceptance criteria, both IDs and the results file. Begin the description with `Review <number>:`, and write the IDs as `before: <ID>, after: <ID>`, because the tracking uses both. Do not pass on the coder's claims.
6. **Decide:**
   - `APPROVED`: run `py .claude/skills/supervise/status.py task <number> COMPLETED --results <file>`. It refuses if no files changed, a test failed, or the review was for other files. Fix the reason; never work around it. Then go to the next task.
   - `CHANGES REQUESTED`: check only the lines that each blocking finding names. Do not repeat the review or read the full diff. Send the valid findings to the same coder with SendMessage, or fix them yourself if the task was small. Then do step 4 again, and message the same reviewer with `reviewed: <previous after>, after: <new ID>` and the new results file.
   - After three reviews without approval, stop and show the user what is still disputed.

If an agent's last result shows over 150k `subagent_tokens`, do not message it again. Start a new one with the task, the open findings, the IDs and the results file.

### Watch

The watcher reads the agents' logs, so agents do not report their status and you do not ask for it. It keeps the status file up to date, and only sends you a message for one of these:

- **`STATUS`** (every 10 minutes): tell the user in at most eight lines what is completed, in progress, remaining and blocked, and the time elapsed. Use only what the report says.
- **`STALLED`, `BLOCKED` or `REPEATING`:** the message gives the likely reason. Decide once:
  - It may wait for permission or an answer: tell the user what to look at.
  - It went quiet or repeats itself: send it one short message with SendMessage, asking for the obstacle and the next step.
  - It is flagged again (at most every 15 minutes), or does not react: stop it with TaskStop. Give a new agent the task, what is already changed, and what went wrong.
  - The second agent also fails: run `status.py task <number> FAILED --note "<reason>"` and ask the user how to go on.
- **`WATCH ENDED`, or the watcher expired or failed:** start it again now if an agent is running. If not, start it again just before the next agent. No agent runs without a watcher.

If you need the user for a decision, run `status.py task <number> BLOCKED --note "<question>"` in the same step as asking. After the answer, set the status to what happens next.
To change the limits of 5, 10 and 15 minutes, use `status.py --limits 5,10,15 watch`. To change the time between reports, use `watch --report 10`.

## 3. Finish

1. Run a final review only if tasks touched the same files or depend on each other. Give `reviewer` the first `before`, the last `after` and the results file, and ask only about how the tasks interact.
2. Tick finished items in `docs/PLAN.md` if the goal came from there.
3. Make sure there is a full `test.sh` result for the final snapshot, with every suite saying PASS. Reuse the last one if its ID matches, or if `git diff --stat` between the two IDs shows only files in `docs/`.
4. Run `status.py` once. Every task must be COMPLETED, or FAILED with a reason that the user knows.
5. Tell the user what changed, the test results, any minor findings left open, and any reviewer finding you overruled and why.
6. Suggest a new session for the next goal, because a long chat makes every later step cost more.

If the user asks what a run cost, run `py .claude/skills/supervise/usage.py` on this session's `.jsonl` file in `~/.claude/projects/`. On Mac or Linux, use `python3`.

Do not commit unless the user asks.
