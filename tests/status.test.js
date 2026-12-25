// status.py: what agents are doing, read from their logs, and when a task may count as completed.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPTS = join(import.meta.dirname, "..", ".claude/skills/supervise");
const python = ["py", "python3"].find((name) => spawnSync(name, ["--version"]).status === 0);
const options = { skip: python ? false : "needs Python" };
const folders = [];
after(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

/** A new repository and an empty Claude folder, with shorthands to write agent logs and run status.py. */
function setup() {
    const root = mkdtempSync(join(tmpdir(), "status-"));
    folders.push(root);
    const repo = join(root, "repo"), logs = join(root, "claude/projects/p/s1/subagents");
    mkdirSync(repo);
    mkdirSync(logs, { recursive: true });
    cpSync(SCRIPTS, join(repo, "scripts"), { recursive: true });
    writeFileSync(join(repo, "page.txt"), "before\n");
    const git = (...words) => spawnSync("git", words, { cwd: repo, encoding: "utf8" });
    git("init", "-q");
    git("add", "-A");
    const env = { ...process.env, CLAUDE_CONFIG_DIR: join(root, "claude"), CLAUDE_CODE_SESSION_ID: "s1" };
    const status = (...words) => new Promise((resolve) => {
        execFile(python, ["scripts/status.py", ...words], { cwd: repo, env, encoding: "utf8", timeout: 60000 }, (error, out, err) =>
            resolve({ code: error ? error.code : 0, out: out.replaceAll("\r", ""), err: err.replaceAll("\r", "") }));
    });
    const agent = (id, about, records) => {
        writeFileSync(join(logs, `agent-${id}.jsonl`), records.map((record) => JSON.stringify(record)).join("\n") + "\n");
        writeFileSync(join(logs, `agent-${id}.meta.json`), JSON.stringify({ agentType: "coder", description: "Task 1: import", ...about }));
    };
    /** Like snapshot.sh: with its own index, so new files stay untracked in the repository. */
    const tree = () => {
        const words = { cwd: repo, encoding: "utf8", env: { ...process.env, GIT_INDEX_FILE: join(root, "index") } };
        spawnSync("git", ["add", "-A"], words);
        return spawnSync("git", ["write-tree"], words).stdout.trim();
    };
    const main = (records) => writeFileSync(join(root, "claude/projects/p/s1.jsonl"), records.map((record) => JSON.stringify(record)).join("\n") + "\n");
    return { root, repo, status, agent, main, tree };
}

let ids = 0;
const at = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
const says = (minutes, text) => ({ type: "assistant", timestamp: at(minutes), message: { stop_reason: "end_turn", content: [{ type: "text", text }] } });
const told = (minutes, text) => ({ type: "user", timestamp: at(minutes), message: { content: text } });
const call = (minutes, name, input, id = `t${++ids}`) =>
    ({ type: "assistant", timestamp: at(minutes), message: { stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] } });
const result = (minutes, request, content = "ok", more = {}) =>
    ({ type: "user", timestamp: at(minutes), message: { content: [{ type: "tool_result", tool_use_id: request.message.content[0].id, content, ...more }] } });
/** A call that took no time. */
const done = (minutes, name, input, content, more) => {
    const request = call(minutes, name, input);
    return [request, result(minutes, request, content, more)];
};
const edit = (minutes, file = "src/a.js", more) => done(minutes, "Edit", { file_path: file }, "updated", more);

describe("status.py", { concurrency: 6 }, () => {
    test("shows what each agent does, from its log", options, async () => {
        const { status, agent } = setup();
        assert.equal((await status("start", "Import projects", "Import", "Export")).code, 0);
        agent("a", {}, [told(9, "go"), ...done(8, "Read", { file_path: "a.js" }), ...done(8, "Grep", { pattern: "x" })]);
        assert.match((await status()).out, /1\. Import: EXPLORING/);
        assert.match((await status()).out, /2\. Export: QUEUED/);
        agent("a", {}, [told(9, "go"), ...edit(2)]);
        assert.match((await status()).out, /1\. Import: IMPLEMENTING/);
        assert.match((await status()).out, /Changed src\/a\.js \(2 min ago\)/);
        agent("a", {}, [told(9, "go"), ...edit(4), call(1, "Bash", { command: "bash .claude/skills/supervise/test.sh", timeout: 600000 })]);
        assert.match((await status()).out, /1\. Import: TESTING/);
        agent("b", { agentType: "reviewer", description: "Review 1: import" }, [told(1, "go"), ...done(0, "Read", { file_path: "a.js" })]);
        assert.match((await status()).out, /1\. Import: REVIEWING/);
    });

    test("sees edits made with shell commands, and names the files that really changed", options, async () => {
        const { repo, status, agent, tree } = setup();
        await status("start", "Goal", "Import");
        writeFileSync(join(repo, "mine.txt"), "uncommitted work of the user\n");
        await status("task", "1", "IMPLEMENTING", "--before", tree());
        agent("a", {}, [told(9, "go"), ...done(1, "Bash", { command: "sed -i s/a/b/ page.txt" })]);
        assert.match((await status()).out, /1\. Import: IMPLEMENTING/);
        assert.match((await status()).out, /no result yet/);
        agent("a", {}, [told(9, "go"), ...done(1, "Bash", { command: "sed -i s/a/b/ tests/saves_test.py" })]);
        assert.match((await status()).out, /1\. Import: IMPLEMENTING/);
        writeFileSync(join(repo, "page.txt"), "after\n");
        writeFileSync(join(repo, "new.txt"), "new\n");
        assert.match((await status()).out, /2 files changed in this task, last (page|new)\.txt \(just now\)/);
    });

    test("a failed edit is not an accomplishment", options, async () => {
        const { status, agent } = setup();
        await status("start", "Goal", "Import");
        agent("a", {}, [told(9, "go"), ...edit(2, "src/a.js", { is_error: true })]);
        assert.doesNotMatch((await status()).out, /Changed src/);
        assert.match((await status()).out, /no result yet/);
    });

    test("tells test results apart", options, async () => {
        const { status, agent } = setup();
        await status("start", "Goal", "Import");
        agent("a", {}, [told(9, "go"), ...done(3, "Bash", { command: "bash test.sh" }, "PASS node 1s\nFAIL saves_test 9s (exit code 1)\n    PASS inside\nRESULTS x")]);
        assert.match((await status()).out, /Tests: 1 passed, 1 failed \(saves_test\)/);
    });

    test("a long command is a wait, not a stall, until its time limit is over", options, async () => {
        const { status, agent } = setup();
        await status("start", "Goal", "Import");
        const run = (minutes) => agent("a", {}, [told(40, "go"), call(minutes, "Bash", { command: "bash test.sh", timeout: 600000 })]);
        run(9);
        assert.match((await status()).out, /waiting for a command/i);
        assert.doesNotMatch((await status()).out, /INSPECT|INVESTIGATE|STALLED/);
        run(16);
        assert.match((await status()).out, /INSPECT/);
        run(26);
        assert.match((await status()).out, /STALLED/);
    });

    test("silence is flagged after 5, 10 and 15 minutes, and the limits can be changed", options, async () => {
        const { status, agent } = setup();
        await status("start", "Goal", "Import");
        const quiet = (minutes) => agent("a", {}, [told(40, "go"), ...edit(minutes)]);
        for (const [minutes, flag] of [[6, "INSPECT"], [11, "INVESTIGATE"], [16, "STALLED"]]) {
            quiet(minutes);
            assert.ok((await status()).out.includes(flag), `${minutes}: ${flag}`);
        }
        quiet(4);
        assert.doesNotMatch((await status()).out, /INSPECT|INVESTIGATE|STALLED/);
        assert.match((await status("--limits", "1,2,3")).out, /STALLED/);
    });

    test("an agent that waits for its own background job is waiting, not finished", options, async () => {
        const { status, agent } = setup();
        await status("start", "Goal", "Import");
        const launch = done(7, "Bash", { command: "bash test.sh", run_in_background: true }, "Command running in background with ID: bg1. Output");
        agent("a", { finished: true }, [told(9, "go"), ...launch, says(7, "Waiting for the tests.")]);
        assert.match((await status()).out, /waiting for a background command/i);
        assert.doesNotMatch((await status()).out, /INSPECT|not verified/);
        agent("a", {}, [told(9, "go"), ...launch, says(7, "Waiting."),
            told(1, '<task-id>bg1</task-id><status>completed</status><summary>Background command "All tests" completed (exit code 0)</summary>')]);
        assert.doesNotMatch((await status()).out, /waiting for a background command/i);
        assert.match((await status()).out, /Background command "All tests" completed \(exit code 0\)/);
    });

    test("an agent that was stopped no longer counts as waiting, unless it gets a new message", options, async () => {
        const { status, agent, main } = setup();
        await status("start", "Goal", "Import");
        const launch = done(7, "Bash", { command: "sleep 900", run_in_background: true }, "Command running in background with ID: bg1. Output");
        agent("a", { finished: true }, [told(9, "go"), ...launch, says(7, "Waiting.")]);
        main(done(3, "TaskStop", { task_id: "a" }));
        assert.match((await status()).out, /1\. Import: FAILED/);
        assert.match((await status()).out, /stopped by the supervisor/);
        agent("a", {}, [told(9, "go"), ...launch, says(7, "Waiting."), told(1, "Go on")]);
        assert.doesNotMatch((await status()).out, /FAILED/);
    });

    test("shows when the main chat waits for the user", options, async () => {
        const { status, main } = setup();
        await status("start", "Goal", "Import");
        main([call(3, "AskUserQuestion", { questions: [] })]);
        assert.match((await status()).out, /Supervisor: WAITING FOR YOUR ANSWER/);
        main([says(3, "Which one?")]);
        assert.match((await status()).out, /Supervisor: waiting for you/);
        main([told(3, "go")]);
        assert.match((await status()).out, /Supervisor: working/);
    });

    test("a quick tool that does not return probably waits for permission", options, async () => {
        const { status, agent } = setup();
        await status("start", "Goal", "Import");
        agent("a", {}, [told(9, "go"), call(6, "Write", { file_path: "a.js" })]);
        assert.match((await status()).out, /1\. Import: BLOCKED/);
        assert.match((await status()).out, /permission/);
    });

    test("repeating the same call is flagged", options, async () => {
        const { status, agent } = setup();
        await status("start", "Goal", "Import");
        const again = () => done(1, "Bash", { command: "ls build" });
        agent("a", {}, [told(9, "go"), ...again(), ...again(), ...again(), ...again(), ...again()]);
        assert.match((await status()).out, /same call 5 times/);
        const round = (number) => [...edit(1, `src/${number}.js`), ...done(1, "Bash", { command: "node --test" })];
        agent("a", {}, [told(9, "go"), ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap(round)]);
        assert.doesNotMatch((await status()).out, /REPEATING/, "changing and testing in turns is normal work");
        const same = () => [...done(1, "Bash", { command: "ls" }), ...done(1, "Read", { file_path: "a.js" })];
        agent("a", {}, [told(9, "go"), ...same(), ...same(), ...same(), ...same(), ...same()]);
        assert.match((await status()).out, /REPEATING/, "two calls in turns are a loop too");
    });

    test("a returned message is not a completed task, and stopping without a report is a failure", options, async () => {
        const { status, agent } = setup();
        await status("start", "Goal", "Import");
        agent("a", { finished: true }, [told(9, "go"), ...edit(3), ...done(2, "SubagentHandback", { message: "All done!" })]);
        assert.match((await status()).out, /1\. Import: returned, not verified yet/);
        agent("a", { finished: true }, [told(9, "go"), call(3, "Bash", { command: "ls" })]);
        assert.match((await status()).out, /1\. Import: FAILED/);
        assert.match((await status()).out, /stopped without a report/);
    });

    test("completed needs changed files, passing tests and an approved review of the same files", options, async () => {
        const { status, agent, repo, tree } = setup();
        await status("start", "Goal", "Import");
        const before = tree();
        assert.equal((await status("task", "1", "IMPLEMENTING", "--before", before)).code, 0);
        const complete = (results) => status("task", "1", "COMPLETED", "--results", results);
        const save = (id, text, kind = "all") => {
            const file = join(repo, ".git", `${id}-${kind}-1.txt`);
            writeFileSync(file, text);
            return file;
        };
        const approve = (id, verdict = "**Verdict:** `APPROVED`") => agent("r", { agentType: "reviewer", description: "Review 1: import", finished: true },
            [told(5, `before: ${before}, after: ${id}`), ...done(1, "SubagentHandback", { message: verdict })]);

        assert.match((await complete(save(before, "PASS node 1s\n"))).err, /No files changed/);
        writeFileSync(join(repo, "page.txt"), "after\n");
        const id = tree();
        assert.match((await complete(save(before, "PASS node 1s\n"))).err, /other files/);
        assert.match((await complete(save(id, "PASS node 1s\nFAIL saves_test 2s\n"))).err, /failed/);
        assert.match((await complete(save(id, "PASS node 1s\n", "part"))).err, /every suite/);
        assert.match((await complete(save(id, ""))).err, /failed/);
        assert.match((await complete(join(repo, "missing.txt"))).err, /No results file/);
        const good = save(id, "PASS node 1s\nPASS saves_test 2s\n");
        assert.match((await complete(good)).err, /No approved review/);
        approve(id, "**Verdict: CHANGES REQUESTED**. It would be APPROVED otherwise.");
        assert.match((await complete(good)).err, /No approved review/);
        approve(before);
        assert.match((await complete(good)).err, /No approved review/);
        approve(id);
        assert.equal((await complete(good)).code, 0);
        assert.match((await status()).out, /1\. Import: COMPLETED/);
        assert.match((await status()).out, /page\.txt/);
    });

    test("only the latest verdict counts, and only for the files it was given as after", options, async () => {
        const { status, agent, repo, tree } = setup();
        const review = { agentType: "reviewer", description: "Review 1: import", finished: true };
        const report = (minutes, message) => done(minutes, "SubagentHandback", { message });
        await status("start", "Goal", "Import");
        const before = tree();
        await status("task", "1", "IMPLEMENTING", "--before", before);
        writeFileSync(join(repo, "page.txt"), "after\n");
        const id = tree(), other = before;
        const results = join(repo, ".git", `${id}-all-1.txt`);
        writeFileSync(results, "PASS node 1s\n");
        const complete = () => status("task", "1", "COMPLETED", "--results", results);
        const refused = async (why) => assert.match((await complete()).err, /No approved review/, why);

        agent("r", review, [told(9, `before: ${other}, after: ${id}`), ...report(8, "Verdict: CHANGES REQUESTED"),
            told(7, `reviewed: ${id}, after: ${other}`), ...report(6, "Verdict: APPROVED")]);
        await refused("the approval was for other files");
        agent("r", review, [told(9, `after: ${id}`), ...report(8, "Verdict: APPROVED")]);
        agent("q", review, [told(7, `after: ${id}`), ...report(6, "Verdict: CHANGES REQUESTED")]);
        await refused("a second reviewer rejected them later");
        agent("q", review, [told(7, `after: ${id}`), ...report(6, "Earlier Verdict: APPROVED was wrong. Verdict: CHANGES REQUESTED")]);
        await refused("the report takes the approval back");
        agent("q", review, [told(7, `after: ${id}`), ...report(6, "Verdict: APPROVED")]);
        assert.equal((await complete()).code, 0);
    });

    test("refuses unknown tasks and statuses, and a blocker without a reason", options, async () => {
        const { status } = setup();
        assert.match((await status("task", "1", "TESTING")).err, /start/);
        await status("start", "Goal", "Import");
        assert.notEqual((await status("task", "2", "TESTING")).code, 0);
        assert.notEqual((await status("task", "1", "DONE")).code, 0);
        assert.match((await status("task", "1", "BLOCKED")).err, /--note/);
        assert.match((await status("task", "1", "TESTING", "--before", "nonsense")).err, /not a snapshot/);
        assert.equal((await status("task", "1", "BLOCKED", "--note", "Which format?")).code, 0);
        assert.match((await status()).out, /Blockers:\n- Task 1: Which format\?/);
    });

    test("a cut-off last line and odd records do no harm", options, async () => {
        const { root, status, agent, main } = setup();
        await status("start", "Goal", "Import");
        main([{ type: "assistant", timestamp: at(1), message: { content: ["text", 3] } }, { type: "user", message: { content: ["TaskStop"] } }]);
        agent("b", {}, [told(3, "go"), call(2, "Bash", "not an object"), call(2, "Edit", null)]);
        writeFileSync(join(root, "claude/projects/p/s1/subagents/agent-b.meta.json"), "[1]");
        agent("a", {}, [[1], null, { type: "user" }, told(3, "go"), ...edit(1)]);
        const file = join(root, "claude/projects/p/s1/subagents/agent-a.jsonl");
        writeFileSync(file, readFileSync(file, "utf8") + '{"type":"assistant","mess');
        assert.match((await status()).out, /IMPLEMENTING/);
    });

    test("the watcher reports a stall once, writes the status file and ends", options, async () => {
        const { repo, status, agent } = setup();
        await status("start", "Goal", "Import");
        agent("a", {}, [told(40, "go"), ...edit(20)]);
        const watch = await status("watch", "--every", "0.1", "--for", "0.03", "--report", "0");
        assert.equal(watch.code, 0, watch.err);
        assert.equal(watch.out.match(/STALLED/g)?.length, 1, watch.out);
        const file = join(repo, ".git/supervise/status-s1.md");
        assert.ok(existsSync(file));
        assert.match(readFileSync(file, "utf8"), /1\. Import/);
    });

    test("the watcher says so when it cannot go on", options, async () => {
        const { repo, status } = setup();
        await status("start", "Goal", "Import");
        const file = join(repo, ".git/supervise/tasks-s1.json");
        writeFileSync(file, JSON.stringify({ goal: "Goal", tasks: [{ title: "Import" }] }));
        const watch = await status("watch", "--every", "0.05", "--for", "1");
        assert.match(watch.out, /WATCH ENDED: .*KeyError/);
    });

    test("a call from before a new message no longer counts as waiting", options, async () => {
        const { status, agent } = setup();
        await status("start", "Goal", "Import");
        agent("a", {}, [told(60, "go"), call(50, "Bash", { command: "ls" }), told(2, "Go on"), ...edit(1)]);
        assert.doesNotMatch((await status()).out, /STALLED|Waiting/);
    });

    test("the watcher is silent while all is well, except for periodic reports, and stops when all tasks are over", options, async () => {
        const { status, agent } = setup();
        await status("start", "Goal", "Import");
        agent("a", {}, [told(4, "go"), ...edit(1)]);
        const quiet = await status("watch", "--every", "0.1", "--for", "0.03", "--report", "0");
        assert.doesNotMatch(quiet.out, /STATUS|STALLED|BLOCKED/);
        const reports = await status("watch", "--every", "0.1", "--for", "0.05", "--report", "0.02");
        assert.equal(reports.out.match(/^STATUS/gm)?.length, 2, reports.out);
        await status("task", "1", "FAILED", "--note", "Given up");
        const started = Date.now();
        assert.match((await status("watch", "--every", "0.1", "--for", "1")).out, /over/);
        assert.ok(Date.now() - started < 20000);
    });
});
