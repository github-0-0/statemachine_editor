// The 3D robot of a project in the folder of a robot project.
import test from "node:test";
import assert from "node:assert/strict";
import { isRobotChangedOutside, isRobotNew, knownRobot, planRobot, readRobotAssets, writeRobot } from "../src/preview/robot-assets.ts";

const NOTE = "monophonic/bot.robot.json";
const FOLDER = "assets/Robot_Juan";
const bytes = (...values) => new Uint8Array(values).buffer;
const missing = () => { throw new DOMException("There is no such entry.", "NotFoundError"); };

// A folder in memory with the methods of a browser's folder. `files` maps paths to File objects, and `writes` lists what was written.
function folderOf(files, writes = [], prefix = "") {
    return {
        async getDirectoryHandle(name, { create = false } = {}) {
            if (!create && !Object.keys(files).some((path) => path.startsWith(`${prefix}${name}/`))) missing();
            return folderOf(files, writes, `${prefix}${name}/`);
        },
        async getFileHandle(name, { create = false } = {}) {
            const path = prefix + name;
            if (!files[path] && !create) missing();
            let content = "";
            return {
                getFile: async () => files[path],
                createWritable: async () => ({
                    write: async (next) => { content = next; },
                    close: async () => { files[path] = fileOf(path, content); writes.push(path); },
                    abort: async () => {},
                }),
            };
        },
        async removeEntry(name) {
            delete files[prefix + name];
        },
    };
}
let clock = 0;
const fileOf = (path, content) => new File([content], path.split("/").at(-1), { lastModified: ++clock });

const robotOf = (contents, parts = {}) => ({ files: { name: "Juan", files: { "config.json": new TextEncoder().encode("{}").buffer, "model.glb": bytes(1, 2), ...contents } }, parts });
const ARM = { "model_0.glb": bytes(3) };

async function save(files, robot, known = {}, project = "bot") {
    const writes = [];
    const root = folderOf(files, writes);
    const plan = await planRobot(root, project, robot);
    const isChanged = await isRobotChangedOutside(root, plan, known);
    return { isChanged, writes, ...await writeRobot(root, plan, known) };
}

test("the robot is written as AdvantageScope expects it, and read again", async () => {
    const files = { "assets/Robot_Other/config.json": fileOf("config.json", "mine"), [`${FOLDER}/README.md`]: fileOf("README.md", "mine") };
    const robot = robotOf(ARM, { Arm: { parent: null } });
    const { isChanged, isWritten, known } = await save(files, robot);
    assert.deepEqual([isChanged, isWritten], [false, true]);
    assert.deepEqual(Object.keys(files).sort(), ["assets/Robot_Juan/README.md", "assets/Robot_Juan/config.json", "assets/Robot_Juan/model.glb",
        "assets/Robot_Juan/model_0.glb", "assets/Robot_Other/config.json", NOTE]);
    const read = await readRobotAssets(folderOf(files), "bot");
    assert.deepEqual(read.robot, robot);
    assert.deepEqual(read.known, known);
    assert.equal(await isRobotNew(folderOf(files), "bot", known), false);
    assert.equal(await readRobotAssets(folderOf(files), "other"), null);
});

test("a robot that did not change is not written again", async () => {
    const files = {};
    const { known } = await save(files, robotOf(ARM));
    assert.deepEqual((await save(files, robotOf(ARM), known)).writes, []);
    const lines = (end) => robotOf({ "config.json": new TextEncoder().encode(`{${end}}`).buffer });
    const windows = {};
    const onWindows = await save(windows, lines("\n"));
    windows[`${FOLDER}/config.json`] = fileOf("config.json", "{\r\n}");
    const next = await save(windows, lines("\n"), onWindows.known);
    assert.deepEqual([next.isChanged, next.writes], [false, []], "git on Windows changed the line breaks");
    const again = await save(files, robotOf(ARM));
    assert.deepEqual([again.isChanged, again.writes], [false, []], "also if nothing is known, as in another browser");
    assert.deepEqual((await save(files, robotOf(ARM, { Arm: { parent: null } }), known)).writes, [NOTE], "only the parts changed");
});

test("a part that a new export does not have is deleted, but no file of someone else", async () => {
    const files = { [`${FOLDER}/model_7.glb`]: fileOf("model_7.glb", "mine") };
    const { known } = await save(files, robotOf(ARM));
    const { isChanged, writes } = await save(files, robotOf({ "model.glb": bytes(9) }), known);
    assert.deepEqual([isChanged, writes], [false, [`${FOLDER}/model.glb`, NOTE]]);
    assert.ok(!files[`${FOLDER}/model_0.glb`] && files[`${FOLDER}/model_7.glb`]);
});

test("a robot that git or another project changed is noticed", async () => {
    const files = {};
    const { known } = await save(files, robotOf(ARM));
    await save(files, robotOf(ARM), {}, "second");
    const newer = await save(files, robotOf({ "model_0.glb": bytes(4) }), known);
    assert.equal(newer.isChanged, false);
    const root = folderOf(files);
    assert.equal(await isRobotNew(root, "bot", newer.known), false);
    assert.equal(await isRobotNew(root, "second", newer.known), true);

    const second = (await readRobotAssets(root, "second")).known;
    files[`${FOLDER}/model.glb`] = fileOf("model.glb", bytes(5));
    assert.equal(await isRobotNew(root, "second", second), true);
    const plan = await planRobot(root, "second", robotOf(ARM));
    assert.equal(await isRobotChangedOutside(root, plan, second), true);
});

test("a project without a robot loses its note, and the files stay", async () => {
    const files = {};
    const { known } = await save(files, robotOf(ARM));
    assert.ok(knownRobot("bot", known));
    const without = await save(files, null, known);
    assert.deepEqual([without.isChanged, knownRobot("bot", without.known), files[NOTE]], [false, undefined, undefined]);
    assert.ok(files[`${FOLDER}/model.glb`]);
    assert.equal(await planRobot(folderOf(files), "bot", null), null);
});

test("a damaged note and missing files are refused", async () => {
    const files = {};
    await save(files, robotOf(ARM));
    const note = JSON.parse(await files[NOTE].text());
    for (const bad of [null, { ...note, folder: "src/main" }, { ...note, folder: "assets/../src" }, { ...note, folder: "assets/.." }, { ...note, files: ["../a.glb"] }, { ...note, files: 5 }]) {
        const root = folderOf({ ...files, [NOTE]: fileOf(NOTE, JSON.stringify(bad)) });
        await assert.rejects(readRobotAssets(root, "bot"), /does not say which robot/, JSON.stringify(bad));
    }
    delete files[`${FOLDER}/model_0.glb`];
    await assert.rejects(readRobotAssets(folderOf(files), "bot"), /assets\/Robot_Juan\/model_0\.glb is missing/);
});
