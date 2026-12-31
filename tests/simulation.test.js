// The field simulation without a browser: the gamepad, the messages for the robot code, and the world itself.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import RAPIER from "@dimforge/rapier3d-compat";
import { driveWithGamepad } from "../src/simulation/built-in-driver.ts";
import { readFieldMesh } from "../src/simulation/field-mesh.ts";
import { driverGamepad } from "../src/simulation/gamepad.ts";
import { controlMessages, createRobotLink } from "../src/simulation/robot-link.ts";
import { createWorld } from "../src/simulation/world.ts";

await RAPIER.init();
const file = readFileSync(new URL("../vendor/advantagescope/field23.glb", import.meta.url));
const FIELD = readFieldMesh(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));

const gearbox = (ratio) => ({ model: "X60", count: 1, ratio });
const moduleAt = (x, y) => ({ x, y, drive: gearbox(6.75), steer: gearbox(21.4) });
const MECHANISM = { id: "e", name: "LIFT", type: "elevator", gearbox: gearbox(5), range: [0, 1], inertia: 0.003, radius: 0.0254, gravity: 1.1 };
const ROBOT = {
    size: { length: 0.85, width: 0.85, offsetX: 0, offsetY: 0 }, mass: 55, mechanisms: [MECHANISM],
    drive: { name: "DRIVE", wheelRadius: 0.0508, coupleRatio: 3.57, modules: [moduleAt(0.25, 0.25), moduleAt(0.25, -0.25), moduleAt(-0.25, 0.25), moduleAt(-0.25, -0.25)] },
};
const STEP = 0.004;
const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not about ${expected}`);

// Runs a world for some seconds. `stick` is [right, back, turn right], as the axes of a gamepad.
function drive(world, seconds, stick, onStep = () => {}) {
    for (let time = 0; time < seconds; time += STEP) {
        world.step(driveWithGamepad({ axes: stick, buttons: [] }, ROBOT.drive, world, "blue"), STEP);
        onStep(world.state());
    }
    return world.state();
}

test("a gamepad and the keyboard become what WPILib expects", () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    buttons[4] = { pressed: true, value: 1 }; // the left bumper
    buttons[7] = { pressed: true, value: 0.5 }; // the right trigger
    const gamepad = driverGamepad({ axes: [0.1, -0.2, 0.3, 0.4], buttons }, new Set(["Digit1", "KeyW"]));
    assert.deepEqual(gamepad.axes, [0.1, -1, 0.3, 0.4, 0, 0.5]);
    assert.deepEqual(gamepad.buttons.flatMap((isPressed, i) => (isPressed ? [i] : [])), [0, 9]);
});

test("the driver station and the sensors are sent as WPILib names them", () => {
    const sensors = [{ type: "DIO", port: 3, bus: "", isTripped: true }, { type: "CANRANGE", port: 24, bus: "CV", isTripped: false }];
    const messages = controlMessages({ isEnabled: true, mode: "autonomous", alliance: "red", gamepad: { axes: [], buttons: [] }, sensors }).map(JSON.parse);
    const dataOf = (type) => messages.find((message) => message.type === type);
    assert.deepEqual(dataOf("DIO"), { type: "DIO", device: "3", data: { "<>value": true } });
    assert.deepEqual(dataOf("CAN"), { type: "CAN", device: "CANrange (v6)[CV][24]", data: { ">distance": 3 } });
    assert.equal(dataOf("DriverStation").data[">station"], "red1");
    assert.equal(dataOf("DriverStation").data[">robotMode"], 1);
});

test("a step begins when the robot code sent its time, with all voltages before it", () => {
    const link = createRobotLink("DRIVE");
    const world = (data) => link.receive(JSON.stringify({ type: "SimDevice", device: "Monophonic World", data }));
    assert.equal(world({ "<LIFT/voltage": 4, "<DRIVE/2/steerVoltage": -1 }), null);
    assert.equal(link.isWorldKnown(), false);
    assert.equal(world({ "<time": 10 }), 0);
    near(world({ "<time": 10.004 }), 0.004, 1e-9);
    assert.equal(link.receive('{"type":"PWM","device":"0","data":{"<speed":1}}'), null);
    const { mechanisms, modules } = link.voltages(["LIFT", "OTHER"]);
    assert.deepEqual(mechanisms, { LIFT: 4, OTHER: 0 });
    assert.equal(modules[2].steer, -1);
    // Phoenix measures from the red corner of the field.
    const [{ data }] = link.placeMessage({ x: 2, y: 1, heading: 0 }).map(JSON.parse);
    near(data[">DRIVE/startX"], 14.54, 0.001);
    assert.equal(data[">DRIVE/startHeading"], 180);
    assert.notEqual(JSON.parse(link.placeMessage({ x: 2, y: 1, heading: 0 })[0]).data[">DRIVE/placed"], data[">DRIVE/placed"]);
});

test("the robot rests, drives, turns, and the battery feels it", () => {
    const world = createWorld(RAPIER, FIELD, ROBOT, { x: 6.5, y: 6, heading: 0 });
    const rest = drive(world, 0.5, [0, 0, 0]);
    near(rest.pose.x, 6.5, 0.01);
    const driven = drive(world, 0.8, [0, -1, 0]);
    assert.ok(driven.pose.x > 7, `it only got to ${driven.pose.x}`);
    near(driven.pose.y, 6, 0.1);
    assert.ok(driven.battery.lowest < 12);
    const turned = drive(world, 0.8, [0, 0, 0.5]);
    assert.ok(turned.pose.heading < -30, `it only turned to ${turned.pose.heading}`);
    // The wheels and the gyro tell the same as the world.
    near(world.sensors().gyro.yaw, turned.pose.heading, 0.01);
    world.free();
});

test("the walls hold the robot, and the charge station tilts below it", () => {
    const wall = createWorld(RAPIER, FIELD, ROBOT, { x: 8.27, y: 6.5, heading: 0 });
    const { pose } = drive(wall, 1.5, [-1, 0, 0]); // to the left
    assert.ok(pose.y > 7 && pose.y < 8.01 - 0.4, `it stands at ${pose.y}`);
    wall.free();

    const world = createWorld(RAPIER, FIELD, ROBOT, { x: 2.2, y: 2.74, heading: 0 });
    let [highest, steepest] = [0, 0];
    drive(world, 2.2, [0, -0.6, 0], ({ robot, stations }) => {
        highest = Math.max(highest, robot.position.y);
        steepest = Math.max(steepest, Math.abs(stations[0]));
    });
    assert.ok(highest > 0.2, `it only got ${highest} m up`);
    near(steepest, (15 * Math.PI) / 180, 0.01);
    world.free();
});

test("a robot pushes a cone, and everything is back after a reset", () => {
    const start = { x: 6, y: 8.01 / 2 - 1.87, heading: 0 }; // a cone is in front of it
    const world = createWorld(RAPIER, FIELD, ROBOT, start);
    const [before] = [world.state().pieces[1]];
    assert.equal(before.type, "cone");
    const { pieces } = drive(world, 1, [0, -0.7, 0]);
    assert.ok(pieces[1].position.x > before.position.x + 0.2, "the cone did not move");
    world.reset(start);
    const after = world.state();
    near(after.pose.x, start.x, 0.001);
    near(after.pieces[1].position.x, before.position.x, 0.001);
    world.free();
});

test("an elevator moves with its voltage and stops at its end", () => {
    const world = createWorld(RAPIER, null, { ...ROBOT, drive: null }, { x: 2, y: 4, heading: 0 });
    const lift = () => world.state().mechanisms[0];
    for (let i = 0; i < 100; i++) world.step({ mechanisms: { LIFT: 6 }, modules: [] }, STEP);
    assert.ok(lift().travel > 0.1);
    near(world.sensors().mechanisms.LIFT.position, (lift().travel / 0.0254 / (2 * Math.PI)) * 5, 1e-6);
    for (let i = 0; i < 1000; i++) world.step({ mechanisms: { LIFT: 12 }, modules: [] }, STEP);
    assert.equal(lift().travel, 1);
    // Without a voltage, the motor brakes, but the weight slowly wins.
    for (let i = 0; i < 250; i++) world.step({ mechanisms: {}, modules: [] }, STEP);
    assert.ok(lift().travel < 1 && lift().travel > 0.8, `it is at ${lift().travel}`);
    world.free();
});
