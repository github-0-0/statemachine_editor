// The files of exported projects, with and without a robot model.
import test from "node:test";
import assert from "node:assert/strict";
import { packProject, packRobot, readPackedRobot, readProjectFile } from "../src/preview/project-file.ts";
import { idOf } from "../src/preview/project-model.ts";
import { packZip } from "../src/preview/zip.ts";

const TEXT = JSON.stringify({ name: "Prüfstand" });
const bytes = (...values) => new Uint8Array(values).buffer;
const text = (value) => new TextEncoder().encode(value).buffer;
const FOLDER = { name: "Bot", files: { "config.json": text("{}"), "model.glb": bytes(...Array(5000).fill(7), 1), "model_0.glb": bytes(0, 255) } };
const PAIR = { name: "robot.glb", glb: bytes(1, 2, 3), json: '{ "a": 1 }', jsonName: "joints.json" };
const PARTS = { "Arm <1>": { parent: null, isStage: false }, Roller: { parent: "Arm <1>" } };

async function throughFile(robot) {
    const packed = await new Blob([await packProject(TEXT, robot)]).arrayBuffer();
    return { packed, ...await readProjectFile(packed) };
}

test("a project without a robot model is exported as its JSON", async () => {
    assert.equal(await packProject(TEXT, null), TEXT);
    const { text: read, robot } = await throughFile(null);
    assert.deepEqual([read, robot], [TEXT, null]);
});

test("a robot folder comes back from the project's file, with the changes to its parts", async () => {
    const { packed, text: read, robot } = await throughFile({ files: FOLDER, parts: PARTS });
    assert.equal(read, TEXT);
    assert.deepEqual(robot, { files: FOLDER, parts: PARTS });
    assert.ok(packed.byteLength < 3000, `it is not packed smaller: ${packed.byteLength} bytes`);
});

test("a single .glb comes back with its robot-model.json", async () => {
    const { robot } = await throughFile({ files: PAIR, parts: {} });
    assert.deepEqual(robot, { files: PAIR, parts: {} });
});

test("a robot model alone gives the same file each time", async () => {
    const [first, second] = await Promise.all([1, 2].map(async () => (await packRobot({ files: FOLDER, parts: PARTS })).arrayBuffer()));
    assert.deepEqual(first, second);
    assert.deepEqual(await readPackedRobot(first), { files: FOLDER, parts: PARTS });
});

test("odd files are refused, and odd changes to parts are left out", async () => {
    const read = async (...files) => readProjectFile(await packZip(files).arrayBuffer());
    await assert.rejects(read({ path: "Robot/config.json", text: "{}" }), /no project in it/);
    await assert.rejects(readProjectFile(text("PK and more")), /not a \.zip/);
    const project = { path: "project.json", text: TEXT };
    await assert.rejects(read(project, { path: "robot.json", text: "{}" }), /missing/);
    const parts = { good: { parent: "a" }, bad: { parent: 5 }, worse: null, stage: { parent: null, isStage: "yes" } };
    const { robot } = await read(project, { path: "robot.json", text: JSON.stringify({ name: 5, parts }) },
        { path: "robot/config.json", text: "{}" }, { path: "robot/model.glb", text: "x" });
    assert.deepEqual(robot.parts, { good: { parent: "a" } });
});

test("the ID of a model depends on its files, not on their order", async () => {
    const reversed = { ...FOLDER, files: Object.fromEntries(Object.entries(FOLDER.files).reverse()) };
    const other = { ...FOLDER, files: { ...FOLDER.files, "model_0.glb": bytes(0, 254) } };
    const [id, sameId, otherId, pairId] = await Promise.all([FOLDER, reversed, other, PAIR].map(idOf));
    assert.equal(id, sameId);
    assert.equal(new Set([id, otherId, pairId]).size, 3);
});
