import test from "node:test";
import assert from "node:assert/strict";
import * as store from "../src/core/store.js";
import { parseProject } from "../src/core/validate.js";
import { createHistory } from "../src/core/history.js";
import { missingReferences } from "../src/core/references.js";
import { SUBSTATE_TEMPLATES, TRIGGER_TEMPLATES, defaultParams, isParamValue } from "../src/core/registry.js";
import { jointOf, poseOf, shapeOf, statePoses } from "../src/preview/pose.js";
import { parseRobotModel } from "../src/preview/robot-model.js";
import { boxOf, disposeRobot, loadRobot, placePart } from "../src/preview/model-loader.js";
import { BoxGeometry, Group, Mesh } from "../vendor/three/three.module.js";
import { conflicts, nextPort } from "../src/core/devices.js";

const project = (items, nodes = []) => JSON.stringify({ items, nodes, arrows: [], notBlocks: [] });
const sensor = { id: "s", kind: "sensor", name: "BEAM", port: 0, deviceType: "DIO_DIGITAL_INPUT" };

test("store rejects invalid mutations", () => {
    store.replaceAll([]);
    store.add("state", { id: "a", name: "IDLE" });
    assert.throws(() => store.add("state", { id: "a", name: "OTHER" }), /Duplicate ID/);
    assert.throws(() => store.add("trigger", { name: "IDLE" }), /Name taken/);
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

test("validation accepts a good project and rejects bad ones", () => {
    assert.equal(parseProject(project([sensor])).items.length, 1);
    const state = { id: "a", kind: "state", name: "IDLE" };
    const node = (id) => ({ id, itemId: "a", position: [0, 0], notSide: null });
    assert.throws(() => parseProject(project([sensor, sensor])), /duplicate item ID/);
    assert.throws(() => parseProject(project([{ ...sensor, port: -1 }])), /address/);
    assert.throws(() => parseProject(project([state], [node("1"), node("2")])), /two nodes/);
    assert.throws(() => parseProject("not json"));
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

const follower = (id, port, canBus) => ({ id, name: id.toUpperCase(), port, canBus, motorAlignment: "Aligned" });
const device = (id, deviceType, port, canBus) => ({ id, kind: "sensor", name: id.toUpperCase(), deviceType, port, canBus });

test("conflicts cover leaders, followers, CAN sensors and DIO ports", () => {
    store.replaceAll([
        { id: "arm", kind: "subsystem", name: "ARM", port: 1, followers: [follower("f", 2, "rio"), follower("g", 1, "canivore")] },
        { id: "lift", kind: "subsystem", name: "LIFT", port: 1, canBus: "" },
        device("coder", "CANCODER", 2),
        device("gyro", "PIGEON2", 1, "canivore"),
        device("beam", "DIO_DIGITAL_INPUT", 2),
        device("limit", "DIO_DIGITAL_INPUT", 2),
        device("free", "DIO_DIGITAL_INPUT", 1),
        device("camera", "VISION", 1),
    ]);
    assert.deepEqual(conflicts().sort(), [
        "CAN ID 1 on canivore: G, GYRO",
        "CAN ID 1 on rio: ARM, LIFT",
        "CAN ID 2 on rio: F, CODER",
        "DIO port 2: BEAM, LIMIT",
    ]);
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
    const motor = { id: "m", kind: "subsystem", name: "ARM", port: 62 };
    load(motor);
    load(device("s", "CANCODER", 62));
    load(device("s", "DIO_DIGITAL_INPUT", 25));
    load({ ...motor, followers: [follower("f", 62, "rio")] });
    for (const port of [63, 500, -1, 1.5, "1", null, undefined]) {
        assert.throws(() => load({ ...motor, port }), /address of ARM/);
        assert.throws(() => load(device("s", "CANCODER", port)), /address of S/);
        assert.throws(() => load({ ...motor, followers: [follower("f", port, "rio")] }), /address of F/);
    }
    assert.throws(() => load(device("s", "DIO_DIGITAL_INPUT", 26)), /address of S/);
    assert.throws(() => load({ ...motor, canBus: 5 }), /address of ARM/);
});

const motorWith = (substate) => ({ id: "m", kind: "subsystem", name: "ARM", port: 0, substates: [{ id: "x", name: "UP", ...substate }] });

test("every template's defaults pass its own schema and load", () => {
    for (const [templates, wrap] of [[TRIGGER_TEMPLATES, (t) => ({ id: "t", kind: "trigger", name: "T", ...t })], [SUBSTATE_TEMPLATES, motorWith]]) {
        for (const [templateId, template] of Object.entries(templates)) {
            for (const param of template.params) assert.ok(isParamValue(param, param[3]), `${templateId}.${param[0]}`);
            const item = wrap({ source: "template", templateId, params: defaultParams(template) });
            assert.deepEqual(parseProject(project([item])).items, [item]);
        }
    }
});

test("validation checks parameters and settings against their limits", () => {
    const load = (templateId, params) => parseProject(project([motorWith({ source: "template", templateId, params })]));
    const velocity = { setpoint: 5, enableFOC: true, feedforward: 0, slot: 2 };
    load("talonfx.velocity_voltage", velocity);
    assert.throws(() => load("talonfx.velocity_voltage", { ...velocity, slot: 3 }), /parameter slot of UP/);
    assert.throws(() => load("talonfx.velocity_voltage", { ...velocity, slot: 0.5 }), /parameter slot/);
    assert.throws(() => load("talonfx.velocity_voltage", { ...velocity, enableFOC: 1 }), /parameter enableFOC/);
    assert.throws(() => load("talonfx.velocity_voltage", { ...velocity, extra: 1 }), /unknown parameter extra/);
    assert.throws(() => load("talonfx.duty_cycle", { setpoint: 2, enableFOC: true }), /parameter setpoint/);
    assert.throws(() => load("constructor", {}), /template of UP/);
    assert.throws(() => parseProject(project([motorWith({ source: "other" })])), /source of UP/);
    const config = (values) => parseProject(project([{ id: "m", kind: "subsystem", name: "ARM", port: 0, config: values }]));
    config({ "Slot0.kS": -128, "Slot0.kP": 1000 });
    assert.throws(() => config({ "Slot0.kV": -1 }), /config Slot0.kV of ARM/);
    assert.throws(() => config({ constructor: 1 }), /config/);
});

test("projects without a source field are upgraded once", () => {
    const old = [
        { ...motorWith({ templateId: "talonfx.voltage", setpoint: 6 }) },
        { id: "a", kind: "trigger", name: "A", symbol: "isA" },
        { id: "b", kind: "trigger", name: "B", templateId: "timer_elapsed", params: { durationSec: 2 } },
    ];
    old[0].substates.push({ id: "y", name: "CODE", templateId: "custom", symbol: "run" }, { id: "z", name: "OFF", templateId: "talonfx.neutral", setpoint: 4 });
    const { items } = parseProject(project(old));
    assert.deepEqual(items[0].substates, [
        { id: "x", name: "UP", source: "template", templateId: "talonfx.voltage", params: { setpoint: 6, enableFOC: true } },
        { id: "y", name: "CODE", source: "custom", symbol: "run" },
        { id: "z", name: "OFF", source: "template", templateId: "talonfx.neutral", params: {} },
    ]);
    assert.deepEqual(items.slice(1).map((e) => e.source), ["custom", "template"]);
    assert.equal(JSON.stringify(parseProject(project(items)).items), JSON.stringify(items));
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
    load({ format: "monophonic-project", version: 2 });
    assert.throws(() => load({ format: "monophonic-project", version: 3 }), /newer version/);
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
    assert.deepEqual([rest.type, rest.text, rest.value, rest.limited], ["rest", "Unchanged", 1.2, undefined]);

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
    assert.deepEqual(poses.map((p) => p.pose.text), ["45 deg/s, position unknown", 'Joint "arm" is already used by A',
        'Joint "claw" is not in the robot model', "Not linked to a joint", "Not linked to a joint", "Deleted substate"]);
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
