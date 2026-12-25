// The script that runs every suite for /supervise: it knows them all, and refuses names it does not know.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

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
