// The MCP server, used the way an assistant does: a client starts it with a folder and calls its tools.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { newSwerve } from "../src/core/swerve.ts";
import { parseProject } from "../src/core/validate.ts";
import { javaProject } from "./java-project.js";

const SERVER = join(import.meta.dirname, "..", "mcp", "server.ts");
const JAVA = "src/main/java/org/redtierobotics/generated";
const closing = [];
after(async () => { for (const close of closing) await close(); });

// A robot project with these files, and a client that is connected to a server for it.
async function start(files = {}) {
    const folder = mkdtempSync(join(tmpdir(), "monophonic-"));
    for (const [path, text] of Object.entries({ ".wpilib/wpilib_preferences.json": "{}", ...files })) {
        mkdirSync(join(folder, path, ".."), { recursive: true });
        writeFileSync(join(folder, path), text);
    }
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER, folder] }));
    closing.push(async () => {
        await client.close();
        rmSync(folder, { recursive: true });
    });
    const call = async (name, args = {}) => {
        const { content: [{ text }], isError } = await client.callTool({ name, arguments: args });
        return isError ? { error: text } : JSON.parse(text);
    };
    return {
        client, call,
        edit: (...changes) => call("edit_project", { project: "bot", changes }),
        read: () => call("read_project", { project: "bot" }),
        fileOf: (path) => readFileSync(join(folder, path), "utf8"),
        filesIn: (path) => readdirSync(join(folder, path)),
        write: (path, text) => writeFileSync(join(folder, path), text),
    };
}
async function startNew() {
    const bot = await start();
    await bot.call("create_project", { project: "bot" });
    return bot;
}

const ARM = [
    { do: "set_motor", name: "arm", port: 5, settings: { "Slot0.kP": 10, "Feedback.SensorToMechanismRatio": 50 } },
    { do: "set_subsystem", name: "arm", motor: "arm", unitBasis: "deg", positionTolerance: 2,
        simulation: { mechanism: "arm", settings: { minAngle: 0, maxAngle: 90, cogDistance: 10, momentOfInertia: 100 } } },
    { do: "set_substate", subsystem: "arm", name: "down", preset: "talonfx.position_voltage" },
    { do: "set_substate", subsystem: "arm", name: "up", preset: "talonfx.position_voltage", settings: { setpoint: 80 } },
    { do: "set_state", name: "default", substates: { arm: "down" } },
    { do: "set_state", name: "raised", substates: { arm: "up" } },
    { do: "set_trigger", name: "go up", preset: "button", settings: { buttonName: "y" } },
    { do: "add_path", from: "default", triggers: [{ trigger: "go up" }], to: "raised" },
    { do: "add_path", from: "raised", triggers: [{ trigger: "go up", not: true }], to: "default" },
];

test("an assistant builds a project from nothing, and the editor can open and export it", async () => {
    const bot = await startNew();
    assert.deepEqual(await bot.call("list_projects").then(({ projects }) => projects), ["bot"]);
    assert.deepEqual(await bot.edit(...ARM), { saved: "bot", problems: [], unfinished: [], warnings: [] });

    const { motors, subsystems: [arm], machines: [main] } = await bot.read();
    assert.equal(motors[0].name, "ARM");
    assert.equal(arm.substates[1].settings.setpoint, 80);
    assert.deepEqual(main.states.map(({ name, substates }) => [name, substates.ARM]), [["DEFAULT", "DOWN"], ["RAISED", "UP"]]);
    assert.deepEqual(main.paths, [{ from: "DEFAULT", triggers: ["GO UP"], to: "RAISED" }, { from: "RAISED", triggers: ["NOT GO UP"], to: "DEFAULT" }]);

    const { nodes } = parseProject(bot.fileOf("monophonic/bot.mono"));
    assert.equal(new Set(nodes.map(({ position }) => String(position))).size, 4, "nothing lies on something else");

    const { written, leftOut } = await bot.call("export_java", { project: "bot" });
    assert.deepEqual([written.map((path) => path.split("/").at(-1)), leftOut], [["Bot.java", "Arm.java"], []]);
    assert.match(bot.fileOf(`${JAVA}/bot/Bot.java`), /class Bot/);
});

test("a change keeps what it does not name", async () => {
    const bot = await startNew();
    await bot.edit(...ARM);
    const places = () => Object.fromEntries(parseProject(bot.fileOf("monophonic/bot.mono")).nodes.map(({ id, position }) => [id, position]));
    const before = places();
    await bot.edit(
        { do: "set_motor", name: "ARM", settings: { "Slot0.kD": 1, "Slot0.kP": null } },
        { do: "set_substate", subsystem: "ARM", name: "UP", settings: { feedforward: 1 } },
        { do: "set_state", name: "STOW", substates: { ARM: "DOWN" } },
        { do: "add_path", from: "RAISED", to: "STOW" },
    );
    const { motors: [motor], subsystems: [arm] } = await bot.read();
    assert.deepEqual(motor, { name: "ARM", model: "X60", canBus: "rio", port: 5, settings: { "Slot0.kD": 1, "Feedback.SensorToMechanismRatio": 50 } });
    assert.deepEqual([arm.substates[1].settings.setpoint, arm.substates[1].settings.feedforward], [80, 1]);
    const next = places();
    for (const [id, position] of Object.entries(before)) assert.deepEqual(next[id], position, "the user's board stays as it is");
});

test("if one change fails, nothing is saved, and the message says why", async () => {
    const bot = await startNew();
    await bot.edit(...ARM);
    const text = bot.fileOf("monophonic/bot.mono");
    const refused = async (change, message) => {
        const { error } = await bot.edit({ do: "set_motor", name: "NEW" }, change);
        assert.match(error, message);
        assert.equal(bot.fileOf("monophonic/bot.mono"), text);
    };
    await refused({ do: "set_state", name: "X", substates: { ARM: "SIDEWAYS" } }, /Change 2 \(set_state\).*no substate of ARM "SIDEWAYS".*DOWN, UP/);
    await refused({ do: "set_trigger", name: "GO UP", settings: { buttonName: "z" } }, /buttonName cannot be "z".*one of: a, b/);
    await refused({ do: "set_substate", subsystem: "ARM", name: "UP", settings: { angle: 3 } }, /no setting angle.*setpoint/);
    await refused({ do: "set_motor", name: "ARM", settings: { "Slot0.kP": -1 } }, /kP cannot be -1/);
    await refused({ do: "set_motor", name: "ARM", port: 63 }, /address of ARM/);
    await refused({ do: "add_path", from: "DEFAULT", triggers: [{ trigger: "GO UP" }], to: "RAISED" }, /such a path already/);
    await refused({ do: "delete", kind: "state", name: "DEFAULT" }, /neither renamed nor deleted/);
    await refused({ do: "fly" }, /Invalid/);
    assert.match((await bot.call("read_project", { project: "../bot" })).error, /no project/);
    assert.match((await bot.call("create_project", { project: "bot" })).error, /already/);
});

test("paths, names and state machines can be changed and removed", async () => {
    const bot = await startNew();
    await bot.edit(...ARM);
    await bot.edit(
        { do: "remove_path", from: "RAISED", triggers: [{ trigger: "GO UP", not: true }], to: "DEFAULT" },
        { do: "rename", kind: "substate", subsystem: "ARM", name: "UP", newName: "high" },
        { do: "rename", kind: "state", name: "RAISED", newName: "scoring" },
        { do: "add_machine", name: "TELEOP", above: "MAIN" },
        { do: "set_state", machine: "TELEOP", name: "SCORE", machineStates: { MAIN: "SCORING" }, notAwaited: ["MAIN"] },
    );
    const { machines: [main, teleop] } = await bot.read();
    assert.deepEqual(main.paths, [{ from: "DEFAULT", triggers: ["GO UP"], to: "SCORING" }]);
    assert.deepEqual([main.runBy, main.states[1].substates], [["TELEOP"], { ARM: "HIGH" }]);
    assert.deepEqual(teleop.states[1], { name: "SCORE", substates: {}, machineStates: { MAIN: "SCORING" }, notAwaited: ["MAIN"] });
    assert.equal(parseProject(bot.fileOf("monophonic/bot.mono")).nodes.length, 5, "the trigger's copy went with its path");

    assert.match((await bot.edit({ do: "add_path", from: "DEFAULT", to: "SCORE" })).error, /which state machine: MAIN, TELEOP/);
    const { problems } = await bot.edit({ do: "delete", kind: "substate", subsystem: "ARM", name: "HIGH" });
    assert.deepEqual(problems, ["state SCORING of MAIN uses a deleted substate of ARM"]);
    await bot.edit({ do: "delete", kind: "machine", name: "TELEOP" });
    assert.equal((await bot.read()).machines.length, 1);
});

test("a path that shares its triggers with others is not removed with them", async () => {
    const bot = await start({ "monophonic/bot.mono": JSON.stringify({
        format: "monophonic-project", version: 6, notBlocks: [],
        items: [{ id: "m", kind: "machine", name: "MAIN" }, ...["DEFAULT", "A", "B", "C"].map((name) => ({ id: name, kind: "state", name, machineId: "m" })),
            { id: "T", kind: "trigger", name: "T", machineId: "m", source: "custom", symbol: "t" }],
        nodes: ["DEFAULT", "A", "B", "C", "T"].map((id, i) => ({ id: `n${id}`, itemId: id, position: [0, i * 100], notSide: null })),
        arrows: ["DEFAULT>T", "A>T", "T>B", "T>C"].map((id) => ({ id, startNodeId: `n${id.split(">")[0]}`, endNodeId: `n${id.split(">")[1]}`, waypoints: [] })),
    }) });
    const from = (name, to) => ({ do: "remove_path", from: name, triggers: [{ trigger: "T" }], to });
    assert.match((await bot.edit(from("DEFAULT", "B"))).error, /shared with other paths/);
    assert.equal((await bot.read()).machines[0].paths.length, 4);
});

test("a project with everything is shown with names, and its Java is what the editor writes", async () => {
    const bot = await start({ "monophonic/bot.mono": javaProject });
    const text = JSON.stringify(await bot.read());
    assert.ok(!/undefined|\(deleted\)/.test(text));
    assert.match(text, /"sensor":"INDEXER BEAM"/);
    const { written, missing } = await bot.call("export_java", { project: "bot" });
    assert.equal(missing, undefined);
    assert.ok(written.length > 3);
    bot.write(written[0], "class Mine {}");
    assert.match((await bot.call("export_java", { project: "bot" })).error, /not a file of the editor/);
    assert.equal(bot.fileOf(written[0]), "class Mine {}");
    assert.deepEqual(bot.filesIn("monophonic"), ["bot.mono"], "no unfinished files are left");
});

test("a camera has its settings, and a trigger can wait until the drive is at a point", async () => {
    const drive = { id: "drive", kind: "subsystem", name: "DRIVETRAIN", swerve: newSwerve() };
    const main = { id: "m", kind: "machine", name: "MAIN" };
    const bot = await start({ "monophonic/bot.mono": JSON.stringify({ format: "monophonic-project", version: 6, items: [main, drive], nodes: [], arrows: [], notBlocks: [] }) });
    await bot.edit(
        { do: "set_sensor", name: "FRONT", type: "VISION", camera: { software: "PhotonVision", cameraName: "front", up: 20 } },
        { do: "set_sensor", name: "FRONT", camera: { tilt: 10 } },
        { do: "set_substate", subsystem: "DRIVETRAIN", name: "REEF", preset: "swerve.go_to_point", settings: { x: 3 } },
        { do: "set_trigger", name: "AT REEF", preset: "drive_aligned", settings: { point: "REEF" } },
        { do: "set_trigger", name: "SEES TAG", preset: "target_seen", settings: { sensor: "FRONT" } },
    );
    const { sensors: [{ camera }], machines: [{ triggers }] } = await bot.read();
    assert.deepEqual([camera.software, camera.cameraName, camera.up, camera.tilt], ["PhotonVision", "front", 20, 10]);
    assert.deepEqual([triggers[0].settings.point, triggers[1].settings.sensor], ["REEF", "FRONT"]);
    assert.match((await bot.edit({ do: "set_trigger", name: "AT REEF", settings: { point: "MOON" } })).error, /no point of a swerve drive "MOON".*REEF/);
    assert.match((await bot.edit({ do: "set_sensor", name: "BEAM", type: "CANRANGE", camera: { up: 1 } })).error, /not a camera/);
});

test("every tool and option has a description", async () => {
    const { client, call } = await start();
    const { tools } = await client.listTools();
    assert.ok(tools.length && tools.every(({ description }) => description));
    const { triggerPresets, motorSettings } = await call("list_options");
    assert.match(triggerPresets.beam_break.settings.sensor, /DIO_DIGITAL_INPUT or CANRANGE/);
    assert.match(motorSettings["Slot0.kP"], /at least 0/);
});
