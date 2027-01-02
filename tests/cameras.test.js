// What the cameras of the simulated robot see, and how the robot code hears of it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { restoreGraph } from "../src/core/project.ts";
import { boardOf } from "../src/core/boards.ts";
import * as store from "../src/core/store.ts";
import { CHARGED_UP } from "../src/games/2023/index.ts";
import { describeCameras } from "../src/simulation/cameras.ts";
import { describeCode } from "../src/simulation/project-code.ts";
import { createProjectRunner } from "../src/simulation/project-runner.ts";
import { describeRobot } from "../src/simulation/robot-description.ts";
import { createRobotLink } from "../src/simulation/robot-link.ts";
import { turned } from "../src/simulation/vectors.ts";
import { javaProjectWithDrive } from "./java-project.js";
import { DRIVER, EMPTY, run, standing, worldOf } from "./simulated-robot.js";

const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not about ${expected}`);
const AHEAD = { x: 0, y: 0, z: 0, w: 1 };
const cameraAt = (height, rotation = AHEAD) =>
    ({ id: "front", name: "FRONT", lens: { across: 0.87, up: 0.545 }, place: { position: { x: 0.3, y: height, z: 0 }, rotation } });
const withCamera = (camera) => ({ ...DRIVER, cameras: [camera] });
const { field } = CHARGED_UP;
// The robot `distance` in front of a tag, and looking at it.
function facing(tag, distance, turnedBy = 0) {
    const side = Math.sign(tag.position.x);
    return { x: field.length / 2 + tag.position.x - side * distance, y: field.width / 2 - tag.position.z, heading: (side > 0 ? 0 : 180) + turnedBy };
}
const tagOf = (wanted) => field.tags.find(({ id }) => id === wanted);

test("a camera in front of an AprilTag sees it, for each tag of the field", () => {
    const world = worldOf(withCamera(cameraAt(0.6)), facing(tagOf(1), 2), { game: EMPTY });
    for (const tag of field.tags) {
        world.reset(facing(tag, 2));
        const [{ seen, name }] = world.cameras();
        assert.ok(seen.includes(tag.id), `tag ${tag.id} is not in ${seen}`);
        assert.equal(name, "FRONT");
        world.reset(facing(tag, 2, 180));
        assert.ok(!world.cameras()[0].seen.includes(tag.id));
    }
    world.free();
});

test("what stands in between hides a tag, and what is too far or behind is not in the picture", () => {
    const tag = tagOf(7);
    const cone = standing("cone", tag.position.x + 1.3, tag.position.z); // 32 cm high
    const world = worldOf(withCamera(cameraAt(0.25)), facing(tag, 2), { game: { ...EMPTY, staged: [cone] } });
    run(world, DRIVER, 0.1); // pieces are found only after a step
    const [hidden] = world.cameras();
    assert.ok(!hidden.unblocked.includes(7) && !hidden.seen.includes(7), "the cone hides it");
    assert.ok(hidden.unblocked.includes(8));
    world.free();

    const high = worldOf(withCamera(cameraAt(0.6)), facing(tag, 2), { game: { ...EMPTY, staged: [cone] } });
    run(high, DRIVER, 0.1);
    assert.ok(high.cameras()[0].seen.includes(7), "it looks over the cone");
    high.reset(facing(tag, 10));
    assert.deepEqual(high.cameras()[0].seen, []);
    assert.ok(high.cameras()[0].unblocked.includes(7), "the robot code decides how far its camera sees");
    high.free();
});

test("the place of a camera is that of the robot code: forward, left and up, turned left and tilted up", () => {
    restoreGraph(javaProjectWithDrive);
    const settings = store.get("camera").camera;
    store.update("camera", { camera: { ...settings, forward: 10, left: 4, up: 20, tilt: 30, turn: 90, roll: 20 } });
    const [camera, ...others] = describeCameras();
    assert.equal(others.length, 0, "a camera without a place is left out");
    const { position, rotation } = camera.place;
    [position.x, position.y, position.z].forEach((value, i) => near(value, [0.254, 0.508, -0.1016][i], 1e-9));
    const ahead = turned(rotation, { x: 1, y: 0, z: 0 });
    [ahead.x, ahead.y, ahead.z].forEach((value, i) => near(value, [0, 0.5, -Math.cos(Math.PI / 6)][i], 1e-9)); // left is -Z
    const right = turned(rotation, { x: 0, y: 0, z: 1 });
    assert.ok(right.y < 0, "a roll to the right lowers the right side");
    assert.match(describeRobot(60, null).problems.join(), /BACK CAMERA has no place on the robot/);
});

test("the robot code learns the field, its place and the free tags, and tells what it sees", () => {
    const link = createRobotLink("DRIVE");
    const dataOf = (message) => JSON.parse(message).data;
    const { ">field/season": season, ">field/centerX": x, ">field/centerY": y } = dataOf(link.fieldMessage(CHARGED_UP));
    assert.equal(season, 2023);

    const world = worldOf(withCamera(cameraAt(0.6)), facing(tagOf(7), 2), { game: EMPTY });
    const place = dataOf(link.sensorMessages(world.sensors())[0]);
    // Measured from the red corner, with X towards the blue alliance.
    near(place[">robot/x"], x - tagOf(7).position.x - 2, 0.001);
    near(place[">robot/y"], y + tagOf(7).position.z, 0.001);
    near(place[">robot/heading"] % 360, 0, 0.001);
    world.free();

    assert.deepEqual(dataOf(link.camerasMessage([{ name: "FRONT", unblocked: [0, 3, 52] }])), { ">camera/FRONT/unblocked": 1 + 8 + 2 ** 52 });
    assert.equal(link.seenBy("FRONT"), null);
    assert.equal(link.estimate(), null);
    link.receive(JSON.stringify({ type: "SimDevice", device: "Monophonic World", data: {
        "<camera/FRONT/seen": 2 ** 52 + 2 ** 7, "<DRIVE/estimateX": place[">robot/x"], "<DRIVE/estimateY": place[">robot/y"], "<DRIVE/estimateHeading": 0,
    } }));
    assert.deepEqual(link.seenBy("FRONT"), [7, 52]);
    near(link.estimate().x, facing(tagOf(7), 2).x, 0.001);
    near(link.estimate().y, facing(tagOf(7), 2).y, 0.001);
});

test("without robot code, the trigger Target seen fires when a camera sees a tag", () => {
    restoreGraph(javaProjectWithDrive);
    const code = describeCode(boardOf, { autonomous: "", teleop: "" });
    const conditions = code.machines.flatMap(({ transitions }) => transitions.flatMap(({ ways }) => ways.flat().map(({ condition }) => condition)));
    assert.deepEqual(conditions.find(({ type }) => type === "target"), { type: "target", sensorId: "backCamera" });

    const check = { condition: { type: "target", sensorId: "front" }, isInverted: false, hold: 0 };
    const state = (id, isDefault) => ({ id, name: id, isDefault, machines: {}, substates: {}, awaited: [] });
    const machine = { id: "m", name: "M", states: [state("wait", true), state("found", false)], transitions: [{ from: "wait", to: "found", ways: [[check]] }] };
    const robot = withCamera(cameraAt(0.6));
    const world = worldOf(robot, facing(tagOf(7), 2, 180), { game: EMPTY });
    const runner = createProjectRunner({ machines: [machine], motors: [], drive: null, topIds: { autonomous: "m", teleop: "m" } }, robot, field, world);
    const controls = { isEnabled: true, mode: "teleop", alliance: "blue", gamepad: { axes: [0, 0, 0, 0, 0, 0], buttons: [] }, sensors: [] };
    const wait = () => { for (let i = 0; i < 5; i++) runner.voltages(controls, 0.02); };
    wait();
    assert.deepEqual(runner.states(), { m: "wait" });
    world.reset(facing(tagOf(7), 2));
    wait();
    assert.deepEqual(runner.states(), { m: "found" });
    world.free();
});
