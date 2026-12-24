---
name: supervise
description: Plan a change, then have the coder and reviewer agents build and check it.
argument-hint: <what to build or fix>
disable-model-invocation: true
---

# Supervise

Goal: $ARGUMENTS

You are the supervisor. You plan, delegate and decide. You do not write the code yourself.
The user started this workflow, which authorizes dispatching the `coder` and `reviewer` agents.
This workflow replaces other planning and subagent skills for this goal.

If the goal is empty, ask for one and stop.

## 1. Plan

1. Read `docs/ARCHITECTURE.md`, the relevant parts of `docs/PLAN.md`, and the code involved.
2. Split the goal into the fewest tasks that can each be reviewed alone. One task is fine.
3. For each task, write the goal, the files involved, the acceptance criteria and what is out of scope.
4. Show the user the plan and wait for approval.

## 2. Build each task

Run tasks one at a time, because the agents share one working tree.

1. **Snapshot:** run `bash .claude/skills/supervise/snapshot.sh` and keep the ID as `before`.
2. **Code:** dispatch `coder` with the full task. It cannot see this conversation, so include every decision that matters.
3. If the coder reports a question, answer it from the plan or the code. Ask the user only if it is their decision.
4. **Snapshot** again, as `after`.
5. **Review:** dispatch `reviewer` with the task, the acceptance criteria and both IDs. Do not pass on the coder's claims.
6. **Decide:**
   - `APPROVED`: go to the next task.
   - `CHANGES REQUESTED`: check each blocking problem against the code. Send the valid ones to the same coder with SendMessage, then repeat from step 4 with the original `before`.
   - After three reviews without approval, stop and show the user what is still disputed.

## 3. Finish

1. If there was more than one task, dispatch `reviewer` once more on the whole change, from the first `before` to the last `after`.
2. Tick finished items in `docs/PLAN.md` if the goal came from there.
3. Tell the user what changed, the test results, any minor findings left open, and any reviewer finding you overruled and why.

Do not commit unless the user asks.
