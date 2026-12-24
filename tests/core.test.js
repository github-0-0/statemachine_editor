import test from "node:test";
import assert from "node:assert/strict";
import * as store from "../src/core/store.js";
import { parseProject } from "../src/core/validate.js";
import { createHistory } from "../src/core/history.js";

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
