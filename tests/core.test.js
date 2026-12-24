import test from "node:test";
import assert from "node:assert/strict";
import * as store from "../src/core/store.js";
import { parseProject } from "../src/core/validate.js";
import { createHistory } from "../src/core/history.js";
import { missingReferences } from "../src/core/references.js";
import { SUBSTATE_TEMPLATES, TRIGGER_TEMPLATES, defaultParams, isParamValue } from "../src/core/registry.js";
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
