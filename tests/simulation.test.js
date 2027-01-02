// The field simulation without a browser: the gamepad, the messages for the robot code, and the world itself.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import RAPIER from "@dimforge/rapier3d-compat";
import { driveWithGamepad, intakeWithGamepad } from "../src/simulation/built-in-driver.ts";
import { readFieldMesh } from "../src/simulation/field-mesh.ts";
import { DEFAULT_KEYS, driverGamepad, isUsableKey, keyName, withKey } from "../src/simulation/gamepad.ts";
import { controlMessages, createRobotLink, withPieceHeld } from "../src/simulation/robot-link.ts";
import { shapeOf } from "../src/core/season-fields.ts";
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
    intake: null,
};
const STEP = 0.004;
const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not about ${expected}`);

// Runs a world for some seconds. `stick` is [right, back, turn right], as the axes of a gamepad.
function drive(world, seconds, stick, onStep = () => {}) {
    for (let time = 0; time < seconds; time += STEP) {
        world.step({ mechanisms: {}, modules: driveWithGamepad({ axes: stick, buttons: [] }, ROBOT.drive, world, "blue") }, STEP);
        onStep(world.state());
    }
    return world.state();
}

test("a gamepad and the keyboard become what WPILib expects", () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    buttons[4] = { pressed: true, value: 1 }; // the left bumper
    buttons[7] = { pressed: true, value: 0.5 }; // the right trigger
    const gamepad = driverGamepad({ axes: [0.1, -0.2, 0.3, 0.4], buttons }, new Set(["a", "away"]));
    assert.deepEqual(gamepad.axes, [0.1, -1, 0.3, 0.4, 0, 0.5]);
    assert.deepEqual(gamepad.buttons.flatMap((isPressed, i) => (isPressed ? [i] : [])), [0, 9]);
});

test("a key does one thing: taking the key of another action swaps the two", () => {
    const free = withKey(DEFAULT_KEYS, "away", "ArrowUp");
    assert.deepEqual(free, { ...DEFAULT_KEYS, away: "ArrowUp" });
    assert.deepEqual(withKey(free, "left", "ArrowUp"), { ...DEFAULT_KEYS, away: "KeyA", left: "ArrowUp" });
    assert.deepEqual(withKey(free, "away", "ArrowUp"), free);
    assert.deepEqual(["KeyW", "Digit7", "ArrowUp", "Space", "Numpad4", "ShiftLeft"].map(keyName), ["W", "7", "Arrow Up", "Space", "Numpad 4", "Shift Left"]);
    assert.deepEqual(["KeyW", "Space", "Tab", "F5", "ControlLeft", "Escape", ""].filter(isUsableKey), ["KeyW", "Space"]);
});

test("the driver station and the sensors are sent as WPILib names them", () => {
    const sensors = [{ type: "DIO", port: 3, bus: "", isTripped: true, isAtIntake: false }, { type: "CANRANGE", port: 24, bus: "CV", isTripped: false, isAtIntake: true }];
    const controls = { isEnabled: true, mode: "autonomous", alliance: "red", gamepad: { axes: [], buttons: [] }, sensors };
    const messages = controlMessages(controls).map(JSON.parse);
    const dataOf = (type) => messages.find((message) => message.type === type);
    assert.deepEqual(dataOf("DIO"), { type: "DIO", device: "3", data: { "<>value": true } });
    assert.deepEqual(dataOf("CAN"), { type: "CAN", device: "CANrange (v6)[CV][24]", data: { ">distance": 3 } });
    assert.equal(dataOf("DriverStation").data[">station"], "red1");
    assert.equal(dataOf("DriverStation").data[">robotMode"], 1);
    // With a piece in the intake, only its own sensor changes.
    const [dio, canRange] = controlMessages(withPieceHeld(controls)).map(JSON.parse);
    assert.equal(dio.data["<>value"], true);
    assert.equal(canRange.data[">distance"], 0.02);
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
    const [other] = createRobotLink("DRIVE", shapeOf({ season: 2025 })).placeMessage({ x: 2, y: 1, heading: 0 });
    near(JSON.parse(other).data[">DRIVE/startX"], 15.55, 0.001);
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

const ROLLER = { id: "i", name: "INTAKE", type: "roller", gearbox: { model: "X44", count: 1, ratio: 1 }, range: [-Infinity, Infinity], inertia: 0.0004, radius: 1, gravity: 0 };
// An intake in the middle of one side of the bumpers.
function intakeRobot({ side, inward }) {
    const outward = { front: { x: 1, y: 0, z: 0 }, back: { x: -1, y: 0, z: 0 }, left: { x: 0, y: 0, z: -1 }, right: { x: 0, y: 0, z: 1 } }[side];
    const size = { x: outward.x ? 0.25 : 0.75, y: 0.6, z: outward.x ? 0.75 : 0.25 };
    const [hold, position] = [0.425, 0.55].map((distance) => ({ x: outward.x * distance, y: 0.37, z: outward.z * distance }));
    return { ...ROBOT, mechanisms: [ROLLER], intake: { mechanism: "INTAKE", inward, position, size, hold } };
}
// Runs the roller for some seconds, while the robot drives with a voltage at all wheels.
function runIntake(world, seconds, roller, wheels = 0) {
    const modules = ROBOT.drive.modules.map(() => ({ drive: wheels, steer: 0 }));
    for (let time = 0; time < seconds; time += STEP) world.step({ mechanisms: { INTAKE: roller }, modules }, STEP);
    return world.state();
}

test("the intake pulls a cone in, stalls while it holds it, and pushes it out", () => {
    const start = { x: 6.45, y: 8.01 / 2 - 1.87, heading: 0 }; // a cone is just in front of the bumpers
    const world = createWorld(RAPIER, FIELD, intakeRobot({ side: "front", inward: 1 }), start);
    const free = runIntake(world, 0.02, 2);
    assert.equal(world.isPieceHeld(), false);
    const held = runIntake(world, 1.5, 2);
    assert.deepEqual(held.intake, { type: "cone", isHeld: true });
    assert.equal(world.isPieceHeld(), true);
    near(held.mechanisms[0].speed, 0, 1e-9);
    near(held.mechanisms[0].current, 2 / 0.042995, 0.1); // that of a motor that stands still
    assert.ok(free.mechanisms[0].speed > 0);

    // The cone comes along, also while the roller is off.
    const moved = runIntake(world, 0.6, 0, -4);
    assert.ok(moved.pose.x < held.pose.x - 0.2, "the robot did not drive");
    near(moved.pieces[1].position.x - moved.robot.position.x, held.pieces[1].position.x - held.robot.position.x, 0.01);
    near(moved.mechanisms[0].current, 0, 1e-6);

    const ejected = runIntake(world, 1, -4);
    assert.equal(ejected.intake, null);
    assert.ok(ejected.pieces[1].position.x > moved.pieces[1].position.x + 0.3, "the cone was not pushed out");
    assert.ok(ejected.pieces[1].position.y < 0.2, "the cone is not on the floor");
    world.free();
});

test("the intake takes nothing unless its motor pulls inward", () => {
    const start = { x: 6.45, y: 8.01 / 2 - 1.87, heading: 0 };
    const world = createWorld(RAPIER, null, intakeRobot({ side: "front", inward: 1 }), start);
    const takenAt = (volts) => runIntake(world, 0.5, volts).intake;
    assert.equal(takenAt(0), null);
    assert.equal(takenAt(0.1), null, "a roller that only creeps takes a cone");
    assert.equal(takenAt(-4), null, "it takes a cone while it pushes out");

    // A piece that is not all the way in when the roller stops falls out again.
    assert.deepEqual(runIntake(world, 0.1, 2).intake, { type: "cone", isHeld: false });
    const { intake, pieces } = runIntake(world, 1, 0);
    assert.equal(intake, null, "a cone hangs in the air");
    assert.ok(pieces[1].position.y < 0.25, `it is ${pieces[1].position.y} m up`);
    world.free();
});

test("the intake takes only what is in its box", () => {
    const start = { x: 6.45, y: 8.01 / 2 - 1.87, heading: 0 };
    const robot = intakeRobot({ side: "front", inward: 1 });
    // The middle of the cone is 0.07 m in front of the middle of the box, and 0.21 m below it.
    for (const [x, y, isTaken] of [[0.25, 0.3, false], [0.25, 0.5, true], [0.1, 0.5, false], [0.2, 0.5, true]]) {
        const world = createWorld(RAPIER, null, { ...robot, intake: { ...robot.intake, size: { x, y, z: 0.75 } } }, start);
        assert.equal(runIntake(world, 1, 2).intake !== null, isTaken, `with a depth of ${x} and a height of ${y}`);
        world.free();
    }
});

test("the intake pulls a piece to its holding point, and pushes it out from there through its box", () => {
    const start = { x: 6.45, y: 8.01 / 2 - 1.87, heading: 0 };
    const robot = intakeRobot({ side: "front", inward: 1 });
    const hold = { x: 0, y: 0.8, z: 0.1 }; // above the middle of the robot
    const world = createWorld(RAPIER, null, { ...robot, intake: { ...robot.intake, hold } }, start);
    const held = runIntake(world, 2, 2);
    assert.equal(held.intake?.isHeld, true);
    for (const axis of ["x", "y", "z"]) near(held.pieces[1].position[axis] - held.robot.position[axis], hold[axis], 0.01);
    const out = runIntake(world, 1.5, -2);
    assert.equal(out.intake, null);
    assert.ok(out.pieces[1].position.x - out.robot.position.x > 0.6, "it did not leave through the box");
    world.free();

    // Without a way from one to the other, it goes forward.
    const same = createWorld(RAPIER, null, { ...robot, intake: { ...robot.intake, hold: robot.intake.position } }, start);
    assert.equal(runIntake(same, 1, 2).intake?.isHeld, true);
    const forward = runIntake(same, 1, -2);
    assert.ok(forward.pieces[1].position.x - forward.robot.position.x > 0.8);
    same.free();
});

test("the intake throws a piece out as fast as its roller turns", () => {
    const start = { x: 6.45, y: 8.01 / 2 - 1.87, heading: 0 };
    const distances = [-1, -3].map((volts) => {
        const world = createWorld(RAPIER, null, intakeRobot({ side: "front", inward: 1 }), start);
        assert.equal(runIntake(world, 1, 2).intake?.isHeld, true);
        const { pieces, robot } = runIntake(world, 1.5, volts);
        world.free();
        return pieces[1].position.x - robot.position.x - 0.425;
    });
    assert.ok(distances[0] > 0.45, `it only got ${distances[0]} m from the bumpers`);
    assert.ok(distances[1] > distances[0] + 0.2, `a faster roller only throws it ${distances[1]} m`);
});

test("the intake works at every side, in both directions, and lets go at a reset", () => {
    for (const [side, heading] of [["front", 0], ["left", -90], ["back", 180], ["right", 90]]) {
        const start = { x: 6.45, y: 8.01 / 2 - 1.87, heading };
        const world = createWorld(RAPIER, null, intakeRobot({ side, inward: -1 }), start);
        const before = world.state().pieces[1].position;
        assert.equal(runIntake(world, 0.3, 4).intake, null, `${side}: it pulls the wrong way`);
        assert.equal(runIntake(world, 1, -4).intake?.isHeld, true, `${side}: it holds nothing`);
        world.reset(start);
        const after = world.state();
        assert.equal(after.intake, null);
        near(after.pieces[1].position.x, before.x, 0.01);
        near(after.pieces[1].position.y, before.y, 0.01);
        world.free();
    }
});

test("an intake on an arm takes only what is in front of it there, and carries it along", () => {
    const start = { x: 6.25, y: 8.01 / 2 - 1.87, heading: 0 };
    const robot = intakeRobot({ side: "front", inward: 1 });
    const world = createWorld(RAPIER, FIELD, { ...robot, intake: { ...robot.intake, position: { x: 0.725, y: 0.3, z: 0 }, hold: { x: 0.6, y: 0.3, z: 0 } } }, start);
    const up = { position: { x: 0, y: 0.6, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
    const down = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
    world.moveIntake(up);
    assert.equal(runIntake(world, 0.5, 2).intake, null, "it takes a cone that is far below it");
    world.moveIntake(down);
    assert.equal(runIntake(world, 1, 2).intake?.isHeld, true, "it takes nothing");
    // A quarter turn about the robot's middle, up and over.
    world.moveIntake({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 } });
    const { pieces, robot: { position } } = runIntake(world, 0.1, 2);
    near(pieces[1].position.x - position.x, -0.3, 0.02);
    near(pieces[1].position.y - position.y, 0.6, 0.02);
    near(Math.abs(pieces[1].rotation.z), Math.SQRT1_2, 0.02); // it lies on its side now
    world.free();
});

test("without robot code, the triggers run the intake", () => {
    const voltsOf = (left, right, inward) => intakeWithGamepad({ axes: [0, 0, 0, 0, left, right], buttons: [] }, { mechanism: "INTAKE", inward }).INTAKE;
    assert.equal(voltsOf(1, 0, 1), 6);
    assert.equal(voltsOf(1, 0, -1), -6);
    assert.equal(voltsOf(0, 0.5, 1), -3);
    assert.equal(voltsOf(0.05, 0, 1), 0, "a trigger that does not rest at 0 runs it");
});
