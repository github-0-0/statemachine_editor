import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as boards from "../src/core/boards.ts";
import * as store from "../src/core/store.ts";
import { duplicateMachine, serializeGraph } from "../src/core/project.ts";
import { parseProject } from "../src/core/validate.ts";
import { createHistory } from "../src/core/history.ts";
import { changed, onGraphChange } from "../src/core/changes.ts";
import { copiedAssignments, missingReferences } from "../src/core/references.ts";
import { SUBSTATE_TEMPLATES, SWERVE_TEMPLATES, TALONFX_TEMPLATES, TRIGGER_TEMPLATES, defaultParams, inRange, isParamValue } from "../src/core/registry.ts";
import { MAX_SPIN, UNIT_BASES, jointOf, poseOf, shapeOf, statePoses } from "../src/preview/pose.ts";
import { parseRobotModel } from "../src/preview/robot-model.ts";
import { boxOf, disposeRobot, loadRobot, placePart, posedCorners } from "../src/preview/model-loader.ts";
import { Box3, BoxGeometry, Group, Mesh } from "../vendor/three/three.module.js";
import { STORAGE_FULL, STORAGE_KEY, readProjects, writeProjects } from "../src/core/saved-projects.ts";
import { MOTOR_COLORS, newMotorLook } from "../src/core/motors.ts";
import { cameraWarnings, changeCamera, newCameraSettings } from "../src/core/cameras.ts";
import { conflicts, nextPort, sharedDevices, strayFollowers, straySwerveDevices } from "../src/core/devices.ts";
import { allAssignments, isUnlinked, machineTree, offeredTo, pathToOpen, setOpenMachine, whyNotAbove, whyNotShared } from "../src/core/machines.ts";
import { findProblems } from "../src/core/problems.ts";
import { findUnfinished } from "../src/core/unfinished.ts";
import { presetFields } from "../src/core/new-items.ts";
import { fullIntake } from "../src/core/intake.ts";
import { MECHANISMS, simulationOf } from "../src/core/simulation.ts";
import { MOTION_SETTINGS, missingSettings, newSwerve, slotsOf } from "../src/core/swerve.ts";
import { addMissingDevices, applyTunerConstants } from "../src/core/swerve-devices.ts";
import { parseTunerConstants } from "../src/core/tuner-constants.ts";
import { planLayout } from "../src/layout/organize.ts";
import { TALON_FX_CONFIG_SCHEMA, changeConfig } from "../src/core/talonfx-config.ts";
import { GROUP_NAMES, isShown, optionLabel, settingLabel } from "../src/views/config-names.ts";
import { findWarnings } from "../src/views/motor-warnings.ts";

// An early draft, from before there were versions and several state machines.
const project = (items, nodes = []) => JSON.stringify({ items, nodes, arrows: [], notBlocks: [] });
// Its items after loading, without the state machine and the default state that it gets.
const itemsOf = (json) => parseProject(json).items.filter(({ id, kind }) => kind !== "machine" && id !== "main-default").map(({ machineId, ...item }) => item);
const MAIN = { id: "main", kind: "machine", name: "MAIN" };
const current = (items, others) => JSON.stringify({ format: "monophonic-project", version: 6, items, nodes: [], arrows: [], notBlocks: [], ...others });
const sensor = { id: "s", kind: "sensor", name: "BEAM", port: 0, deviceType: "DIO_DIGITAL_INPUT" };

test("store rejects invalid mutations", () => {
    store.replaceAll([]);
    store.add("state", { id: "a", name: "IDLE" });
    assert.throws(() => store.add("state", { id: "a", name: "OTHER" }), /Duplicate ID/);
    assert.throws(() => store.add("state", { name: "IDLE" }), /Name taken/);
    assert.throws(() => store.add("robot", { name: "X" }), /Unknown kind/);
    assert.throws(() => store.update("missing", {}), /No entity/);
    assert.throws(() => { store.get("a").name = "HACKED"; }, TypeError);
});

test("links to deleted hardware are kept and reported", () => {
    const missing = (id) => missingReferences(store.get(id), store.get);
    store.replaceAll([
        sensor,
        { id: "sub", kind: "subsystem", name: "ARM", port: 0, substates: [{ id: "x", name: "UP" }] },
        { id: "st", kind: "state", name: "IDLE", assignments: { sub: "x" } },
        { id: "t", kind: "trigger", name: "SEEN", params: { sensorId: "s" } },
        { id: "u", kind: "trigger", name: "THERE", params: { subsystemId: "" } },
    ]);
    for (const id of ["st", "t", "u"]) assert.deepEqual(missing(id), []);
    store.update("sub", { name: "WRIST" });
    assert.deepEqual(missing("st"), [], "renaming keeps links");
    store.update("sub", { substates: [] });
    assert.deepEqual(missing("st"), ["a deleted substate of WRIST"]);
    store.remove("sub");
    store.remove("s");
    assert.deepEqual(missing("st"), ["a deleted subsystem"]);
    assert.deepEqual(missing("t"), ["a deleted sensor"]);
    assert.equal(store.get("t").params.sensorId, "s");
});

test("copying assignments leaves out broken links", () => {
    store.replaceAll([
        { id: "arm", kind: "subsystem", name: "ARM", port: 0, substates: [{ id: "up", name: "UP" }] },
        { id: "lift", kind: "subsystem", name: "LIFT", port: 1, substates: [{ id: "high", name: "HIGH" }] },
    ]);
    const copy = (old, assignments) => copiedAssignments({ assignments: old }, { assignments }, store.get);
    const both = { arm: "up", lift: "high" };
    assert.deepEqual(copy({ arm: "gone", gone: "x" }, both), { assignments: both }, "all it had is replaced");
    assert.deepEqual(copy(undefined, { arm: "gone", gone: "x", lift: "high" }), { assignments: { lift: "high" } });
    assert.deepEqual(copy({ arm: "up" }, undefined), { assignments: {} });
    assert.deepEqual(copy({ lift: "high", arm: "up" }, both), {}, "the order does not matter");
    assert.deepEqual(copy(undefined, { gone: "x" }), {});
});

test("links to deleted sensors are kept and reported", () => {
    const missing = (id) => missingReferences(store.get(id), store.get);
    const waitsFor = (id, sensorId) =>
        ({ id, kind: "trigger", name: id.toUpperCase(), source: "template", templateId: "beam_break", params: { sensorId, inverted: false } });
    store.replaceAll([sensor, waitsFor("good", sensor.id), waitsFor("unset", ""), waitsFor("wrong", "good")]);
    for (const id of [sensor.id, "good", "unset"]) assert.deepEqual(missing(id), [], id);
    assert.deepEqual(missing("wrong"), ["a deleted sensor"]);
    store.update(sensor.id, { name: "RENAMED" });
    assert.deepEqual(missing("good"), [], "renaming keeps links");
    store.remove(sensor.id);
    assert.deepEqual(missing("good"), ["a deleted sensor"]);
    assert.equal(store.get("good").params.sensorId, sensor.id);
});

test("each kind has its own names", () => {
    store.replaceAll([]);
    for (const kind of store.KINDS) store.add(kind, { id: kind, name: "SCORE" });
    for (const kind of store.KINDS) {
        assert.ok(store.isNameTaken({ kind, name: "SCORE" }));
        assert.ok(!store.isNameTaken({ id: kind, kind, name: "SCORE" }));
        assert.throws(() => store.add(kind, { name: "SCORE" }), /Name taken/);
    }
    parseProject(project([{ id: "s", kind: "state", name: "SCORE" }, { id: "t", kind: "trigger", name: "SCORE" }]));
});

test("decisions, options and requests of older files become triggers", () => {
    const trigger = (id, templateId, params) => ({ id, kind: "trigger", name: id.toUpperCase(), source: "template", templateId, params });
    const load = (version, items) => itemsOf(JSON.stringify({ ...JSON.parse(project(items)), format: "monophonic-project", version }));
    const namesOf = (items) => items.filter(({ templateId }) => templateId === "decision").map(({ name }) => name);
    const old = load(2, [
        { id: "level", kind: "decision", name: "LEVEL", options: [{ id: "l3", name: "L3" }, { id: "l4", name: "L4" }], defaultOptionId: "l3" },
        { id: "empty", kind: "decision", name: "TIMER", options: [] },
        { id: "score", kind: "request", name: "SCORE", remember: false },
        trigger("chosen", "decision_is", { decisionId: "level", optionId: "l4" }),
        trigger("ask", "requested", { requestId: "score" }),
        trigger("timer", "timer_elapsed", { durationSec: 1 }),
    ]);
    // Those that nothing waited for are kept, off the board.
    assert.deepEqual(namesOf(old), ["CHOSEN", "ASK", "LEVEL L3", "TIMER 2"]);
    const machine = { ...MAIN };
    const inMain = (item) => ({ ...item, machineId: "main" });
    const newer = load(4, [
        { id: "want", kind: "decision", name: "WANT" }, { id: "spare", kind: "decision", name: "SPARE" }, machine,
        inMain(trigger("go", "decision", { decisionId: "want" })), inMain(trigger("unset", "decision", { decisionId: "" })),
    ]);
    assert.deepEqual(namesOf(newer), ["GO", "UNSET", "SPARE"]);
    for (const items of [old, newer]) {
        assert.ok(items.every(({ kind, templateId, params }) => kind !== "decision" && (templateId !== "decision" || !Object.keys(params).length)));
        assert.deepEqual(load(3, items), items, "loading it again changes nothing");
    }
    for (const options of [5, "l3", {}]) assert.throws(() => load(2, [{ id: "d", kind: "decision", name: "D", options }]), /lists/);
    for (const option of [null, "l3", { id: "l3" }, { id: 3, name: "L3" }]) {
        assert.throws(() => load(2, [{ id: "d", kind: "decision", name: "D", options: [option] }]), /option of D/);
    }
});

test("edits of sensors and triggers are undone and redone one at a time", () => {
    store.replaceAll(parseProject(current([MAIN])).items);
    const save = () => current(store.list());
    const history = createHistory({ serialize: save, restore: (json) => store.replaceAll(parseProject(json).items) });
    const steps = [
        () => store.add("sensor", { id: "d", name: "LEVEL", port: 1, deviceType: "CANRANGE" }),
        () => store.add("trigger", { id: "t", name: "GO", machineId: "main", source: "template", templateId: "object_near", params: { sensorId: "", maxDistM: 1, debounceSec: 0 } }),
        () => store.update("t", { params: { sensorId: "d", maxDistM: 1, debounceSec: 0 } }),
        () => store.update("d", { name: "SCORE" }),
        () => store.remove("d"),
    ];
    const seen = [save()];
    for (const step of steps) {
        step();
        history.commit();
        seen.push(save());
    }
    assert.equal(new Set(seen).size, steps.length + 1, "every edit changes the project");
    // The app commits after each restore. That must not count as an edit.
    for (const expected of seen.slice(0, -1).reverse()) {
        history.undo();
        history.commit();
        assert.equal(save(), expected);
    }
    for (const expected of seen.slice(1)) {
        history.redo();
        history.commit();
        assert.equal(save(), expected);
    }
});

test("a sensor that does not fit its trigger is reported", () => {
    const types = ["DIO_DIGITAL_INPUT", "CANRANGE", "CANANDCOLOR", "CANCODER", "PIGEON2", "VISION"];
    const problems = (templateId, deviceType) => missingReferences({ templateId, params: { sensorId: "s" } },
        () => ({ ...sensor, deviceType }));
    assert.deepEqual(types.map((type) => problems("beam_break", type).length), [0, 0, 1, 1, 1, 1]);
    assert.deepEqual(types.map((type) => problems("object_near", type).length), [1, 0, 1, 1, 1, 1], "only a CANrange measures a distance");
    assert.deepEqual(types.map((type) => problems("color_seen", type).length), [1, 1, 0, 1, 1, 1]);
    assert.deepEqual(types.map((type) => problems("target_seen", type).length), [1, 1, 1, 1, 1, 0]);
    assert.deepEqual(problems("target_seen", "PIGEON2"), ["BEAM, which is not a VISION sensor"]);
    assert.deepEqual(problems("constructor", "PIGEON2"), []);
    const link = { id: "t", kind: "trigger", name: "SEEN", source: "template", templateId: "beam_break", params: { sensorId: "s", inverted: false } };
    assert.equal(parseProject(project([{ ...sensor, deviceType: "VISION" }, link])).items[1].params.sensorId, "s", "the link is kept");
});

test("the old trigger Vision aligned becomes Drive aligned, and its point is still to be chosen", () => {
    const old = { id: "t", kind: "trigger", name: "ALIGNED", source: "template", templateId: "vision_aligned", params: { sensorId: "s", maxDistM: 3, yawTolDeg: 2 } };
    const [trigger] = itemsOf(project([old]));
    assert.deepEqual(trigger, { ...old, templateId: "drive_aligned", params: { pointId: "", maxDistM: 0.05, headingTolDeg: 2, debounceSec: 0 } });
});

test("validation accepts a good project and rejects bad ones", () => {
    assert.equal(itemsOf(project([sensor])).length, 1);
    const state = { id: "a", kind: "state", name: "IDLE" };
    const node = (id) => ({ id, itemId: "a", position: [0, 0], notSide: null });
    assert.throws(() => parseProject(project([sensor, sensor])), /duplicate item ID/);
    assert.throws(() => parseProject(project([{ ...sensor, port: -1 }])), /address/);
    assert.throws(() => parseProject(project([state], [node("1"), node("2")])), /two nodes/);
    const trigger = { id: "a", kind: "trigger", name: "SCORE", source: "custom" };
    assert.equal(parseProject(project([trigger], [node("1"), node("2")])).nodes.filter(({ itemId }) => itemId === "a").length, 2, "a trigger can have several nodes");
    assert.throws(() => parseProject("not json"));
});

test("only a camera has camera settings, and a second camera needs a name of its own", () => {
    const camera = { ...sensor, deviceType: "VISION" };
    store.replaceAll([]);
    const settings = newCameraSettings();
    assert.equal(settings.cameraName, "limelight");
    const [{ camera: read }] = itemsOf(project([{ ...camera, camera: settings }]));
    assert.deepEqual(read, settings);
    assert.throws(() => parseProject(project([{ ...sensor, camera: settings }])), /camera settings of BEAM/);
    assert.throws(() => parseProject(project([{ ...camera, camera: { ...settings, tilt: "up" } }])), /parameter tilt of BEAM/);
    store.replaceAll([camera]); // from before the settings, so it has the usual name
    assert.equal(newCameraSettings().cameraName, "");
    const { software, ...older } = settings;
    parseProject(project([{ ...camera, camera: older }]));
    assert.equal(software, "Limelight");
});

test("the usual name goes and comes with Limelight, and PhotonVision has to be told where the camera is", () => {
    const camera = { ...sensor, deviceType: "VISION" };
    const change = (key, value) => store.update(camera.id, { camera: changeCamera(store.get(camera.id), key, value) });
    const read = () => store.get(camera.id).camera;
    store.replaceAll([camera]);
    assert.deepEqual(cameraWarnings(), []);
    change("software", "PhotonVision");
    assert.equal(read().cameraName, "");
    assert.match(cameraWarnings().map(({ text }) => text).join(), /enter where it is/);
    change("up", 20);
    assert.deepEqual(cameraWarnings(), []);
    change("software", "Limelight");
    assert.deepEqual([read().cameraName, read().up], ["limelight", 20]);
    change("cameraName", "front");
    change("software", "PhotonVision");
    assert.equal(read().cameraName, "front", "a name that somebody gave stays");
});

test("history undoes and redoes, ignoring unchanged commits", () => {
    let value = "1";
    const history = createHistory({ serialize: () => value, restore: (next) => { value = next; } });
    value = "2";
    history.commit();
    history.commit();
    history.undo();
    assert.equal(value, "1");
    history.redo();
    assert.equal(value, "2");
});

test("validation checks nested IDs, config values and trigger parameters", () => {
    const motor = { id: "m", kind: "subsystem", name: "ARM", port: 0 };
    const follower = { id: "m", name: "F", port: 1, motorAlignment: "Aligned" };
    assert.throws(() => parseProject(project([{ ...motor, followers: [follower] }])), /duplicate item ID/);
    assert.throws(() => parseProject(project([{ ...motor, config: { "Slot0.kP": "high" } }])), /config/);
    const trigger = { id: "t", kind: "trigger", name: "WAIT", templateId: "timer_elapsed", params: {} };
    assert.throws(() => parseProject(project([trigger])), /parameter/);
});

const motor = (id, port, canBus) => ({ id, kind: "motor", name: id.toUpperCase(), port, canBus });
const follower = (motorId) => ({ id: `${motorId}-follower`, motorId, motorAlignment: "Aligned" });
const subsystem = (id, motorId, followers = []) => ({ id, kind: "subsystem", name: id.toUpperCase(), motorId, followers: followers.map(follower) });
// Up to format 5, a subsystem had its motors inside.
const oldFollower = (id, port, canBus) => ({ id, name: id.toUpperCase(), port, canBus, motorAlignment: "Aligned" });
const device = (id, deviceType, port, canBus) => ({ id, kind: "sensor", name: id.toUpperCase(), deviceType, port, canBus });

const textsOf = (problems) => problems.map(({ text }) => text);

test("conflicts cover motors, CAN sensors and DIO ports", () => {
    store.replaceAll([
        motor("arm", 1), motor("f", 2, "rio"), motor("g", 1, "canivore"), motor("lift", 1, ""),
        device("coder", "CANCODER", 2),
        device("coder2", "CANCODER", 2, "rio"),
        device("gyro", "PIGEON2", 1, "canivore"),
        device("gyro2", "PIGEON2", 2),
        device("beam", "DIO_DIGITAL_INPUT", 2),
        device("limit", "DIO_DIGITAL_INPUT", 2),
        device("free", "DIO_DIGITAL_INPUT", 1),
        device("camera", "VISION", 1),
    ]);
    assert.deepEqual(textsOf(conflicts()).sort(), [
        "Duplicate CAN ID 1 on rio: ARM, LIFT",
        "Duplicate CAN ID 2 on rio: CODER, CODER2",
        "Duplicate DIO port 2: BEAM, LIMIT",
    ]);
    store.update("lift", { port: 2 });
    assert.deepEqual(textsOf(conflicts()).sort(), [
        "Duplicate CAN ID 2 on rio: CODER, CODER2",
        "Duplicate CAN ID 2 on rio: F, LIFT",
        "Duplicate DIO port 2: BEAM, LIMIT",
    ]);
});

test("bus names are compared without spaces, and rio without case", () => {
    const buses = { a: " RIO ", b: "rio", c: undefined, d: " ", e: "canivore", f: "canivore ", g: "Canivore", h: "*" };
    store.replaceAll(Object.entries(buses).map(([id, bus]) => motor(id, 0, bus)));
    assert.deepEqual(textsOf(conflicts()), ["Duplicate CAN ID 0 on rio: A, B, C, D", "Duplicate CAN ID 0 on canivore: E, F"]);
    assert.equal(nextPort("Rio", false), 1);
    assert.equal(nextPort(" canivore", false), 1);
    assert.equal(store.get("a").canBus, " RIO ", "the stored name is kept");
});

test("followers on another bus than their leader are reported", () => {
    store.replaceAll([
        motor("a", 1), motor("f", 2, "RIO "), motor("g", 3, "canivore"), motor("h", 4), subsystem("arm", "a", ["f", "g", "h", "gone"]),
        motor("b", 1, "canivore"), motor("i", 2, "canivore"), motor("j", 3), subsystem("lift", "b", ["i", "j"]),
        subsystem("bare", undefined, ["g"]),
    ]);
    assert.deepEqual(textsOf(strayFollowers()), [
        "G is on canivore, but its leader A is on rio",
        "J is on rio, but its leader B is on canivore",
    ]);
    // "*" means any CANivore, so it can be the same bus as another name, but not rio.
    store.replaceAll([
        motor("any", 1, " * "), motor("f", 2, "canivore"), motor("g", 3, "*"), motor("h", 4, "Rio"), subsystem("arm", "any", ["f", "g", "h"]),
        motor("one", 1, "canivore"), motor("i", 2, "*"), subsystem("lift", "one", ["i"]),
        motor("home", 1), motor("j", 2, "*"), subsystem("wrist", "home", ["j"]),
    ]);
    assert.deepEqual(textsOf(strayFollowers()), [
        "H is on rio, but its leader ANY is on *",
        "J is on *, but its leader HOME is on rio",
    ]);
});

test("a motor that is chosen more than once is reported at its last place", () => {
    store.replaceAll([motor("a", 1), motor("b", 2), motor("c", 3), motor("d", 4),
        subsystem("arm", "a", ["b"]), subsystem("lift", "c", ["a", "c"])]);
    assert.deepEqual(sharedDevices(), [
        { text: "motor A is used 2 times: ARM, LIFT", entityId: "lift", path: ["a-follower", "motorId"] },
        { text: "motor C is used 2 times: LIFT", entityId: "lift", path: ["c-follower", "motorId"] },
    ]);
});

test("a subsystem without a motor is not finished", () => {
    const board = { nodes: [], arrows: [], notBlocks: [] };
    store.replaceAll([{ ...MAIN }, motor("a", 1), subsystem("arm", "a", [""]), subsystem("lift", "")]);
    assert.deepEqual(findUnfinished(() => board), [
        { text: "ARM: choose a motor for its follower", entityId: "arm", path: ["-follower", "motorId"] },
        { text: "LIFT: choose its motor", entityId: "lift", path: ["motorId"] },
    ]);
    assert.deepEqual(findProblems(), [], "what is missing is not wrong");
});

test("each problem says which field of which entity to open", () => {
    store.replaceAll([
        motor("a", 1), motor("f", 2, "rio"), motor("g", 3, "canivore"), motor("b", 2),
        subsystem("arm", "a", ["f", "g"]), subsystem("lift", "gone", ["old"]), { ...MAIN }, { ...MAIN, id: "other", name: "OTHER" },
        device("beam", "DIO_DIGITAL_INPUT", 4), device("limit", "DIO_DIGITAL_INPUT", 4),
        { id: "score", kind: "state", name: "SCORE", machineId: "main", assignments: { arm: "gone", old: "x" } },
        { id: "seen", kind: "trigger", name: "SCORE", machineId: "main", templateId: "beam_break", params: { sensorId: "gone" } },
    ]);
    assert.deepEqual(findProblems().map(({ text, entityId, path }) => [text, entityId, ...path]), [
        ["Duplicate CAN ID 2 on rio: F, B", "f", "port"],
        ["Duplicate DIO port 4: BEAM, LIMIT", "beam", "port"],
        ["G is on canivore, but its leader A is on rio", "g", "canBus"],
        ["subsystem LIFT uses a deleted motor", "lift", "motorId"],
        ["subsystem LIFT uses a deleted motor", "lift", "old-follower", "motorId"],
        ["state SCORE of MAIN uses a deleted substate of ARM", "score", "arm"],
        ["state SCORE of MAIN uses a deleted subsystem", "score", "old"],
        ["trigger SCORE of MAIN uses a deleted sensor", "seen", "sensorId"],
    ]);
    store.replaceAll([]);
    assert.deepEqual(findProblems(), []);
});

test("default names use the first free number", () => {
    assert.equal(store.freeName("SENSOR", []), "SENSOR 1");
    assert.equal(store.freeName("SENSOR", ["SENSOR 1", "SENSOR 3", "SENSOR 3"]), "SENSOR 2");
});

test("the next free port stays in range when every port is used", () => {
    const range = (count) => Array.from({ length: count }, (_, i) => i);
    store.replaceAll([
        ...range(63).map((i) => device(`can${i}`, "CANCODER", i)),
        ...range(26).map((i) => device(`dio${i}`, "DIO_DIGITAL_INPUT", i)),
    ]);
    assert.equal(nextPort("rio", false), 62);
    assert.equal(nextPort("rio", true), 25);
    assert.equal(nextPort("canivore", false), 0);
});

test("validation rejects invalid and missing addresses", () => {
    const load = (item) => parseProject(project([item]));
    const arm = { id: "m", kind: "subsystem", name: "ARM", port: 62 };
    load(arm);
    load(device("s", "CANCODER", 62));
    load(device("s", "DIO_DIGITAL_INPUT", 25));
    load({ ...arm, followers: [oldFollower("f", 62, "rio")] });
    for (const port of [63, 500, -1, 1.5, "1", null, undefined]) {
        assert.throws(() => load({ ...arm, port }), /address of ARM/);
        assert.throws(() => load(device("s", "CANCODER", port)), /address of S/);
        assert.throws(() => load({ ...arm, followers: [oldFollower("f", port, "rio")] }), /address of F/);
    }
    assert.throws(() => load(device("s", "DIO_DIGITAL_INPUT", 26)), /address of S/);
    assert.throws(() => load({ ...arm, canBus: 5 }), /address of ARM/);
});

const driveWith = (substate) => ({ id: "d", kind: "subsystem", name: "DRIVE", swerve: newSwerve(), substates: [{ id: "x", name: "GO", ...substate }] });
const armWith = (substate) => ({ id: "m", kind: "subsystem", name: "ARM", port: 0, substates: [{ id: "x", name: "UP", ...substate }] });

test("every template's defaults pass its own schema and load", () => {
    for (const [templates, wrap] of [[TRIGGER_TEMPLATES, (t) => ({ id: "t", kind: "trigger", name: "T", ...t })], [TALONFX_TEMPLATES, armWith], [SWERVE_TEMPLATES, driveWith]]) {
        for (const [templateId, template] of Object.entries(templates)) {
            for (const param of template.params) assert.ok(isParamValue(param, param[3]), `${templateId}.${param[0]}`);
            const item = wrap({ source: "template", templateId, params: defaultParams(template) });
            const [loaded] = itemsOf(item.swerve ? current([MAIN, item]) : project([item]));
            assert.deepEqual(loaded.substates, item.substates);
            assert.deepEqual(loaded.params, item.params);
        }
    }
});

test("validation checks parameters and settings against their limits", () => {
    const load = (templateId, params) => parseProject(project([armWith({ source: "template", templateId, params })]));
    const velocity = { setpoint: 5, enableFOC: true, feedforward: 0, slot: 2 };
    load("talonfx.velocity_voltage", velocity);
    assert.throws(() => load("talonfx.velocity_voltage", { ...velocity, slot: 3 }), /parameter slot of UP/);
    assert.throws(() => load("talonfx.velocity_voltage", { ...velocity, slot: 0.5 }), /parameter slot/);
    assert.throws(() => load("talonfx.velocity_voltage", { ...velocity, enableFOC: 1 }), /parameter enableFOC/);
    assert.throws(() => load("talonfx.velocity_voltage", { ...velocity, extra: 1 }), /unknown parameter extra/);
    assert.throws(() => load("talonfx.duty_cycle", { setpoint: 2, enableFOC: true }), /parameter setpoint/);
    assert.throws(() => load("constructor", {}), /template of UP/);
    assert.throws(() => parseProject(project([armWith({ source: "other" })])), /source of UP/);
    const config = (values) => parseProject(project([{ id: "m", kind: "subsystem", name: "ARM", port: 0, config: values }]));
    config({ "Slot0.kS": -128, "Slot0.kP": 1000 });
    assert.throws(() => config({ "Slot0.kV": -1 }), /config Slot0.kV of ARM/);
    assert.throws(() => config({ constructor: 1 }), /config/);
});

test("config values that the editor accepted before still load", () => {
    const RATIO = "Feedback.SensorToMechanismRatio";
    const load = (config) => parseProject(project([{ id: "m", kind: "subsystem", name: "ARM", port: 0, config }])).items.find((item) => item.kind === "motor").config;
    for (const zero of [0, -0]) assert.deepEqual(load({ [RATIO]: zero, "Slot0.kS": 0 }), { "Slot0.kS": 0 });
    assert.deepEqual(load({ [RATIO]: -0.5 }), { [RATIO]: -0.5 });
    for (const gain of ["kP", "kI", "kD", "kV", "kA"]) {
        const key = `Slot0.${gain}`;
        for (const value of [3.5e38, 1e300]) assert.deepEqual(load({ [key]: value }), { [key]: 3.4e38 });
        assert.deepEqual(load({ [key]: 2 }), { [key]: 2 });
        for (const value of [-1, "1e39", null]) assert.throws(() => load({ [key]: value }), /config Slot0/);
    }
    const tooLarge = project([{ id: "m", kind: "subsystem", name: "ARM", port: 0, config: { "Slot0.kP": 7 } }]).replace(":7}", ":1e999}");
    assert.throws(() => parseProject(tooLarge), /config Slot0.kP/, "infinity was never accepted");
    for (const [key, value] of [[RATIO, 1001], [RATIO, "0"], [RATIO, null], ["Slot0.kS", 3.5e38], ["MotionMagic.MotionMagicExpo_kV", 0], ["__proto__", 0]]) {
        assert.throws(() => load(Object.fromEntries([[key, value]])), /config/, `${key} ${value}`);
    }
    // The fields refuse what loading corrects.
    const limits = (group, name) => TALON_FX_CONFIG_SCHEMA[group].find(([key]) => key === name)[2];
    assert.equal(inRange(0, limits("Feedback", "SensorToMechanismRatio")), false);
    assert.equal(inRange(3.5e38, limits("Slot0", "kP")), false);
    assert.equal(inRange(3.4e38, limits("Slot0", "kP")), true);
});

test("items of one subsystem with the same name still load", () => {
    const arm = armWith({ source: "custom", symbol: "" });
    arm.substates.push({ ...arm.substates[0], id: "y" });
    arm.followers = [oldFollower("f", 1, "rio"), { ...oldFollower("g", 2, "rio"), name: "F" }];
    const items = itemsOf(project([arm]));
    assert.deepEqual(items[0].substates, arm.substates);
    assert.deepEqual(items.slice(1).map(({ name }) => name), ["ARM", "F", "F 2"], "motors have names of their own");
});

test("projects without a source field are upgraded once", () => {
    const old = [
        { ...armWith({ templateId: "talonfx.voltage", setpoint: 6 }) },
        { id: "a", kind: "trigger", name: "A", symbol: "isA" },
        { id: "b", kind: "trigger", name: "B", templateId: "timer_elapsed", params: { durationSec: 2 } },
    ];
    old[0].substates.push({ id: "y", name: "CODE", templateId: "custom", symbol: "run" }, { id: "z", name: "OFF", templateId: "talonfx.neutral", setpoint: 4 });
    const items = itemsOf(project(old));
    assert.deepEqual(items[0].substates, [
        { id: "x", name: "UP", source: "template", templateId: "talonfx.voltage", params: { setpoint: 6, enableFOC: true } },
        { id: "y", name: "CODE", source: "custom", symbol: "run" },
        { id: "z", name: "OFF", source: "template", templateId: "talonfx.neutral", params: {} },
    ]);
    assert.deepEqual(items.slice(1, 3).map((e) => e.source), ["custom", "template"]);
    const { items: loaded } = parseProject(project(old));
    assert.deepEqual(parseProject(current(loaded)).items, loaded);
});

test("switching templates keeps only parameters with the same meaning", () => {
    const t = SUBSTATE_TEMPLATES;
    const values = { setpoint: 5, enableFOC: false, feedforward: 1, slot: 2 };
    assert.deepEqual(defaultParams(t["talonfx.position_motion_magic"], t["talonfx.position_voltage"], values), values);
    assert.deepEqual(defaultParams(t["talonfx.position_torque_current_foc"], t["talonfx.position_voltage"], values),
        { setpoint: 5, feedforward: 0, slot: 2 });
    assert.deepEqual(defaultParams(t["talonfx.duty_cycle"], t["talonfx.voltage"], { setpoint: 12, enableFOC: false }),
        { setpoint: 0, enableFOC: false });
});

test("projects have a checked format and version", () => {
    const load = (fields) => parseProject(JSON.stringify({ ...fields, items: [], nodes: [], arrows: [], notBlocks: [] }));
    load({});
    for (const version of [2, 3]) load({ format: "monophonic-project", version });
    assert.throws(() => load({ format: "monophonic-project", version: 6 }), /no state machine/);
    assert.throws(() => load({ format: "monophonic-project", version: 7 }), /newer version/);
    assert.throws(() => load({ format: "monophonic-project", version: 1 }), /unknown format version/);
    assert.throws(() => load({ format: "monophonic-project" }), /unknown format version/);
    assert.throws(() => load({ format: "other", version: 2 }), /not a Monophonic project/);
    assert.throws(() => parseProject("{"), /not valid JSON/);
    assert.throws(() => parseProject("null"), /missing lists/);
});

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
const using = (templateId, setpoint, id = "x") => ({ id, name: id.toUpperCase(), source: "template", templateId, params: { setpoint } });

test("position setpoints become joint positions in every unit", () => {
    const pose = (unitBasis, setpoint, visualization) => poseOf({ unitBasis, visualization }, using("talonfx.position_motion_magic", setpoint));
    near(pose("m", 1.2).value, 1.2);
    near(pose("cm", 50).value, 0.5);
    near(pose("in", 10).value, 0.254);
    near(pose("deg", 90).value, Math.PI / 2);
    near(pose("rot", 0.25).value, Math.PI / 2);
    near(pose(undefined, 0.5).value, Math.PI);
    near(pose("deg", 90, { offset: -90 }).value, 0);
    near(pose("deg", 90, { scale: -1 }).value, -Math.PI / 2);
    near(pose("rot", 4, { motion: "linear", scale: 0.1, offset: 0.2 }).value, 0.6);
    near(pose("m", 2, { motion: "rotational", scale: 45 }).value, Math.PI / 2);
    assert.equal(pose("m", 9).value, 2);
    assert.match(pose("m", 9).text, /past the end/);
    assert.equal(pose("m", 1).text, "1 m");
});

test("substates without a position say so instead of guessing", () => {
    const flywheel = { unitBasis: "rot_rpm" };
    const spin = poseOf(flywheel, using("talonfx.velocity_voltage", 60));
    assert.equal(spin.type, "spin");
    near(spin.speed, 2 * Math.PI);
    assert.equal(poseOf({ unitBasis: "m" }, using("talonfx.velocity_voltage", 1)).type, "unknown");
    for (const id of ["neutral", "voltage", "duty_cycle", "torque_current_foc"]) {
        const pose = poseOf(flywheel, using(`talonfx.${id}`, 1));
        assert.equal(pose.type, "unknown");
        assert.equal(pose.speed, 0);
        assert.match(pose.text, /position unknown/);
    }
    assert.match(poseOf(flywheel, { source: "custom", symbol: "run" }).text, /Custom code/);
    assert.equal(poseOf(flywheel, undefined).text, "Unchanged");
});

test("a rest position past the end of the travel says so", () => {
    const rest = (offset, unitBasis = "m") => poseOf({ unitBasis, visualization: { offset } });
    assert.deepEqual([rest(2).text, rest(2).limited], ["Unchanged", false]);
    assert.deepEqual([rest(5).value, rest(5).limited], [2, true]);
    assert.equal(rest(5).text, "Unchanged, past the end of the placeholder's travel");
    assert.equal(rest(5000, "deg").limited, false, "a turning joint has no end");

    const lift = { id: "l", name: "LIFT", unitBasis: "m", visualization: { offset: 5, jointName: "elevator" } };
    const deleted = (model) => statePoses([lift], { l: "gone" }, model)[0].pose.text;
    assert.equal(deleted(), "Deleted substate, past the end of the placeholder's travel");
    assert.equal(deleted(robot(elevator)), "Deleted substate, past the joint's limit");
    assert.equal(deleted(robot(armJoint)), 'Part "elevator" is not in the robot model');
    const empty = (model) => poseOf(lift, undefined, undefined, model, "No substates yet").text;
    assert.equal(empty(), "No substates yet, past the end of the placeholder's travel");
    assert.equal(empty(robot(elevator)), "No substates yet, past the joint's limit");
    assert.equal(empty(robot(armJoint)), 'Part "elevator" is not in the robot model');
});

test("a target that is not finite is an unknown position", () => {
    const pose = (id, setpoint, visualization, unitBasis = "deg") => poseOf({ unitBasis, visualization }, id && using(`talonfx.${id}_voltage`, setpoint));
    for (const [id, setpoint, setup, unit] of [
        ["position", 1e200, { scale: 1e200 }], ["position", -1e200, { scale: 1e200 }, "m"], ["position", NaN],
        ["velocity", 1e200, { scale: 1e200 }], ["position", 1, { offset: 1e308 }, "rot"], [null, 0, { offset: 1e308 }, "rot"],
    ]) {
        const { type, value, speed, text } = pose(id, setpoint, setup, unit);
        assert.deepEqual([type, value, speed], ["unknown", 0, 0], text);
        assert.match(text, /, position unknown$/);
    }
});

test("a wheel drawn slower than its real speed says so", () => {
    const spin = (rpm, scale = 1) => poseOf({ unitBasis: "rot_rpm", visualization: { scale } }, using("talonfx.velocity_voltage", rpm));
    const most = MAX_SPIN * 60 / (2 * Math.PI);
    assert.equal(spin(60).text, "60 rpm");
    for (const rpm of [5000, -5000]) {
        assert.equal(spin(rpm).text, `${rpm} rpm, shown slower`);
        near(spin(rpm).speed, rpm * 2 * Math.PI / 60);
    }
    assert.doesNotMatch(spin(most - 1).text, /slower/);
    assert.match(spin(most + 1).text, /slower/);
    assert.doesNotMatch(spin(5000, 0.01).text, /slower/);
});

test("a state poses every subsystem", () => {
    const arm = { id: "a", name: "ARM", unitBasis: "deg", substates: [using("talonfx.position_voltage", 45, "up")] };
    const wheel = { id: "w", name: "WHEEL", unitBasis: "rot_rpm", substates: [using("talonfx.velocity_voltage", 100, "go")] };
    const lift = { id: "l", name: "LIFT", unitBasis: "m" };
    const poses = statePoses([arm, wheel, lift], { a: "up", w: "gone" });
    assert.deepEqual(poses.map((p) => p.pose.text), ["45 deg", "Deleted substate", "Unchanged"]);
    assert.deepEqual([arm, wheel, lift].map(shapeOf), ["arm", "wheel", "slide"]);
    assert.equal(jointOf(lift).axis, "y");
});

test("validation checks the 3D setup", () => {
    const load = (visualization) => parseProject(project([{ id: "m", kind: "subsystem", name: "ARM", port: 0, visualization }]));
    load(undefined);
    load({ motion: "linear", axis: "x", scale: -2, offset: 0.5 });
    assert.equal(load({ jointName: "not in any model" }).items[0].visualization.jointName, "not in any model");
    // Old files can say null. It is read as absent, because the rest of the app expects that.
    assert.equal(load(null).items[0].visualization, undefined);
    assert.equal(jointOf(load(null).items[0]).motion, "rotational");
    for (const bad of [false, 0, "", { motion: "wobble" }, { axis: "w" }, { scale: "2" }, { offset: null }, { jointName: "" }, { jointName: 3 }, { jointName: null }]) {
        assert.throws(() => load(bad), /3D setup of ARM/);
    }
});

const elevator = { name: "elevator", node: "Carriage", motion: "linear", axis: [0, 1, 0], limits: [0, 1.2] };
const armJoint = { name: "arm", node: "Arm", motion: "rotational", axis: [0, 0, 1], pivot: [0, 0.8, 0], limits: [-90, 90] };
const roller = { name: "roller", node: "Roller", motion: "rotational", axis: [2, 0, 0], pivot: [0, 0, 0] };
const modelFile = (joints, extra) => JSON.stringify({ format: "monophonic-robot-model", version: 1, joints, ...extra });
const robot = (...joints) => parseRobotModel(modelFile(joints));

test("robot models are read into meters, radians and unit axes", () => {
    const [lift, arm, wheel] = robot(elevator, { ...armJoint, color: "red" }, roller).joints;
    assert.deepEqual(lift, { ...elevator, pivot: [0, 0, 0] });
    assert.deepEqual([arm.name, arm.node, arm.motion, arm.pivot], ["arm", "Arm", "rotational", [0, 0.8, 0]]);
    near(arm.limits[0], -Math.PI / 2);
    near(arm.limits[1], Math.PI / 2);
    assert.deepEqual(wheel.axis, [1, 0, 0]);
    assert.equal(wheel.limits, null);
    for (const size of [5e-324, 1e-200, 1, 1e200, Number.MAX_VALUE]) {
        for (const n of robot({ ...armJoint, axis: [size, -size, size] }).joints[0].axis) near(Math.abs(n), Math.sqrt(1 / 3));
    }
    assert.deepEqual(robot({ ...elevator, pivot: [1, 2, 3], limits: [1, 1] }).joints[0].pivot, [1, 2, 3]);
});

test("unknown keys in a robot model are named, but do not refuse it", () => {
    assert.deepEqual(robot(elevator, armJoint, roller).unknownKeys, []);
    const { limits, ...arm } = armJoint;
    const model = parseRobotModel(modelFile([{ ...arm, limit: limits }, { ...elevator, Limits: [0, 1] }], { units: "mm" }));
    assert.deepEqual(model.unknownKeys, ['"units"', '"limit" in joint "arm"', '"Limits" in joint "elevator"']);
    assert.equal(model.joints[0].limits, null);
});

test("malformed robot models are refused with a clear message", () => {
    const refuse = (json, message) => assert.throws(() => parseRobotModel(json), (error) => {
        assert.equal(error.constructor, Error);
        assert.match(error.message, message);
        return true;
    });
    refuse("{", /not valid JSON/);
    for (const json of ["null", "5", "[]", "{}", modelFile([armJoint], { format: "monophonic-project" })]) refuse(json, /not a Monophonic robot model/);
    refuse(modelFile([armJoint], { version: 2 }), /newer version/);
    for (const version of [undefined, 0, "1", null, { toString: 1 }]) refuse(modelFile([armJoint], { version }), /unknown format version/);
    for (const joints of [undefined, null, [], {}, "arm"]) refuse(modelFile(joints), /joints must be a non-empty list/);
    for (const joint of [null, 3, "arm", []]) refuse(modelFile([elevator, joint]), /joint 2 must be an object/);
    for (const name of [undefined, "", 3]) refuse(modelFile([{ ...armJoint, name }]), /joint 1: name/);
    const bad = {
        node: [undefined, "", 3],
        motion: [undefined, "wobble", null],
        axis: [undefined, null, [0, 0, 0], [0, 1], [0, 1, "0"], [0, 1, null], "y"],
        pivot: [undefined, null, [0, 0], [0, 0, "1"]],
        limits: [null, [0], [1, 0], [0, null], [0, 1, 2], { min: 0, max: 1 }],
    };
    for (const [key, values] of Object.entries(bad)) {
        for (const value of values) refuse(modelFile([{ ...armJoint, [key]: value }]), new RegExp(`joint "arm": ${key}`));
    }
    refuse(modelFile([{ ...elevator, pivot: null }]), /joint "elevator": pivot/);
    refuse(modelFile([armJoint]).replace("[-90,90]", "[0,1e999]"), /joint "arm": limits/);
    refuse(modelFile([armJoint, { ...elevator, name: "arm" }]), /joint "arm": name .*already used/);
    refuse(modelFile([armJoint, { ...elevator, node: "Arm" }]), /joint "elevator": node .*already used/);
});

test("a linked joint takes its motion, axis and limits from the robot model", () => {
    const model = robot(elevator, armJoint, roller);
    const pose = (unitBasis, setpoint, visualization, type = "position") =>
        poseOf({ unitBasis, visualization }, using(`talonfx.${type}_voltage`, setpoint), undefined, model);
    const arm = { jointName: "arm", motion: "linear", axis: "x" };
    const lift = { jointName: "elevator" };

    const turned = pose("deg", 45, arm);
    assert.deepEqual([turned.type, turned.motion, turned.axis, turned.limited], ["position", "rotational", [0, 0, 1], false]);
    near(turned.value, Math.PI / 4);
    for (const [unit, setpoint, setup, limit] of [
        ["deg", 90, arm, Math.PI / 2], ["deg", -90, arm, -Math.PI / 2], ["rot", 0.25, arm, Math.PI / 2],
        ["rot_rpm", 25.6, { ...arm, scale: 0.01, offset: -0.006 }, Math.PI / 2],
        ["m", 1.2, lift, 1.2], ["cm", 120, lift, 1.2], ["in", 1.2 / 0.0254, lift, 1.2], ["rot", 12, { ...lift, scale: 0.1 }, 1.2],
        ["m", 0.3, { ...lift, offset: -0.3 }, 0],
    ]) {
        const at = pose(unit, setpoint, setup);
        near(at.value, limit);
        assert.equal(at.limited, false, at.text);
        assert.doesNotMatch(at.text, /limit/);
    }
    for (const [unit, setpoint, setup, limit] of [["deg", 90.1, arm, Math.PI / 2], ["deg", -100, arm, -Math.PI / 2], ["m", 1.201, lift, 1.2], ["m", -1, lift, 0]]) {
        const past = pose(unit, setpoint, setup);
        near(past.value, limit);
        assert.equal(past.limited, true);
        assert.match(past.text, /past the joint's limit/);
    }

    near(pose("rot", 4, { ...lift, scale: 0.1, offset: 0.2 }).value, 0.6);
    near(pose("m", 2, { ...arm, scale: 30 }).value, Math.PI / 3);
    near(pose("rot", 100, { jointName: "roller" }).value, 200 * Math.PI);
    const free = poseOf({ unitBasis: "m", visualization: lift }, using("talonfx.position_voltage", 9), undefined, robot({ ...elevator, limits: undefined }));
    assert.deepEqual([free.value, free.limited], [9, false], "the placeholder's travel does not apply");

    const rest = poseOf({ unitBasis: "m", visualization: { ...lift, offset: 5 } }, undefined, undefined, model);
    assert.deepEqual([rest.type, rest.text, rest.value, rest.limited], ["rest", "Unchanged, past the joint's limit", 1.2, true]);

    const spin = pose("rot_rpm", 60, { jointName: "roller" }, "velocity");
    assert.equal(spin.type, "spin");
    near(spin.speed, 2 * Math.PI);
    for (const [unit, setup, text] of [["rot_rpm", arm, "60 rpm"], ["m", lift, "60 m/s"]]) {
        const moving = pose(unit, 60, setup, "velocity");
        assert.deepEqual([moving.type, moving.speed, moving.text], ["unknown", 0, `${text}, position unknown`]);
    }
});

test("without a robot model, a joint name changes nothing", () => {
    const setup = { motion: "linear", axis: "x", scale: 2 };
    const make = (visualization) => ({ id: "a", name: "ARM", unitBasis: "m", visualization, substates: [using("talonfx.position_voltage", 9, "up")] });
    for (const model of [undefined, null]) {
        const linked = statePoses([make({ ...setup, jointName: "arm" })], { a: "up" }, model);
        assert.deepEqual(linked, statePoses([make(setup)], { a: "up" }));
        assert.equal(linked[0].joint, null);
        assert.match(linked[0].pose.text, /placeholder/);
    }
});

test("subsystems without a joint of their own are unlinked", () => {
    const model = robot(elevator, armJoint);
    const make = (id, jointName) => ({
        id, name: id.toUpperCase(), unitBasis: "deg", visualization: { jointName, offset: 1e308 },
        substates: [using("talonfx.velocity_voltage", 45, "go")],
    });
    const list = [make("a", "arm"), make("b", "arm"), make("c", "claw"), make("d"), { id: "e", name: "E" }, make("f", "elevator")];
    const poses = statePoses(list, { a: "go", b: "go", c: "gone", d: "go", f: "gone" }, model);
    assert.deepEqual(poses.map((p) => p.joint), ["arm", null, null, null, null, "elevator"]);
    assert.deepEqual(poses.map((p) => p.pose.text), ["45 deg/s, position unknown", 'Part "arm" is already used by A',
        'Part "claw" is not in the robot model', "Not linked to a part", "Not linked to a part", "Deleted substate, past the joint's limit"]);
    for (const { pose } of poses.slice(1, 5)) {
        assert.equal(pose.type, "unlinked");
        assert.ok(Number.isFinite(pose.value));
        assert.equal(pose.speed, 0);
    }
    assert.equal(poses[5].shape, "slide", "the model decides the motion");
});

// A .glb with no shapes in it, only parts.
function glbFile(contents) {
    let json = JSON.stringify({ asset: { version: "2.0" }, scenes: [{ nodes: [0] }], ...contents });
    json += " ".repeat(-new TextEncoder().encode(json).length & 3);
    const text = new TextEncoder().encode(json);
    const bytes = new Uint8Array(20 + text.length);
    const view = new DataView(bytes.buffer);
    [0x46546c67, 2, bytes.length, text.length, 0x4e4f534a].forEach((n, index) => view.setUint32(index * 4, n, true));
    bytes.set(text, 20);
    return bytes.buffer;
}

const positionOf = (loaded, name) => {
    loaded.root.updateMatrixWorld();
    return loaded.parts.get(name).node.matrixWorld.elements.slice(12, 15);
};
const nearPoint = (actual, expected) => expected.forEach((n, index) => near(actual[index], n));

test("parts move in the .glb's own coordinates, whatever their parents do", async () => {
    // The root is turned a quarter about Y, doubled and shifted.
    const nodes = [
        { name: "Robot", children: [1], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2], scale: [2, 2, 2], translation: [1, 0, 0] },
        { name: "Carriage", children: [2], translation: [0, 0.1, 0] },
        { name: "Arm", translation: [0, 0.3, 0.5] },
    ];
    const loaded = await loadRobot(glbFile({ nodes }), robot(elevator, armJoint).joints);
    nearPoint(positionOf(loaded, "elevator"), [1, 0.2, 0]);
    nearPoint(positionOf(loaded, "arm"), [2, 0.8, 0]);
    for (let n = 0; n < 1000; n++) placePart(loaded.parts.get("arm"), n);
    placePart(loaded.parts.get("arm"), Math.PI / 2);
    nearPoint(positionOf(loaded, "arm"), [0, 2.8, 0]);
    placePart(loaded.parts.get("elevator"), 0.5);
    nearPoint(positionOf(loaded, "elevator"), [1, 0.7, 0]);
    nearPoint(positionOf(loaded, "arm"), [0, 3.3, 0]);
    for (const part of loaded.parts.values()) placePart(part, 0);
    nearPoint(positionOf(loaded, "arm"), [2, 0.8, 0]);
    disposeRobot(loaded);
});

test("the space a model takes up includes joints attached to a moved part", () => {
    const root = new Group();
    const part = new Group();
    const attached = new Mesh(new BoxGeometry(2, 2, 2));
    attached.matrixAutoUpdate = false; // as loadRobot does for joints
    root.add(part);
    part.add(attached);
    near(boxOf(root).max.y, 1);
    part.position.y = 5;
    near(boxOf(root).max.y, 6);
});

test("the stored boxes follow chained joints, wherever the parts are", async () => {
    const shape = { meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ componentType: 5126, count: 2, type: "VEC3", min: [0, 0, 0], max: [1, 0, 0] }] };
    const nodes = [
        { name: "Robot", mesh: 0, children: [1], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2], scale: [2, 2, 2] },
        { name: "Bracket", children: [2], translation: [0, 1, 0] }, { name: "Shoulder", mesh: 0, children: [3] },
        { name: "Hand", children: [4], translation: [1, 0, 0] }, { name: "Elbow", mesh: 0 },
    ];
    // In the file's coordinates the arm lies along -Z, from (0, 2, 0).
    const joint = (name, z) => ({ name, node: name, motion: "rotational", axis: [1, 0, 0], pivot: [0, 2, z] });
    const loaded = await loadRobot(glbFile({ nodes, ...shape }), robot(joint("Elbow", -2), joint("Shoulder", 0)).joints);
    for (const [shoulder, elbow] of [[0, 0], [1, 0], [0.5, -2], [3, 3]]) {
        const values = new Map([["Shoulder", shoulder], ["Elbow", elbow]]);
        for (const [name, value] of values) placePart(loaded.parts.get(name), value);
        const { min, max } = boxOf(loaded.root);
        const stored = new Box3().setFromPoints(posedCorners(loaded, values));
        nearPoint([...stored.min.toArray(), ...stored.max.toArray()], [...min.toArray(), ...max.toArray()]);
    }
    disposeRobot(loaded);
});

test("lights in the .glb are left out, but not what is attached to them", async () => {
    const lit = { extensions: { KHR_lights_punctual: { light: 0 } } };
    const loaded = await loadRobot(glbFile({
        nodes: [{ name: "Lamp", children: [1, 2], ...lit }, { name: "Arm", translation: [1, 0, 0], ...lit }, { name: "Post" }],
        extensionsUsed: ["KHR_lights_punctual"], extensions: { KHR_lights_punctual: { lights: [{ type: "point", intensity: 54351 }] } },
    }), robot(armJoint).joints);
    const names = [];
    loaded.root.traverse((object) => {
        assert.ok(!object.isLight, `${object.name} is a light`);
        names.push(object.name);
    });
    assert.deepEqual(names.slice(1), ["Lamp", "Arm", "Post"]);
    nearPoint(positionOf(loaded, "arm"), [1, 0, 0]);
});

test("parts are found by their original names, in the displayed scene only", async () => {
    const nodes = [
        { name: "Robot", children: [1, 2] }, { name: "Arm [left].1", translation: [1, 0, 0] }, { name: "Arm_left1", translation: [2, 0, 0] },
        { name: "Arm [left].1", translation: [3, 0, 0] },
    ];
    const joints = robot({ ...armJoint, node: "Arm [left].1" }, { ...elevator, node: "Arm_left1" }).joints;
    // Scenes may share parts. The loader copies those for every scene but the first.
    for (const scenes of [[{ nodes: [0] }, { nodes: [3] }], [{ nodes: [3, 0] }, { nodes: [0] }], [{ nodes: [0] }, { nodes: [0] }]]) {
        const scene = scenes.findIndex((s) => s.nodes.length === 1 && s.nodes[0] === 0);
        const loaded = await loadRobot(glbFile({ nodes, scenes, scene }), joints);
        nearPoint(positionOf(loaded, "arm"), [1, 0, 0]);
        nearPoint(positionOf(loaded, "elevator"), [2, 0, 0]);
        assert.equal(loaded.root.getObjectById(loaded.parts.get("arm").node.id), loaded.parts.get("arm").node, "not the part on screen");
    }
    await assert.rejects(loadRobot(glbFile({ nodes, scenes: [{ nodes: [0, 3] }] }), joints), /Joint "arm".*2 parts named "Arm \[left\]\.1"/);
    await assert.rejects(loadRobot(glbFile({ nodes, scenes: [{ nodes: [2] }] }), joints), /Joint "arm".*no part named "Arm \[left\]\.1"/);
});

test("unusable .glb files are refused with a clear message", async () => {
    const nodes = [{ name: "Arm" }];
    const refuse = (glb, message) => assert.rejects(loadRobot(glb, robot(armJoint).joints), (error) => {
        assert.equal(error.constructor, Error);
        assert.match(error.message, message);
        return true;
    });
    await refuse(new ArrayBuffer(0), /not a \.glb/);
    await refuse(new TextEncoder().encode(JSON.stringify({ asset: { version: "2.0" }, nodes })).buffer, /not a \.glb/);
    await refuse(glbFile({ nodes }).slice(0, -4), /incomplete/);
    await refuse(glbFile({ nodes, scenes: [] }), /no scene/);
    await refuse(glbFile({ nodes, scenes: "x" }), /no scene/);
    await refuse(glbFile({ nodes: [{ name: "Arm", children: [0] }] }), /damaged/);
    await refuse(glbFile({ nodes: [{ name: "Arm", mesh: 4 }] }), /damaged/);
    for (const uri of ["robot.bin", "https://example.com/robot.bin", "//example.com/a", "", 3]) {
        await refuse(glbFile({ nodes, buffers: [{ byteLength: 4, uri }] }), /other files/);
        await refuse(glbFile({ nodes, images: [{ uri }] }), /other files/);
    }
    for (const name of ["KHR_draco_mesh_compression", "EXT_meshopt_compression", "KHR_meshopt_compression", "KHR_texture_basisu"]) {
        await refuse(glbFile({ nodes, extensionsUsed: [name] }), /compress/);
    }
    await loadRobot(glbFile({ nodes, buffers: [{ byteLength: 1, uri: "data:application/octet-stream;base64,AA==" }] }), robot(armJoint).joints);
});

test("unreadable saves are backed up before they are replaced", (t) => {
    const stored = new Map();
    let isFull = false;
    let refusal = "";
    globalThis.localStorage = {
        getItem: (key) => stored.get(key) ?? null,
        setItem(key, value) {
            if (refusal) throw new DOMException("", refusal);
            if (isFull && !stored.has(key)) throw new Error("full");
            stored.set(key, value);
        },
    };
    t.after(() => { delete globalThis.localStorage; });
    const damage = (text) => stored.set(STORAGE_KEY, text);
    const save = (...names) => writeProjects(new Map(names.map((name) => [name, { json: "{}" }])));

    for (const text of ["{cut", "[1]", "{cut", "null"]) {
        damage(text);
        assert.equal(readProjects().size, 0);
        assert.equal(save("a"), "");
    }
    assert.deepEqual([...stored.values()].slice(1), ["{cut", "[1]", "null"], "each text is kept once");

    damage("5");
    isFull = true;
    assert.match(save("a"), /^Not saved/);
    assert.equal(stored.get(STORAGE_KEY), "5", "nothing was replaced");

    damage("{}");
    assert.equal(save("__proto__", "constructor"), "");
    assert.deepEqual([...readProjects().keys()], ["__proto__", "constructor"]);

    refusal = "SecurityError";
    assert.equal(save("a"), "The browser refused to save.");
    for (refusal of ["QuotaExceededError", "NS_ERROR_DOM_QUOTA_REACHED"]) assert.equal(save("a"), STORAGE_FULL);
});

test("edits build on the entity as it is now, and skip what is gone", () => {
    store.replaceAll([motor("a", 0), { id: "sub", kind: "subsystem", name: "ARM", followers: [{ id: "f", motorId: "x" }, { id: "g", motorId: "y" }] }]);
    store.edit("a", ({ port }) => ({ port: port + 1 }));
    store.edit("a", ({ port }) => ({ port: port + 1 }));
    assert.equal(store.get("a").port, 2);
    store.editItem("sub", "followers", "f", (item) => ({ ...item, motorId: "z" }));
    store.editItem("sub", "followers", "g", () => null);
    assert.deepEqual(store.get("sub").followers, [{ id: "f", motorId: "z" }]);

    const before = JSON.stringify(store.list());
    store.editItem("sub", "followers", "g", (item) => ({ ...item, motorId: "z" }));
    store.editItem("sub", "substates", "x", () => null);
    store.edit("missing", () => assert.fail("called for a missing entity"));
    store.editItem("missing", "followers", "f", () => assert.fail("called for a missing entity"));
    assert.equal(JSON.stringify(store.list()), before);
});

test("the TalonFX config stores only what differs from the default", () => {
    const set = (config, values) => changeConfig(config, { ...config, ...values });
    assert.deepEqual(set(undefined, { "Slot0.kP": 3 }), { config: { "Slot0.kP": 3 } });
    assert.deepEqual(set({ "Slot0.kP": 3, "Slot0.kI": 1 }, { "Slot0.kP": 0 }), { config: { "Slot0.kI": 1 } });
    assert.deepEqual(set({ "Slot0.kP": 3 }, { "Slot0.kP": undefined }), { config: undefined });
    assert.deepEqual(changeConfig({ "Slot0.kP": 3 }, { "Slot0.kP": 3, "Slot0.GravityType": "Elevator_Static" }), {}, "a change without an effect");
    assert.deepEqual(changeConfig({ "Slot0.kP": 3, "Slot0.kI": 1 }, { "Slot0.kI": 1, "Slot0.kP": 3 }), {}, "another order");
    assert.deepEqual(changeConfig(undefined, {}), {});
    assert.deepEqual(changeConfig({}, {}), {});
});

// One project with every kind of entry, for the tables below. Each row changes a fresh copy.
const goodProject = () => ({
    format: "monophonic-project", version: 6,
    items: [
        { id: "idle", kind: "state", name: "IDLE", machineId: "main", assignments: { arm: "up" } },
        { id: "go", kind: "state", name: "DEFAULT", machineId: "main" },
        { id: "wait", kind: "trigger", name: "WAIT", machineId: "main", source: "template", templateId: "timer_elapsed", params: { durationSec: 1 } },
        { id: "code", kind: "trigger", name: "CODE", machineId: "main", source: "custom", symbol: "isReady", description: "notes" },
        {
            id: "arm", kind: "subsystem", name: "ARM", unitBasis: "deg", visualization: { scale: 2 },
            motorId: "arm-motor", followers: [{ id: "f", motorId: "f-motor", motorAlignment: "Opposed" }],
            substates: [{ id: "up", name: "UP", source: "template", templateId: "talonfx.voltage", params: { setpoint: 6, enableFOC: true } }],
        },
        { ...sensor },
        { id: "confirm", kind: "trigger", name: "CONFIRM", machineId: "main", source: "template", templateId: "decision", params: {} },
        { ...MAIN },
        { id: "arm-motor", kind: "motor", name: "ARM", port: 1, canBus: "rio", config: { "MotorOutput.NeutralMode": "Brake" }, model: "X60", color: "blue" },
        { id: "f-motor", kind: "motor", name: "F", port: 2, canBus: "rio", model: "X60", color: "orange" },
    ],
    nodes: ["idle", "go", "wait", "code"].map((itemId, i) => ({ id: `node-${i}`, itemId, position: [100 * i, 100], notSide: null })),
    arrows: [{ id: "arrow-1", startNodeId: "node-0", endNodeId: "node-2", waypoints: [[40, 60]] }],
    notBlocks: [{ id: "not-1", position: [20, 20], machineId: "main" }],
});
const [IDLE, GO, WAIT, CODE, ARM, BEAM, CONFIRM, MACHINE, MOTOR] = [0, 1, 2, 3, 4, 5, 6, 7, 8]; // GO is the default state
// The same project in an older format, with the motors inside their subsystem.
function olderProject(version) {
    const { items, ...others } = goodProject();
    const { motorId, ...arm } = items[ARM];
    items[ARM] = {
        ...arm, port: 1, canBus: "rio", config: { "MotorOutput.NeutralMode": "Brake" },
        followers: [{ id: "f", name: "F", port: 2, canBus: "rio", motorAlignment: "Opposed", inheritLeaderConfig: true, configOverrides: {} }],
    };
    return { ...others, version, items: items.slice(0, MOTOR) };
}
const parseChanged = (change) => {
    const graph = goodProject();
    return parseProject(JSON.stringify(change(graph) ?? graph));
};
// Fails with an engine error when it is turned into text.
const trap = { toString: 1, valueOf: 1 };

test("each small breakage of a good project is refused with its own message", () => {
    assert.deepEqual(parseProject(JSON.stringify(goodProject())).items, goodProject().items);
    const arrow = (fields) => (p) => { Object.assign(p.arrows[0], fields); };
    const item = (index, fields) => (p) => { Object.assign(p.items[index], fields); };
    const substate = (fields) => (p) => { Object.assign(p.items[ARM].substates[0], fields); };
    const rows = [
        ["Invalid project: missing lists", () => 5],
        ["Invalid project: missing lists", (p) => { delete p.arrows; }],
        ["It is not a Monophonic project.", (p) => { p.format = trap; }],
        ["It was made by a newer version of this editor (format 7).", (p) => { p.version = 7; }],
        ['Invalid project: unknown format version "2"', (p) => { p.version = "2"; }],
        ["Invalid project: unknown format version [2]", (p) => { p.version = [2]; }],
        ['Invalid project: unknown format version {"toString":1,"valueOf":1}', (p) => { p.version = trap; }],
        ["Invalid project: item", (p) => { p.items[IDLE] = null; }],
        ["Invalid project: item", item(IDLE, { name: "" })],
        ...["robot", "request", "decision"].map((kind) => ["Invalid project: item", item(IDLE, { kind })]),
        ["Invalid project: item", (p) => { delete p.items; }], // these nodes have no names
        ["Invalid project: object ID", (p) => { delete p.items; p.nodes = [null]; }],
        ["Invalid project: object ID", (p) => { p.nodes[0] = null; }],
        ["Invalid project: object ID", (p) => { p.arrows[0].id = 5; }],
        ["Invalid project: duplicate item ID", item(GO, { id: "idle" })],
        ["Invalid project: duplicate item ID", substate({ id: "f" })],
        ["Invalid project: duplicate object ID", (p) => { p.notBlocks[0].id = "node-0"; }],
        ["Invalid project: duplicate name", item(GO, { name: "IDLE" })],
        ["Invalid project: duplicate name", item(WAIT, { name: "CODE" })],
        ["Invalid project: two nodes for one item", (p) => { p.nodes[1].itemId = "idle"; }],
        ["Invalid project: node", (p) => { p.nodes[1].itemId = "arm"; }],
        ["Invalid project: node", (p) => { p.nodes[1].itemId = "missing"; }],
        ...[undefined, [0], [0, 0, 0], ["0", "0"], [null, 0]].map((position) =>
            ["Invalid project: node", (p) => { p.nodes[0].position = position; }]),
        ["Invalid project: NOT", (p) => { p.nodes[0].notSide = "left"; }],
        ["Invalid project: NOT", (p) => { p.nodes[2].notSide = "top"; }],
        ["Invalid project: NOT block", (p) => { p.notBlocks[0].position = [0]; }],
        ["Invalid project: arrow end", arrow({ endNodeId: "node-0" })],
        ["Invalid project: arrow end", arrow({ endNodeId: "node-9" })],
        ["Invalid project: arrow end", arrow({ startNodeId: undefined })],
        ["Invalid project: waypoint", arrow({ waypoints: null })],
        ["Invalid project: waypoint", arrow({ waypoints: [[0, "0"]] })],
        ["Invalid project: duplicate arrow", (p) => { p.arrows.push({ ...p.arrows[0], id: "arrow-2" }); }],
        ["Invalid project: assignments of IDLE", item(IDLE, { assignments: "arm" })],
        ["Invalid project: assignments of IDLE", item(IDLE, { assignments: { arm: 5 } })],
        ["Invalid project: assignments of IDLE", item(IDLE, { assignments: { arm: null } })],
        ["Invalid project: source of WAIT", item(WAIT, { source: "other" })],
        ["Invalid project: template of WAIT", item(WAIT, { templateId: ["timer_elapsed"] })],
        ["Invalid project: template of WAIT", item(WAIT, { templateId: trap })],
        ["Invalid project: parameter durationSec of WAIT", item(WAIT, { params: null })],
        ["Invalid project: CODE is custom but has a template", item(CODE, { templateId: "button" })],
        ["Invalid project: symbol of CODE", item(CODE, { symbol: 5 })],
        ["Invalid project: notes of CODE", item(CODE, { description: 5 })],
        ["Invalid project: lists", item(ARM, { substates: 5 })],
        ["Invalid project: lists", item(ARM, { followers: {} })],
        ["Invalid project: substate", item(ARM, { substates: [null] })],
        ["Invalid project: template of UP", substate({ templateId: ["talonfx.voltage"] })],
        ["Invalid project: template of UP", substate({ source: undefined, templateId: trap })],
        ["Invalid project: follower", item(ARM, { followers: [null] })],
        ["Invalid project: follower", item(ARM, { followers: [{ ...follower("f"), motorAlignment: "Sideways" }] })],
        ["Invalid project: follower", item(ARM, { followers: [{ ...follower("f"), motorAlignment: undefined }] })],
        ["Invalid project: follower", item(ARM, { followers: [follower()] })],
        ["Invalid project: motor of ARM", item(ARM, { motorId: 5 })],
        ["Invalid project: address of ARM", item(MOTOR, { port: 63 })],
        ["Invalid project: config MotorOutput.NeutralMode of ARM", item(MOTOR, { config: { "MotorOutput.NeutralMode": "Float" } })],
        ["Invalid project: config MotorOutput.NeutralMode of ARM", item(MOTOR, { config: { "MotorOutput.NeutralMode": ["Brake"] } })],
        ["Invalid project: 3D setup of ARM", item(ARM, { visualization: { axis: "w" } })],
        ["Invalid project: 3D setup of ARM", item(ARM, { visualization: "" })],
        ["Invalid project: address of BEAM", item(BEAM, { canBus: null })],
        ["Invalid project: node", (p) => { p.nodes[1].itemId = "beam"; }],
        ...[null, 5, ["beam"], trap, undefined].map((id) => ["Invalid project: parameter sensorId of CONFIRM",
            item(CONFIRM, { templateId: "beam_break", params: { sensorId: id, inverted: false } })]),
        ["Invalid project: no state machine", (p) => { p.items.splice(MACHINE, 1); }],
        ["Invalid project: state machine of DEFAULT", item(GO, { machineId: "arm" })],
        ["Invalid project: state machine of WAIT", item(WAIT, { machineId: undefined })],
        ...[5, "arm", [5]].map((notAwaited) => ["Invalid project: what IDLE waits for", item(IDLE, { notAwaited })]),
        ["Invalid project: NOT block", (p) => { delete p.notBlocks[0].machineId; }],
        ["Invalid project: arrow between two state machines", (p) => {
            p.items.push({ id: "other", kind: "machine", name: "OTHER" });
            p.items[WAIT].machineId = "other";
        }],
        ["Invalid project: unknown parameter decisionId of CONFIRM", item(CONFIRM, { params: { decisionId: "score" } })],
    ];
    for (const [message, change] of rows) assert.throws(() => parseChanged(change), { message }, `${message}: ${change}`);
});

test("oddities that do no harm load, and become something the editor can show", () => {
    const rows = [ // [item, field, value in the file, value after loading]
        ...["assignments", "params", "substates", "motorId", "followers", "config", "visualization"].flatMap((field) => [
            [MOTOR, field, null, undefined],
            [GO, field, null, undefined], [CODE, field, null, undefined], [BEAM, field, null, undefined], [ARM, field, null, undefined]]),
        // Fields of another kind.
        [GO, "params", { sensorId: "gone" }, undefined], [GO, "substates", 5, undefined], [CODE, "substates", [null], undefined],
        [CODE, "assignments", { arm: 5 }, undefined], [BEAM, "config", { x: 1 }, undefined], [ARM, "params", 5, undefined],
        [GO, "templateId", trap, trap], // read by the check for unfit sensors
        // The first draft stored "" for "Unchanged".
        [IDLE, "assignments", { arm: "" }, {}], [IDLE, "assignments", { arm: "up", gone: "" }, { arm: "up" }],
        ...["furlong", "constructor", "__proto__", "", null, 5, ["deg"], trap].map((unit) => [ARM, "unitBasis", unit, "rot"]),
        ...UNIT_BASES.map((unit) => [ARM, "unitBasis", unit, unit]), [ARM, "unitBasis", undefined, undefined],
        ...["text", true, 7, [], [1]].map((value) => [ARM, "visualization", value, undefined]),
        [ARM, "visualization", {}, {}],
        [BEAM, "params", 5, undefined], [BEAM, "substates", [null], undefined], [BEAM, "assignments", 5, undefined],
    ];
    for (const [index, field, value, expected] of rows) {
        const { items } = parseChanged((p) => { p.items[index][field] = value; });
        assert.deepEqual(items[index][field], expected, `${field} of ${items[index].name}: ${JSON.stringify(value)}`);
        assert.deepEqual(parseProject(JSON.stringify({ ...goodProject(), items })).items, items, "loading it again changes nothing");
        store.replaceAll(items);
        for (const item of items) missingReferences(store.get(item.id), store.get);
        statePoses(store.list("subsystem"), store.get("idle").assignments);
    }
    assert.deepEqual(UNIT_BASES, ["m", "cm", "in", "rot", "rot_rpm", "deg"]);
    const neutral = { id: "up", name: "UP", source: "template", templateId: "talonfx.neutral" };
    const { items } = parseChanged((p) => { p.items[ARM].substates = [{ ...neutral, params: null }]; });
    assert.deepEqual(items[ARM].substates, [neutral]);
});

test("projects without decisions load and save unchanged", () => {
    const good = goodProject();
    good.items.splice(CONFIRM, 1);
    store.replaceAll(parseProject(JSON.stringify(good)).items);
    const saved = JSON.stringify(store.list());
    const withType = (item) => (["state", "trigger"].includes(item.kind) ? { ...item, type: item.kind } : item);
    assert.equal(saved, JSON.stringify(good.items.map(withType)));
    store.replaceAll(parseProject(JSON.stringify({ ...good, items: JSON.parse(saved) })).items);
    assert.equal(JSON.stringify(store.list()), saved);
});

test("motors of older projects become items of their own", () => {
    for (const version of [4, 5]) assert.deepEqual(parseProject(JSON.stringify(olderProject(version))).items, goodProject().items);

    const load = (change) => {
        const old = olderProject(5);
        change(old.items[ARM], old.items);
        return parseProject(JSON.stringify(old)).items;
    };
    const lift = { id: "lift", kind: "subsystem", name: "LIFT", port: 3, followers: [oldFollower("g", 4), { ...oldFollower("arm-motor", 5), name: "LIFT" }] };
    const items = load((arm, all) => all.push(lift));
    assert.deepEqual(items.filter(({ kind }) => kind === "motor").map(({ id, name, port }) => [id, name, port]), [
        ["arm-motor-2", "ARM", 1], ["f-motor", "F", 2], ["lift-motor", "LIFT", 3], ["g-motor", "G", 4], ["arm-motor-motor", "LIFT 2", 5],
    ], "each has an ID and a name that nothing else has");
    assert.equal(items[ARM].motorId, "arm-motor-2");

    assert.deepEqual(load((arm) => { arm.followers = null; })[ARM].followers, []);
    for (const [message, followers] of [["lists", {}], ["follower", [null]], ["follower", [{ id: "g" }]], ["address of G", [oldFollower("g", 63)]]]) {
        assert.throws(() => load((arm) => { arm.followers = followers; }), { message: `Invalid project: ${message}` });
    }
});

test("absurdly deep nesting is refused with a clear message", () => {
    const nested = (depth) => {
        const json = JSON.stringify(parseChanged((p) => { p.items[GO].extra = "HERE"; }));
        return json.replace('"HERE"', "[".repeat(depth) + "]".repeat(depth));
    };
    parseProject(nested(50));
    for (const depth of [200, 5000, 200000]) {
        assert.throws(() => parseProject(nested(depth)), { message: "Invalid project: it is nested too deeply" });
    }
});

const robotStates = ["idle", "ready", "score", "climb"];
const nested = ({ more = [] } = {}) => {
    const state = (id, machineId, assignments = {}) => ({ id, kind: "state", name: id.toUpperCase(), machineId, assignments });
    store.replaceAll([
        ...["auto", "teleop", "robot"].map((id) => ({ id, kind: "machine", name: id.toUpperCase() })),
        { id: "arm", kind: "subsystem", name: "ARM", port: 1, substates: [{ id: "up", name: "UP" }] },
        ...["idle", "ready", "score"].map((id) => state(id, "robot", { arm: "up" })),
        state("place", "auto", { robot: "score" }), state("drive", "teleop", { robot: "idle" }), ...more,
    ]);
    return { state, problems: () => findProblems().map(({ text }) => text) };
};

test("older projects become the state machine MAIN", () => {
    const old = olderProject(3);
    old.items = old.items.slice(0, MACHINE).map(({ machineId, ...item }) => item);
    delete old.notBlocks[0].machineId;
    const strip = ({ nodes, ...others }) => ({ ...others, nodes: nodes.map(({ type, ...node }) => node) });
    assert.deepEqual(strip({ ...parseProject(JSON.stringify(old)), version: 6 }), goodProject());
    old.items[CONFIRM].id = "main";
    assert.equal(parseProject(JSON.stringify(old)).items[MACHINE].id, "main-2");
});

test("each state machine has its own names for states and triggers", () => {
    const items = ["a", "b"].flatMap((id) => [{ id, kind: "machine", name: id }, { id: `${id}1`, kind: "state", name: "IDLE", machineId: id }]);
    store.replaceAll(parseProject(current(items)).items);
    assert.throws(() => store.add("state", { name: "IDLE", machineId: "a" }), /Name taken/);
    items[3].machineId = "a";
    assert.throws(() => parseProject(current(items)), /duplicate name/);
});

test("a state of a lower machine is chosen like a substate", () => {
    const { problems } = nested();
    assert.deepEqual(problems(), []);
    assert.deepEqual(allAssignments(store.get("place")), { arm: "up" }, "followed down to the subsystem");
    assert.deepEqual(copiedAssignments({}, { assignments: { robot: "score" } }, store.get), { assignments: { robot: "score" } });
    const offered = (id) => offeredTo(store.get(id)).map((entity) => entity.id);
    assert.deepEqual(offered("teleop"), ["robot"], "the arm belongs to the robot, and the auto machine is not free");
    assert.deepEqual(offered("robot"), ["arm"], "nothing from above");
    store.remove("score");
    assert.deepEqual(problems(), ["state PLACE of AUTO uses a deleted state of ROBOT"]);
});

test("the machine tree has each machine once, with a line from each of those that share it", () => {
    const { state } = nested();
    // Such as "TELEOP(ROBOT[ARM])". A * marks a machine that contains itself.
    const textOf = ({ machine, subsystems, below, isRepeated }) => {
        const [runs, lower] = [subsystems.map(({ name }) => name), below.map(textOf)];
        return `${machine.name}${isRepeated ? "*" : ""}${runs.length ? `[${runs}]` : ""}${lower.length ? `(${lower})` : ""}`;
    };
    const tree = () => machineTree().roots.map(textOf);
    const lines = () => machineTree().shared.map(({ machine, userIds }) => `${userIds} > ${machine.id}`);
    assert.deepEqual(tree(), ["AUTO", "TELEOP", "ROBOT[ARM]"]);
    assert.deepEqual(lines(), ["auto,teleop > robot"]);
    store.add("machine", { id: "lift", name: "LIFT" });
    assert.deepEqual(tree(), ["AUTO", "TELEOP", "ROBOT[ARM]", "LIFT"], "a new machine is on top");
    assert.deepEqual(["auto", "robot", "lift"].map((id) => isUnlinked(store.get(id))), [false, false, true]);
    store.add("state", state("high", "lift"));
    store.update("ready", { assignments: { lift: "high" } });
    assert.deepEqual(tree(), ["AUTO", "TELEOP", "ROBOT[ARM](LIFT)"], "what is below a shared machine is shown once");
    store.update("drive", { assignments: { lift: "high" } });
    assert.deepEqual(tree(), ["AUTO(ROBOT[ARM])", "TELEOP", "LIFT"]);
    assert.deepEqual(lines(), ["teleop,auto > lift"], "a line starts at the machine on top");
    store.update("drive", { assignments: {} });
    store.update("high", { assignments: { robot: "idle" } });
    store.update("place", { assignments: {} });
    assert.deepEqual(tree(), ["ROBOT[ARM](LIFT(ROBOT*[ARM]))", "AUTO", "TELEOP"], "machines in a circle are left out, or never end");
    store.update("place", { assignments: { robot: "score" } });
    assert.deepEqual([tree(), lines()], [["AUTO", "ROBOT[ARM](LIFT)", "TELEOP"], ["auto > robot"]]);
});

test("a copy of a machine has its own states, triggers and board, and chooses the same", () => {
    nested();
    store.update("arm", { substates: [{ id: "up", name: "UP", source: "custom" }] });
    boards.replaceAll(boards.emptyBoard());
    store.update("drive", { notAwaited: ["robot"] });
    store.add("state", { id: "start", name: "DEFAULT", machineId: "teleop" });
    const trigger = store.add("trigger", { name: "THERE", machineId: "teleop", source: "template", templateId: "arrived", params: { machineId: "robot" } });
    const nodes = ["start", trigger.id, trigger.id].map((itemId, i) => boards.add("nodes", { itemId, position: [20, 100 * i], notSide: i ? "left" : null }));
    boards.add("arrows", { startNodeId: nodes[0].id, endNodeId: nodes[2].id, waypoints: [[40, 60]] });
    boards.add("notBlocks", { position: [300, 20], machineId: "teleop" });

    // Everything about a machine, with names in place of its own IDs.
    const contents = (id) => {
        const own = store.list("state", "trigger").filter(({ machineId }) => machineId === id);
        const board = boards.boardOf(id);
        const place = (nodeId) => board.nodes.findIndex((node) => node.id === nodeId);
        return {
            items: own.map(({ id: _, machineId, ...item }) => item),
            nodes: board.nodes.map(({ itemId, position, notSide }) => [store.get(itemId).name, position, notSide]),
            arrows: board.arrows.map(({ startNodeId, endNodeId, waypoints }) => [place(startNodeId), place(endNodeId), waypoints]),
            notBlocks: board.notBlocks.map(({ position }) => position),
        };
    };
    const before = contents("teleop");
    const copy = duplicateMachine("teleop");
    assert.equal(copy.name, "TELEOP 2");
    assert.deepEqual(contents(copy.id), before);
    assert.deepEqual(contents("teleop"), before, "the original changed");
    assert.equal(before.arrows[0][1], 2, "the arrow leads to the wrong copy of the trigger");
    assert.deepEqual([whyNotShared(copy), findProblems()], ["", []], "machines on top can share");
    assert.equal(duplicateMachine("teleop").name, "TELEOP 3");
    assert.match(whyNotShared(duplicateMachine("robot")), /^ROBOT 2 and ROBOT both run ARM,/);
    parseProject(serializeGraph());
});

test("the path to the open machine goes through the one that the user came from", () => {
    const { state } = nested();
    store.add("machine", { id: "lift", name: "LIFT" });
    store.add("state", state("high", "lift"));
    store.update("ready", { assignments: { lift: "high" } });
    const pathAfter = (...opened) => {
        setOpenMachine(...opened);
        return pathToOpen().map(({ name }) => name).join(" > ");
    };
    assert.equal(pathAfter("lift"), "AUTO > ROBOT > LIFT", "the first one, if none was open");
    assert.equal(pathAfter("teleop"), "TELEOP");
    assert.equal(pathAfter("lift"), "TELEOP > ROBOT > LIFT");
    assert.equal(pathAfter("robot", ["auto"]), "AUTO > ROBOT");
    store.update("high", { assignments: { robot: "idle" } });
    assert.equal(pathAfter("robot").split(" > ").at(-1), "ROBOT", "machines in a circle never end");
    setOpenMachine(null);
});

test("a new machine cannot be above one that another machine runs at the same time", () => {
    const { state } = nested();
    store.add("machine", { id: "lift", name: "LIFT" });
    store.add("state", state("high", "lift"));
    store.update("ready", { assignments: { lift: "high" } });
    const why = (id) => whyNotAbove(store.get(id));
    assert.equal(why("robot"), "", "machines on top can share");
    assert.equal(why("lift"), "LIFT is already below ROBOT, and only machines on top can share one.");
    assert.equal(why("auto"), "AUTO shares what it runs with TELEOP, so both must stay on top.");
    store.update("place", { assignments: {} });
    assert.equal(why("teleop"), "", "it shares nothing now");
});

// The default state of a project with these states and nodes: [ID, name, position].
function defaultStateOf(states, nodes, machine = {}) {
    const items = [{ ...MAIN, ...machine }, ...states.map(([id, name]) => ({ id, kind: "state", name, machineId: "main" }))];
    const text = current(items, { nodes: nodes.map(([itemId, x, y]) => ({ id: `node-${itemId}`, itemId, position: [x, y], notSide: null })) });
    const project = parseProject(text);
    assert.deepEqual(parseProject(JSON.stringify(project)).items, project.items, "loading it again changes nothing");
    assert.ok(!("defaultStateId" in project.items.find(({ id }) => id === "main")));
    const found = project.items.filter(({ name }) => name === "DEFAULT");
    const places = project.nodes.filter(({ itemId }) => itemId === found[0].id);
    assert.deepEqual([found.length, places.length], [1, 1]);
    return [found[0].id, places[0].position, project.items.length];
}

test("each state machine has one state DEFAULT on its board", () => {
    assert.deepEqual(defaultStateOf([], []), ["main-default", [20, 20], 2], "a new one");
    assert.deepEqual(defaultStateOf([["a", "DEFAULT"], ["b", "OFF"]], [["a", 500, 500]], { defaultStateId: "b" }), ["a", [500, 500], 3], "by its name");
    assert.deepEqual(defaultStateOf([["a", "IDLE"], ["b", "RUN"]], [["a", 500, 500]], { defaultStateId: "a" }), ["a", [500, 500], 3], "the chosen one gets the name");
    assert.deepEqual(defaultStateOf([["a", "IDLE"]], [["a", 1e300, -1e300]])[0], "main-default", "a node far off the board");
    for (const defaultStateId of ["gone", 5, null]) {
        const [id, [x, y]] = defaultStateOf([["a", "IDLE"]], [["a", 1500, 1500]], { defaultStateId });
        assert.equal(id, "main-default");
        assert.ok(Math.hypot(x - 1500, y - 1500) < 300 && (Math.abs(x - 1500) >= 120 || Math.abs(y - 1500) >= 60), `at ${x}, ${y}`);
    }
});

test("machines that run at the same time cannot share a subsystem", () => {
    const { problems } = nested();
    store.update("drive", { assignments: { robot: "idle", arm: "up" } });
    assert.deepEqual(problems(), ["ARM is used by several state machines at once: TELEOP, ROBOT"]);
    store.update("drive", { assignments: { robot: "idle" } });
    assert.deepEqual(problems(), [], "AUTO and TELEOP share ROBOT, but only one of them runs at a time");
});

test("a state machine that contains itself is reported and does no harm", () => {
    const { problems } = nested();
    store.update("idle", { assignments: { teleop: "drive" } });
    assert.deepEqual(problems(), ["state machine TELEOP contains itself", "state machine ROBOT contains itself"]);
    assert.deepEqual(allAssignments(store.get("drive")), {});
    offeredTo(store.get("auto"));
});

test("the oldest drafts keep the names, symbols and notes stored on their nodes", () => {
    const node = (id, type, fields) => ({ id: `node-${id}`, itemId: id, type, position: [0, 0], notSide: null, ...fields });
    const items = itemsOf(JSON.stringify({ arrows: [], notBlocks: [], nodes: [
        node("a", "state", { name: "IDLE" }), node("b", "trigger", { name: "SEEN", symbol: "isSeen", description: "By the camera" })] }));
    const [state, trigger] = JSON.parse(JSON.stringify(items));
    assert.deepEqual(state, { id: "a", kind: "state", name: "IDLE" });
    assert.deepEqual(trigger, { id: "b", kind: "trigger", name: "SEEN", source: "custom", symbol: "isSeen", description: "By the camera" });
});

// Organizing: nodes are 4 squares wide, states have capital letters, and every arrow is written as "from>to".
const BOARD = [160, 195];
const boardNode = (id) => ({ id, kind: id === id.toUpperCase() ? "state" : "trigger", width: 4, left: 2, right: 2 });
const organized = (ids, arrows = "", size = BOARD) => planLayout(ids.split(" ").map(boardNode),
    arrows.split(" ").filter(Boolean).map((id) => ({ id, from: id.split(">")[0], to: id.split(">")[1] })), "A", size);

test("organizing leads a path straight down with 2 free squares between the nodes", () => {
    const { positions, waypoints } = organized("B x A y C", "A>x x>B B>y y>C");
    const [left, top] = positions.get("A");
    assert.deepEqual(["A", "x", "B", "y", "C"].map((id) => positions.get(id)), [0, 5, 10, 15, 20].map((down) => [left, top + down]));
    assert.ok([...waypoints.values()].every((points) => points.length === 0));
});

test("organizing puts parallel paths side by side, and leads the way back around them", () => {
    const { positions, waypoints } = organized("A x y B C z", "A>x A>y x>B y>C B>z z>A");
    const [x, y, b, c] = ["x", "y", "B", "C"].map((id) => positions.get(id));
    assert.equal(y[1], x[1]);
    assert.equal(Math.abs(y[0] - x[0]), 4 + 2);
    assert.deepEqual([b[0], c[0]], [x[0], y[0]]);
    const [below, above] = waypoints.get("z>A");
    assert.equal(below[0], above[0], "the way back is vertical");
    assert.ok([...positions.values()].every(([left]) => below[0] < left || below[0] > left + 4), "the way back runs through a node");
});

test("organizing leads straight down also from state to state", () => {
    const { positions, waypoints } = organized("A B C", "A>B B>C C>A");
    const [a, b, c] = ["A", "B", "C"].map((id) => positions.get(id));
    assert.ok(a[0] === b[0] && b[0] === c[0] && a[1] < b[1] && b[1] < c[1], "the states are not below each other");
    assert.deepEqual([waypoints.get("A>B"), waypoints.get("B>C")], [[], []]);
    assert.ok(waypoints.get("C>A").length, "the way back crosses the other states");
});

test("organizing gives every node a place of its own", () => {
    const ids = "A x y z B C D w v E F u G t";
    const { positions } = organized(ids, "A>x x>y y>B A>z z>B B>w w>C w>D C>v D>v v>A E>u u>F F>u");
    const places = [...positions.values()];
    assert.equal(places.length, ids.split(" ").length);
    places.forEach(([left, top], i) => places.slice(0, i).forEach(([otherLeft, otherTop]) =>
        assert.ok(Math.abs(left - otherLeft) >= 6 || Math.abs(top - otherTop) >= 5, "two nodes are too close")));
});

test("organizing stays on the board", () => {
    const ids = Array.from({ length: 60 }, (_, i) => (i ? (i % 2 ? `t${i}` : `S${i}`) : "A"));
    const plan = organized(ids.join(" "), ids.slice(1).map((id, i) => `${ids[i]}>${id}`).join(" "));
    assert.ok(plan.width <= BOARD[0] && plan.height <= BOARD[1], `it takes ${plan.width} by ${plan.height} squares`);
    assert.equal(organized("A x B", "A>x x>B", [5, 5]), null);
});

// The unfinished things of one state machine with these entities. A path is written as "A>x x>B", by name, and each
// name is on the board once.
function unfinished(states, triggers, path, notBlocks = []) {
    store.replaceAll([MAIN]);
    for (const name of states) store.add("state", { id: name, name, machineId: "main" });
    for (const [name, fields] of Object.entries(triggers)) store.add("trigger", { id: name, name, machineId: "main", ...fields });
    const nodes = [...states, ...Object.keys(triggers)].map((name) => ({ id: `node ${name}`, itemId: name }));
    const arrows = path.split(" ").filter(Boolean).map((arrow) => arrow.split(">"))
        .map(([from, to]) => ({ startNodeId: `node ${from}`, endNodeId: `node ${to}` }));
    return findUnfinished(() => ({ nodes, arrows, notBlocks })).map(({ text }) => text);
}
const timer = presetFields("timer_elapsed");

test("a finished loop has nothing left to do, and neither does a single state", () => {
    assert.deepEqual(unfinished(["DEFAULT", "RUN"], { go: timer, done: timer }, "DEFAULT>go go>RUN RUN>done done>DEFAULT"), []);
    assert.deepEqual(unfinished(["DEFAULT"], {}, ""), []);
});

test("missing settings are named", () => {
    const { params, ...button } = presetFields("button");
    const color = presetFields("color_seen");
    const misspelt = { ...button, params: { ...params, buttonName: "leftBumpr" } };
    const texts = unfinished(["DEFAULT"], { seen: presetFields("beam_break"), at: presetFields("at_setpoint"), go: { ...button, params }, bad: misspelt, odd: { ...color, params: { ...color.params, sensorId: "s", color: "beige" } }, own: { source: "custom", symbol: "" } },
        "DEFAULT>seen seen>at at>go go>bad bad>odd odd>own own>DEFAULT");
    assert.deepEqual(texts, ["seen: choose a sensor", "at: choose a subsystem", 'bad: "leftBumpr" is not a button', 'odd: "beige" is not a color', "own: enter its symbol"]);
});

test("loose ends are named once, at the place where something is missing", () => {
    assert.deepEqual(unfinished(["DEFAULT", "RUN"], { go: timer }, "DEFAULT>go"), ["RUN is not connected yet", "go leads nowhere yet"]);
    assert.deepEqual(unfinished(["DEFAULT", "A", "B"], { go: timer, x: timer, y: timer }, "DEFAULT>go go>DEFAULT A>x x>B B>y y>DEFAULT"), ["A has no way in yet"]);
    assert.deepEqual(unfinished(["DEFAULT", "A", "B"], { go: timer, x: timer, y: timer }, "DEFAULT>go go>DEFAULT A>x x>B B>y y>A"), ["A cannot be reached from DEFAULT"]);
    assert.deepEqual(unfinished(["DEFAULT", "RUN"], { go: timer }, "DEFAULT>go go>RUN RUN>go", [{ id: "not" }]), ["A NOT block is not on a trigger"]);
});

test("each motor gets a color of its own while there are enough", () => {
    const motor = (n, others) => ({ id: `m${n}`, kind: "motor", name: `M${n}`, port: n, ...others });
    const load = (...motors) => parseProject(current([MAIN, ...motors])).items.filter(({ kind }) => kind === "motor");

    const old = load(...MOTOR_COLORS.map((_, n) => motor(n)), motor(8));
    assert.deepEqual(old.map(({ color }) => color), [...MOTOR_COLORS, MOTOR_COLORS[0]]);
    assert.ok(old.every(({ model }) => model === "X60"));

    const mixed = load(motor(0), motor(1, { color: MOTOR_COLORS[0], model: "X44" }));
    assert.deepEqual(mixed.map(({ color, model }) => [color, model]), [[MOTOR_COLORS[1], "X60"], [MOTOR_COLORS[0], "X44"]]);

    store.replaceAll(mixed);
    assert.deepEqual(newMotorLook(), { color: MOTOR_COLORS[2], model: "X44" });
    store.remove("m1");
    assert.equal(store.get("m0").color, MOTOR_COLORS[1], "deleting a motor recolors another one");
    assert.equal(newMotorLook().color, MOTOR_COLORS[0], "a free color is not used again");

    for (const wrong of [{ color: "beige" }, { model: "X99" }, { model: "toString" }]) assert.throws(() => load(motor(0, wrong)), /Invalid project/);
});

const TUNER_FILE = readFileSync(new URL("TunerConstants.java", import.meta.url), "utf8");

test("a drive keeps the field of a season or an own one, and nothing else", () => {
    const withField = (field) => {
        const drive = driveWith({ source: "template", templateId: "swerve.idle", params: {} });
        return current([MAIN, { ...drive, swerve: { ...drive.swerve, field } }]);
    };
    const own = { id: "f", name: "Shop", length: 9, width: 4 };
    for (const field of [{ season: 2024 }, own]) assert.deepEqual(itemsOf(withField(field))[0].swerve.field, field);
    for (const field of [null, {}, { season: 1999 }, { season: "2024" }, { ...own, width: 0 }, { ...own, name: "" }]) {
        assert.throws(() => parseProject(withField(field)), /field of DRIVE/, JSON.stringify(field));
    }
});

test("a drive saved before the Java export gets the new settings", () => {
    const names = MOTION_SETTINGS.map(([key]) => key);
    const { startsHere, ...path } = defaultParams(SWERVE_TEMPLATES["swerve.follow_path"]);
    const old = driveWith({ source: "template", templateId: "swerve.follow_path", params: { ...path, pathName: "Reef" } });
    const params = Object.fromEntries(Object.entries(old.swerve.params).filter(([key]) => !names.includes(key)));
    const [loaded] = itemsOf(current([MAIN, { ...old, swerve: { ...old.swerve, params: { ...params, speedAt12Volts: 5 } } }]));
    assert.deepEqual(loaded.substates[0].params, { ...path, pathName: "Reef", startsHere: false });
    assert.deepEqual(loaded.swerve.params, { ...newSwerve().params, speedAt12Volts: 5 });

    // The limits of its substates are now those of the drive.
    const driving = { source: "template", templateId: "swerve.drive", params: { controllerPort: 1, fieldCentric: false, speed: 0.5, turnRate: 1.5, deadband: 0.1 } };
    const [faster] = itemsOf(current([MAIN, { ...driveWith(driving), swerve: { ...old.swerve, params } }]));
    assert.deepEqual(faster.substates[0].params, { controllerPort: 1, fieldCentric: false, speed: 0.5 });
    assert.equal(faster.swerve.params.maxTurnRate, 1.5);
    const point = { x: 1, y: 2, heading: 3, mirrorForRed: true };
    const limits = { maxVelocity: 3, maxAcceleration: 3, maxTurnRate: 540, maxTurnAcceleration: 720 };
    const [going] = itemsOf(current([MAIN, driveWith({ source: "template", templateId: "swerve.go_to_point", params: { ...point, ...limits } })]));
    assert.deepEqual(going.substates[0].params, point);
});

test("a TunerConstants.java is read", () => {
    const { canBus, gyroPort, params, modules } = parseTunerConstants(TUNER_FILE);
    assert.equal(canBus, "canivore");
    assert.equal(gyroPort, 1, "a comment counts as a value");
    assert.deepEqual(params, {
        driveGearRatio: 7.363636363636365, steerGearRatio: 15.42857142857143, coupleRatio: 3.8181818181818183, wheelRadius: 2.167,
        speedAt12Volts: 4.54, slipCurrent: 120, driveOutput: "TorqueCurrentFOC", steerOutput: "Voltage", steerFeedback: "FusedCANcoder",
    });
    const { driveConfig, steerConfig, ...right } = modules.frontRight;
    assert.deepEqual(right, { driveMotorPort: 1, steerMotorPort: 0, encoderPort: 0,
        params: { x: 10, y: -10, encoderOffset: -0.219482421875, encoderInverted: false } });
    assert.equal(driveConfig["MotorOutput.Inverted"], "Clockwise_Positive");
    assert.equal(modules.frontLeft.driveConfig["MotorOutput.Inverted"], "CounterClockwise_Positive");
    assert.equal(driveConfig["Slot0.kV"], 0.124);
    assert.equal(steerConfig["Slot0.StaticFeedforwardSign"], "UseClosedLoopSign");
});

test("a TunerConstants.java that was edited by hand is read, or refused with the reason", () => {
    const edited = (from, to) => {
        assert.ok(TUNER_FILE.includes(from), from);
        return () => parseTunerConstants(TUNER_FILE.replace(from, to));
    };
    assert.equal(edited("kFrontLeftXPos = Inches.of(10)", "kFrontLeftXPos = Meters.of(0.508 / 2)")().modules.frontLeft.params.x, 10);
    assert.equal(edited("kFrontLeftXPos = Inches.of(10)", "HALF = Inches.of(20.75 / 2); Distance kFrontLeftXPos = HALF")().modules.frontLeft.params.x, 10.375);
    assert.equal(edited("MetersPerSecond.of(4.54)", "FeetPerSecond.of(10)")().params.speedAt12Volts, 3.048);
    assert.equal(edited('new CANBus("canivore", "./logs/example.hoot")', "new CANBus()")().canBus, "rio");
    assert.throws(edited("kPigeonId = 1", "kPigeonId = 70"), /kPigeonId is 70, which is not a CAN ID/);
    assert.throws(edited("kBackLeftEncoderId = 3", "kOther = 3"), /kBackLeftEncoderId is missing/);
    assert.throws(edited("DriveMotorArrangement.TalonFX_Integrated", "DriveMotorArrangement.TalonFXS_NEO_JST"), /only motors with a TalonFX/);
    assert.throws(edited('new CANBus("canivore"', "new CANBus(Ports.BUS"), /kCANBus is/, "an unknown bus counts as the one of the roboRIO");
    assert.throws(() => parseTunerConstants("public class Robot {}"), /does not have the constants/);
    assert.throws(() => parseTunerConstants('{"Version":"1.0.0.0"}'), /not its project file/);
});

test("gains and settings that a team calculates are worked out", () => {
    const calculated = TUNER_FILE.replace("TunerConstants", "CompDriveConstants")
        .replace(".withKP(0.1)", ".withKP(kP_drive)").replace(".withKV(0.124)", ".withKV(2.5 * toRotations)")
        .replace("kPigeonId = 1;", `kPigeonId = 1;
    public static final double kP_sysid = 2.0; // from sysid
    public static final double toRotations =
            Constants.TAU * kWheelRadius.in(Meters) / kDriveGearRatio;
    public static final double kP_drive = -(1 - 2) * kP_sysid * toRotations;`);
    const { modules, skipped } = parseTunerConstants(calculated);
    const toRotations = 2 * Math.PI * 2.167 * 0.0254 / 7.363636363636365;
    const { driveConfig } = modules.frontLeft;
    assert.ok(Math.abs(driveConfig["Slot0.kP"] - 2 * toRotations) < 1e-9, driveConfig["Slot0.kP"]);
    assert.ok(Math.abs(driveConfig["Slot0.kV"] - 2.5 * toRotations) < 1e-9, driveConfig["Slot0.kV"]);
    assert.deepEqual(skipped, []);
});

test("a TunerConstants.java for Phoenix 27 also names the motors and the gyro", () => {
    assert.equal(parseTunerConstants(TUNER_FILE.replaceAll("Pigeon3", "Pigeon2")).gyroType, "PIGEON2");
    loadDrive();
    applyTunerConstants("d", parseTunerConstants(TUNER_FILE));
    const [drive, steer] = driveSlots();
    assert.deepEqual([store.get(drive.id).model, store.get(steer.id).model, store.get(driveSlots().at(-1).id).deviceType], ["X60", "X44", "PIGEON3"]);
});

test("current limits of a file are read", () => {
    const limitsIn = (from, to) => {
        assert.ok(TUNER_FILE.includes(from), from);
        const { modules: { frontLeft: { driveConfig, steerConfig } }, skipped } = parseTunerConstants(TUNER_FILE.replace(from, to));
        const limits = (config) => Object.fromEntries(Object.entries(config).filter(([key]) => key.startsWith("Current")).map(([key, value]) => [key.split(".")[1], value]));
        return { drive: limits(driveConfig), steer: limits(steerConfig), skipped };
    };
    const steer = { StatorCurrentLimit: 60, StatorCurrentLimitEnable: true, SupplyCurrentLimit: 70, SupplyCurrentLimitEnable: true };
    const expected = { drive: { SupplyCurrentLimit: 50, SupplyCurrentLimitEnable: true }, steer, skipped: [] };
    assert.deepEqual(limitsIn("Amps.of(50)", "Amps.of(50)"), expected);
    assert.deepEqual(limitsIn("Amps.of(50)", "(20 + 5) * 2"), expected, "plain numbers are amperes");
    assert.deepEqual(limitsIn(".withStatorCurrentLimitEnable(true)", ".withStatorCurrentLimitEnable(false)").steer, { ...steer, StatorCurrentLimitEnable: false });
    assert.deepEqual(limitsIn("Amps.of(50)", "Limits.supply()"), { ...expected, drive: { SupplyCurrentLimitEnable: true }, skipped: ["SupplyCurrentLimit of driveInitialConfigs"] });
    assert.deepEqual(limitsIn("steerInitialConfigs", "otherConfigs").skipped, ["the current limits of steerInitialConfigs"]);
});

test("current limits of a motor are checked", () => {
    const load = (config) => parseProject(current([MAIN, { id: "m", kind: "motor", name: "ARM", port: 0, config }]));
    load({ "CurrentLimits.StatorCurrentLimit": 60, "CurrentLimits.StatorCurrentLimitEnable": false });
    assert.throws(() => load({ "CurrentLimits.StatorCurrentLimit": 801 }), /config CurrentLimits.StatorCurrentLimit of ARM/);
    assert.throws(() => load({ "CurrentLimits.StatorCurrentLimitEnable": "false" }), /config CurrentLimits.StatorCurrentLimitEnable of ARM/);
    assert.deepEqual(changeConfig({ "CurrentLimits.StatorCurrentLimitEnable": false }, { "CurrentLimits.StatorCurrentLimitEnable": true }), { config: undefined });
});

test("what cannot be worked out is left out and named, and keeps its value", () => {
    const unclear = TUNER_FILE.replace("withKP(0.1)", "withKP(Gains.drive())").replace("Inches.of(2.167)", "Amps.of(2.167)")
        .replace("kDriveGearRatio = 7.363636363636365", "kDriveGearRatio = LOOP; static final double LOOP = kDriveGearRatio")
        .replace("SteerFeedbackType.FusedCANcoder", "SteerFeedbackType.FusedCANdiPWM1").replace("Inches.of(10)", "Robot.LENGTH / 2");
    const constants = parseTunerConstants(unclear);
    assert.deepEqual(constants.skipped, ["kP of driveGains", "kFrontLeftXPos", "kDriveGearRatio", "kWheelRadius", "kSteerFeedbackType"]);
    loadDrive();
    applyTunerConstants("d", parseTunerConstants(TUNER_FILE));
    const { swerve: { tunerFile, ...before } } = store.get("d");
    const devices = JSON.stringify(store.list("motor", "sensor"));
    applyTunerConstants("d", constants);
    assert.deepEqual(store.get("d").swerve, { ...before, tunerFile: unclear });
    assert.equal(JSON.stringify(store.list("motor", "sensor")), devices);
});

const loadDrive = (items = []) => store.replaceAll([MAIN, ...items, { id: "d", kind: "subsystem", name: "DRIVE", classId: "SwerveDrive", swerve: newSwerve(), substates: [] }]);
const driveSlots = () => slotsOf(store.get("d").swerve);

test("loading a TunerConstants.java makes the devices of a drive, and loading it again changes nothing", () => {
    loadDrive([
        { id: "old", kind: "motor", name: "MY MOTOR", model: "X44", color: "blue", port: 3, canBus: "canivore", config: { "Slot0.kG": 5, "MotionMagic.MotionMagicJerk": 7 } },
        { id: "arm-motor", kind: "motor", name: "ARM", model: "X60", color: "orange", port: 2, canBus: "canivore" },
        { id: "arm", kind: "subsystem", name: "ARM", motorId: "arm-motor" },
    ]);
    applyTunerConstants("d", parseTunerConstants(TUNER_FILE));
    assert.deepEqual([store.list("motor").length, store.list("sensor").length], [9, 5]);
    const [first, second] = driveSlots();
    assert.equal(first.id, "old", "an unused motor with this address is used");
    assert.deepEqual(store.get("old").config, { "MotionMagic.MotionMagicJerk": 7, "Slot0.kP": 0.1, "Slot0.kV": 0.124, "CurrentLimits.SupplyCurrentLimit": 50, "MotorOutput.NeutralMode": "Brake" });
    assert.notEqual(second.id, "arm-motor", "the motor of the arm was taken");
    assert.deepEqual(findProblems().map(({ text }) => text), ["Duplicate CAN ID 2 on canivore: ARM, FL STEER"]);
    assert.deepEqual(missingSettings(store.get("d").swerve), []);

    store.rename(second.id, "steering");
    const before = JSON.stringify(store.list());
    applyTunerConstants("d", parseTunerConstants(TUNER_FILE));
    assert.equal(JSON.stringify(store.list()), before);
    applyTunerConstants("d", parseTunerConstants(TUNER_FILE.replace("kPigeonId = 1", "kPigeonId = 9")));
    assert.equal(store.get(driveSlots().at(-1).id).port, 9);
    assert.deepEqual([store.list("motor").length, store.list("sensor").length], [9, 5], "a changed ID made a new device");
    const saved = current(store.list());
    assert.deepEqual(parseProject(saved).items.find(({ id }) => id === "d").swerve, store.get("d").swerve);
});

test("missing devices of a drive are added on its bus", () => {
    const sensors = [{ id: "pigeon", kind: "sensor", name: "MY PIGEON", deviceType: "PIGEON2", port: 4, canBus: "canivore" }];
    loadDrive(sensors);
    const { swerve } = store.get("d");
    store.update("d", { swerve: { ...swerve, gyroId: "pigeon" } });
    addMissingDevices("d");
    assert.equal(driveSlots().at(-1).id, "pigeon");
    assert.deepEqual([store.list("motor").length, store.list("sensor").length], [8, 5]);
    assert.ok(store.list("motor", "sensor").every(({ canBus }) => canBus === "canivore"));
    assert.equal(store.get(driveSlots()[0].id).name, "FL DRIVE");
    assert.deepEqual(findProblems(), []);
});

test("what is wrong or missing in a drive is found", () => {
    const boardOf = () => ({ nodes: [], arrows: [], notBlocks: [] });
    const unfinished = () => findUnfinished(boardOf).map(({ text, path }) => [text, path.join(" ")]);
    loadDrive();
    assert.deepEqual(unfinished(), [
        ["DRIVE: choose its front left drive motor and 12 more", "frontLeft driveMotorId"],
        ["DRIVE: enter drive gear ratio, steer gear ratio, speed at 12 V", "driveGearRatio"],
    ]);
    applyTunerConstants("d", parseTunerConstants(TUNER_FILE));
    store.update("d", { substates: [{ id: "x", name: "TO REEF", source: "template", templateId: "swerve.follow_path", params: { pathName: "", mirrorForRed: true } }] });
    assert.deepEqual(unfinished(), [["DRIVE: enter the path name of TO REEF", "x pathName"]]);

    const [drive, steer, encoder] = driveSlots();
    store.update(steer.id, { canBus: "rio" });
    assert.deepEqual(straySwerveDevices().map(({ text }) => text), ["FL STEER is on rio, but FL DRIVE, which DRIVE uses too, is on canivore"]);
    store.update(steer.id, { canBus: "canivore" });
    store.remove(encoder.id);
    const { swerve } = store.get("d");
    store.update("d", { swerve: { ...swerve, modules: { ...swerve.modules, backLeft: { ...swerve.modules.backLeft, driveMotorId: drive.id } } } });
    assert.deepEqual(findProblems().map(({ text, path }) => [text, path.join(" ")]), [
        ["motor FL DRIVE is used 2 times: DRIVE", "backLeft driveMotorId"], ["subsystem DRIVE uses a deleted sensor", "frontLeft encoderId"]]);
});

test("a damaged drive is refused, and so are templates that do not fit", () => {
    const load = (changes) => parseProject(current([MAIN, { ...driveWith({ source: "template", templateId: "swerve.idle", params: {} }), ...changes }]));
    const swerve = newSwerve();
    load({});
    assert.throws(() => load({ swerve: { ...swerve, modules: {} } }), /front left of DRIVE/);
    assert.throws(() => load({ swerve: { ...swerve, loadedPaths: "Score" } }), /paths of DRIVE/);
    load({ swerve: { ...swerve, tunerFile: TUNER_FILE } });
    for (const tunerFile of [5, "class Other {}"]) assert.throws(() => load({ swerve: { ...swerve, tunerFile } }), /TunerConstants.java of DRIVE/);
    assert.throws(() => load({ swerve: { ...swerve, gyroId: 5 } }), /swerve drive DRIVE/);
    assert.throws(() => load({ swerve: { ...swerve, params: { ...swerve.params, driveOutput: "Magic" } } }), /parameter driveOutput of DRIVE/);
    assert.throws(() => load({ swerve: undefined }), /template of GO/);
    assert.throws(() => load(driveWith({ source: "template", templateId: "talonfx.neutral", params: {} })), /template of GO/);
});

const simulated = (mechanism, params = {}, changes = {}) => {
    const simulation = simulationOf(mechanism);
    return { ...armWith({ source: "template", templateId: "talonfx.neutral", params: {} }), motorId: "leader", simulation: { ...simulation, params: { ...simulation.params, ...params } }, ...changes };
};

test("a simulation loads and saves, and a damaged one is refused", () => {
    const load = (changes) => parseProject(current([MAIN, { ...simulated("arm"), ...changes }])).items.find(({ id }) => id === "m").simulation;
    for (const mechanism of Object.keys(MECHANISMS)) assert.deepEqual(load(simulated(mechanism)), simulationOf(mechanism));
    assert.equal(load({ simulation: null }), undefined);
    const { params } = simulationOf("arm");
    for (const simulation of [5, { mechanism: "toString", params }, { mechanism: "roller", params }, { mechanism: "arm", params: { ...params, cogDistance: -1 } }]) {
        assert.throws(() => load({ simulation }), /simulation of ARM/);
    }
    assert.throws(() => parseProject(current([MAIN, { ...driveWith({ source: "custom" }), simulation: simulationOf("arm") }])), /simulation of DRIVE/);
});

test("the rollers of an intake are optional, and damaged ones are refused", () => {
    const load = (intake) => parseProject(current([MAIN, { ...simulated("roller"), intake }])).items.find(({ id }) => id === "m").intake;
    const roller = { part: "Arm", position: [0.5, 0, 0.3], axis: [0, 1, 0], radius: 0.03, width: 0.4 };
    const chosen = { rollers: [roller, { ...roller, isReversed: true }], inward: -1, sensorId: "" };
    assert.deepEqual(load(chosen), chosen);
    assert.deepEqual(load({}), {});
    assert.equal(load(null), undefined);
    for (const change of [{ part: "" }, { position: [1, 2] }, { axis: [0, 0, 0] }, { axis: [0, 1, "0"] }, { radius: 0 }, { width: -1 }, { isReversed: 1 }]) {
        assert.throws(() => load({ rollers: [{ ...roller, ...change }] }), /intake of/);
    }
    for (const damaged of [5, [], { rollers: {} }, { inward: 2 }, { sensorId: 3 }]) assert.throws(() => load(damaged), /intake of/);
    // A project from before there were rollers only said where a piece is taken.
    assert.doesNotThrow(() => load({ part: "Arm", position: [0.5, 0, 0.3], depth: 0.2, width: 0.4, height: 0.3, hold: [0.4, 0, 0.35], inward: -1 }));

    // Without rollers, two stand in front of the bumpers.
    const size = { length: 0.9, width: 0.8, offsetX: 0.1, offsetY: 0 };
    const { rollers, inward } = fullIntake({ sensorId: "s" }, size);
    assert.equal(inward, 1);
    assert.equal(rollers.length, 2);
    assert.ok(rollers.every(({ position: [x] }) => x > 0.1 + 0.45));
    assert.deepEqual(fullIntake(chosen, size), chosen);
});

test("another mechanism keeps only what both have", () => {
    const arm = simulated("arm", { momentOfInertia: 100, cogDistance: 12 }).simulation;
    assert.deepEqual(simulationOf("roller", arm), { mechanism: "roller", params: { momentOfInertia: 100 } });
    assert.deepEqual(simulationOf("elevator", arm), simulationOf("elevator"));
});

test("what is wrong or missing in a simulation is found", () => {
    const leader = { id: "leader", kind: "motor", name: "ARM", model: "X60", color: "blue", port: 1 };
    const found = (list, subsystem, motor = leader) => {
        store.replaceAll([MAIN, motor, subsystem]);
        return list(() => ({ nodes: [], arrows: [], notBlocks: [] })).map(({ text, entityId, path }) => [text, entityId, path.join(" ")]);
    };
    assert.deepEqual(found(findUnfinished, simulated("elevator")),
        [["ARM: enter sprocket radius, min height, max height, carriage mass for its simulation", "m", "simulation sprocketRadius"]]);
    assert.deepEqual(found(findUnfinished, simulated("arm", { minAngle: -90, cogDistance: 12, momentOfInertia: 100 })), [], "an end of the travel can be 0");
    assert.deepEqual(found(findUnfinished, simulated("roller", { momentOfInertia: 0.5 })), []);

    const turned = simulated("arm", { minAngle: 90, maxAngle: 0 });
    assert.deepEqual(found(findProblems, turned), [["ARM is simulated with a minimum above its maximum", "m", "simulation minAngle"]]);
    const reversed = { ...leader, config: { "Feedback.SensorToMechanismRatio": -5 } };
    assert.deepEqual(found(findProblems, simulated("roller"), reversed), [["ARM cannot be simulated with the negative gear ratio of ARM", "leader", ""]]);
    assert.deepEqual(found(findProblems, simulated("roller", {}, { simulation: undefined }), reversed), []);
});

test("every motor setting has its own name on the card", () => {
    assert.deepEqual(Object.keys(GROUP_NAMES), Object.keys(TALON_FX_CONFIG_SCHEMA));
    const keys = Object.entries(TALON_FX_CONFIG_SCHEMA).flatMap(([group, fields]) => fields.map(([name]) => `${group}.${name}`));
    assert.equal(new Set(keys.map(settingLabel)).size, keys.length, "two settings have the same name");
    assert.equal(settingLabel("Slot0.kP"), "kP");
    assert.equal(settingLabel("Feedback.SensorToMechanismRatio"), "Gear ratio");
    assert.equal(settingLabel("CurrentLimits.StatorCurrentLimit"), "StatorCurrentLimit");
    assert.deepEqual(TALON_FX_CONFIG_SCHEMA.MotionMagic.map(([name]) => settingLabel(`MotionMagic.${name}`)), [
        "Trapezoidal max velocity (rot/s)", "Trapezoidal max acceleration (rot/s²)", "Trapezoidal max jerk (rot/s³)",
        "Exponential kV (V/(rot/s))", "Exponential kA (V/(rot/s²))",
    ]);
    assert.equal(optionLabel("MotorOutput.Inverted", "Clockwise_Positive"), "Clockwise");
    assert.equal(optionLabel("MotorOutput.NeutralMode", "Brake"), "Brake");
    assert.deepEqual(keys.filter((key) => !isShown(key)), ["Slot0.GainSchedBehavior"]);
});

test("control modes are called the same as in the robot library", () => {
    // ControlMode in IMotor.java of github-0-0/states
    const CONTROL_MODES = [
        "NEUTRAL", "DUTY_CYCLE", "VOLTAGE", "CURRENT",
        "POSITION_VOLTAGE", "POSITION_VOLTAGE_TRAPEZOIDAL", "POSITION_VOLTAGE_EXPONENTIAL",
        "POSITION_CURRENT", "POSITION_CURRENT_TRAPEZOIDAL", "POSITION_CURRENT_EXPONENTIAL",
        "VELOCITY_VOLTAGE", "VELOCITY_VOLTAGE_TRAPEZOIDAL", "VELOCITY_CURRENT", "VELOCITY_CURRENT_TRAPEZOIDAL",
    ];
    const labels = Object.values(TALONFX_TEMPLATES).map(({ label }) => label.toUpperCase().replaceAll(" ", "_"));
    assert.deepEqual(labels, CONTROL_MODES);
});

test("a setting that the card leaves out stays in the project", () => {
    const config = { "Slot0.GainSchedBehavior": "ZeroOutput", "Slot0.kP": 1 };
    const loaded = parseProject(current([MAIN, { id: "m", kind: "motor", name: "ARM", port: 0, config }])).items.find(({ id }) => id === "m");
    assert.deepEqual(loaded.config, config);
    assert.deepEqual(changeConfig(loaded.config, { ...loaded.config, "Slot0.kP": 2 }), { config: { ...config, "Slot0.kP": 2 } });
});

const WITH_KP = { "Slot0.kP": 1 };
const warningsWith = (config, ...entities) => {
    store.replaceAll([MAIN, { id: "leader", kind: "motor", name: "ARM", model: "X60", color: "blue", port: 1, config }, ...entities]);
    return findWarnings().map(({ text, entityId, path }) => [text, entityId, ...path]);
};

test("a kP of 0 is a warning of their motor, and no problem", () => {
    assert.deepEqual(warningsWith(undefined), [["ARM: kP is 0", "leader", "Slot0.kP"]]);
    assert.deepEqual(warningsWith(WITH_KP), [], "the other gains can be 0");
    warningsWith(undefined);
    assert.deepEqual(findProblems(), []);
});

test("a motor that only follows has no warning, because the settings of its leader are used", () => {
    const follower = { id: "f", kind: "motor", name: "FOLLOWER", model: "X60", color: "blue", port: 2 };
    const subsystem = { ...armWith({ source: "custom", symbol: "x" }), motorId: "leader", followers: [{ id: "f1", motorId: "f", motorAlignment: "Aligned" }] };
    assert.deepEqual(warningsWith(WITH_KP, follower, subsystem), []);
    assert.equal(warningsWith(WITH_KP, follower).length, 1, "a motor without a subsystem leads itself");
});

test("motion settings at 0 are a warning only if a substate uses them", () => {
    const using = (config, ...modes) => {
        const substates = modes.map((mode, i) => ({ id: `s${i}`, name: `S${i}`, source: "template", templateId: `talonfx.${mode}`, params: {} }));
        const subsystem = { ...armWith({ source: "custom", symbol: "x" }), motorId: "leader", substates };
        return warningsWith({ ...WITH_KP, ...config }, subsystem);
    };
    const velocity = "trapezoidal max velocity", acceleration = "trapezoidal max acceleration", jerk = "trapezoidal max jerk";
    const [velocityKey, accelerationKey, jerkKey] = ["CruiseVelocity", "Acceleration", "Jerk"].map((name) => `MotionMagic.MotionMagic${name}`);

    assert.deepEqual(using({}, "position_voltage", "voltage", "velocity_torque_current_foc"), []);
    for (const mode of ["position_motion_magic", "position_motion_magic_torque_current_foc"]) {
        assert.deepEqual(using({}, mode), [[`ARM: ${velocity}, ${acceleration}, ${jerk} are 0, but S0 uses them`, "leader", velocityKey]]);
    }
    for (const mode of ["velocity_motion_magic", "velocity_motion_magic_torque_current_foc"]) {
        assert.deepEqual(using({}, mode), [[`ARM: ${acceleration}, ${jerk} are 0, but S0 uses them`, "leader", accelerationKey]]);
    }
    for (const mode of ["position_motion_magic_expo", "position_motion_magic_expo_torque_current_foc"]) {
        assert.deepEqual(using({}, mode), [[`ARM: ${velocity} is 0, but S0 uses it`, "leader", velocityKey]]);
    }
    assert.deepEqual(using({ [velocityKey]: 2, [accelerationKey]: 5 }, "position_motion_magic", "voltage", "velocity_motion_magic"),
        [[`ARM: ${jerk} is 0, but S0, S2 use it`, "leader", jerkKey]]);
    assert.deepEqual(using({ [velocityKey]: 2, [accelerationKey]: 5, [jerkKey]: 50 }, "position_motion_magic"), []);
});
