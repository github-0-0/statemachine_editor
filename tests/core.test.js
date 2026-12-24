import test from "node:test";
import assert from "node:assert/strict";
import * as store from "../src/core/store.js";
import { parseProject } from "../src/core/validate.js";
import { createHistory } from "../src/core/history.js";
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

test("deleting a sensor clears trigger links to it", () => {
    store.replaceAll([sensor]);
    store.add("trigger", { id: "t", name: "SEEN", params: { sensorId: "s" } });
    store.remove("s");
    assert.equal(store.get("t").params.sensorId, "");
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

test("deleting a substate clears state assignments to it", () => {
    store.replaceAll([
        { id: "sub", kind: "subsystem", name: "ARM", port: 0, substates: [{ id: "x", name: "UP" }] },
        { id: "st", kind: "state", name: "IDLE", assignments: { sub: "x" } },
    ]);
    store.update("sub", { substates: [] });
    assert.deepEqual(store.get("st").assignments, {});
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
