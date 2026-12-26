// The scripts of /supervise: test.sh runs every suite and only saves results that count, usage.py reads chats.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";

const ROOT = join(import.meta.dirname, "..");

/** On Windows, a plain "bash" can be the one from WSL, so this looks for the one that comes with Git. */
function findBash() {
    if (process.platform !== "win32") return "bash";
    const git = spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout?.trim();
    const bash = git && join(git, "..", "..", "..", "bin", "bash.exe");
    return bash && existsSync(bash) ? bash : null;
}

const bash = findBash();
const skip = bash ? false : "needs bash";
const run = (...suites) => spawnSync(bash, [".claude/skills/supervise/test.sh", ...suites], { cwd: ROOT, encoding: "utf8" });

test("lists every browser suite in the folder", { skip }, () => {
    const suites = run("--list").stdout.trim().split(/\s+/);
    for (const file of readdirSync(join(ROOT, "tests")).filter((name) => name.endsWith("_test.py"))) {
        assert.ok(suites.includes(file.replace(".py", "")), file);
    }
    assert.ok(suites.includes("node"));
    assert.ok(suites.includes("saves_test:firefox"));
    assert.ok(!suites.includes("files_test:firefox"));
});

test("refuses an unknown suite", { skip }, () => {
    const result = run("savs_test");
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Unknown suite: savs_test/);
});

const python = ["py", "python3"].find((name) => spawnSync(name, ["--version"]).status === 0);
const skipRepo = skip || (python ? false : "needs Python");

/** Runs test.sh in a new repository that has one tiny suite, from a subfolder. */
function runInNewRepository(suite, args = ["tiny_test"]) {
    const folder = mkdtempSync(join(tmpdir(), "supervise-"));
    try {
        mkdirSync(join(folder, "tests"));
        cpSync(join(ROOT, ".claude/skills/supervise"), join(folder, "scripts"), { recursive: true });
        writeFileSync(join(folder, "page.txt"), "before");
        writeFileSync(join(folder, "tests/tiny_test.py"), suite);
        for (const words of [["init", "-q"], ["add", "-A"]]) spawnSync("git", words, { cwd: folder });
        const result = spawnSync(bash, ["../scripts/test.sh", ...args], { cwd: join(folder, "tests"), encoding: "utf8" });
        const file = result.stdout.match(/^RESULTS (.+)$/m)?.[1];
        return { ...result, file, saved: Boolean(file) && isAbsolute(file) && existsSync(file) };
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
}

test("runs Firefox only when it is asked to", { skip: skipRepo }, () => {
    const suite = "import sys; print('ran in', sys.argv[1:])";
    assert.doesNotMatch(runInNewRepository(suite, []).stdout, /firefox/);
    assert.match(runInNewRepository(suite, ["--with-firefox"]).stdout, /tiny_test:firefox/);
});

test("the printed results file can be opened from any folder", { skip: skipRepo }, () => {
    const result = runInNewRepository("print('fine')\n");
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.ok(result.saved, result.file);
});

test("a file that changes and changes back during the run makes the results invalid", { skip: skipRepo }, () => {
    const result = runInNewRepository(
        "import pathlib, time\ntime.sleep(0.1)\npage = pathlib.Path('page.txt')\npage.write_text('other')\npage.write_text('before')\n");
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /FILES CHANGED DURING THE RUN/);
    assert.match(result.stdout, /page\.txt/);
    assert.equal(result.file, undefined);
});

test("usage.py explains that a file is not a chat, and skips lines it cannot use", { skip: python ? false : "needs Python" }, () => {
    const folder = mkdtempSync(join(tmpdir(), "usage-"));
    const measure = (content) => {
        writeFileSync(join(folder, "chat.jsonl"), content);
        return spawnSync(python, [join(ROOT, ".claude/skills/supervise/usage.py"), join(folder, "chat.jsonl")], { encoding: "utf8" });
    };
    const call = (id, more) => JSON.stringify({ type: "assistant", message: { id, usage: { input_tokens: 500000 } }, ...more });
    try {
        for (const content of ['[1]\nnull\n"text"\n3\n', Buffer.from([0xff, 0xfe, 0x00, 0x81]), '{"type":"assistant","message":"text"}\n']) {
            const result = measure(content);
            assert.equal(result.status, 1);
            assert.equal(result.stderr.trim(), "No token counts in this file");
        }
        const result = measure(["[1]", call("a", { timestamp: "2026-12-24T06:00:00Z" }), call("b")].join("\n"));
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /1\.0M weighted tokens/);
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
});
