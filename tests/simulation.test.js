// The field simulation without a browser: the gamepad, the messages for the robot code, and the robot on the field. Its rollers
// are in intake.test.js, and the rules of the game in games.test.js.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_KEYS, driverGamepad, isPressed, isUsableKey, keyName, withKey } from "../src/simulation/gamepad.ts";
import { controlMessages, createRobotLink, withPieceHeld } from "../src/simulation/robot-link.ts";
import { limitedVoltage } from "../src/simulation/motors.ts";
import { shapeOf } from "../src/core/season-fields.ts";
import { tiltOf } from "../src/games/2023/charge-station.ts";
import { DRIVER, EMPTY, LIFTER, STEP, liftTo, run, worldOf } from "./simulated-robot.js";

const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not about ${expected}`);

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

test("a key makes the sticks slow, but not the triggers", () => {
    const { axes } = driverGamepad(null, new Set(["away", "turnLeft", "leftTrigger", "slow"]));
    [0, -0.5, -0.5, 0, 1, 0].forEach((value, axis) => near(axes[axis], value, 1e-9));
    assert.equal(isPressed({ axes, buttons: [] }, "leftTrigger"), true);
    assert.equal(isPressed({ axes, buttons: [] }, "rightTrigger"), false);
    assert.equal(isPressed(driverGamepad(null, new Set(["y"])), "y"), true);
});

test("the driver station and the sensors are sent as WPILib names them", () => {
    const sensors = [{ id: "a", type: "DIO", port: 3, bus: "", isTripped: true, isAtIntake: false }, { id: "b", type: "CANRANGE", port: 24, bus: "CV", isTripped: false, isAtIntake: true }];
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

const BROWNOUT = 6.75; // volts. Below that, a roboRIO turns the motors off
test("the robot rests, drives, turns, and the battery feels it", () => {
    const world = worldOf(DRIVER, { x: 6.5, y: 6, heading: 0 }, { game: EMPTY });
    const rest = run(world, DRIVER, 0.5);
    near(rest.pose.x, 6.5, 0.001);
    const driven = run(world, DRIVER, 0.8, { stick: [0, -1, 0] });
    assert.ok(driven.pose.x > 7, `it only got to ${driven.pose.x}`);
    near(driven.pose.y, 6, 0.1);
    assert.ok(driven.battery.lowest < 12);
    assert.ok(driven.battery.lowest > BROWNOUT, `the slip current does not save the battery: ${driven.battery.lowest} V`);
    const turned = run(world, DRIVER, 0.8, { stick: [0, 0, 1] });
    assert.ok(turned.pose.heading < -30, `it only turned to ${turned.pose.heading}`);
    // The gyro tells the same as the world.
    const { w, y } = turned.robot.rotation;
    near(world.sensors().gyro.yaw, 2 * Math.atan2(y, w) * (180 / Math.PI), 0.1);
    world.free();
});

test("wheels turn to where the robot drives, and stop there without swinging", () => {
    const world = worldOf(DRIVER, { x: 6.5, y: 5, heading: 0 }, { game: EMPTY });
    const { pose, battery, modules } = run(world, DRIVER, 0.7, { stick: [-0.7, -0.7, 0] }); // ahead and to the left
    for (const { angle } of modules) near(angle, Math.PI / 4, 0.03);
    for (const { steerVelocity } of world.sensors().modules) near(steerVelocity, 0, 0.5);
    assert.ok(pose.x > 7 && pose.y > 5.5, `it only got to ${pose.x}, ${pose.y}`);
    assert.ok(battery.lowest > BROWNOUT, `the battery fell to ${battery.lowest} V`);
    world.free();
});

// After half a second, robot code turns all wheels by 90 degrees as Phoenix does, with 100 volts for each turn that is missing.
// Each `pause` seconds, it tells the voltages and then takes what it heard last. Returns how far the wheels got, in degrees.
function steerByRobotCode(pause) {
    const world = worldOf(DRIVER, { x: 6.5, y: 5, heading: 0 }, { game: EMPTY });
    const link = createRobotLink("DRIVE");
    const { steer, limits } = DRIVER.drive.modules[0];
    let [used, heard] = [{}, {}];
    const steerVoltage = (i, goal) => {
        const [position = 0, velocity = 0] = ["encoderPosition", "encoderVelocity"].map((name) => used[`>DRIVE/${i}/${name}`]);
        return limitedVoltage(steer, 100 * (goal - position), velocity * 2 * Math.PI, limits.steer, 12);
    };
    let farthest = 0;
    for (let time = pause; time < 1.5; time += pause) {
        const volts = Object.fromEntries(DRIVER.drive.modules.map((_, i) => [`<DRIVE/${i}/steerVoltage`, steerVoltage(i, time < 0.5 ? 0 : 0.25)]));
        used = heard;
        const passed = link.receive(JSON.stringify({ type: "SimDevice", device: "Monophonic World", data: { ...volts, "<time": time } }));
        if (passed > 0) world.step(link.voltages([]), passed);
        heard = JSON.parse(link.sensorMessages(world.sensors())[0]).data;
        farthest = Math.max(farthest, ...world.state().modules.map(({ angle }) => angle * (180 / Math.PI)));
    }
    for (const { angle } of world.state().modules) near(angle, Math.PI / 2, 0.03);
    world.free();
    return farthest;
}

test("wheels do not swing if robot code steers them, also if it answers late", () => {
    for (const pause of [0.004, 0.016]) {
        const farthest = steerByRobotCode(pause);
        assert.ok(farthest < 95, `with ${pause} s between two answers, they got to ${farthest} degrees`);
    }
});

test("the gyro counts whole turns", () => {
    const world = worldOf(DRIVER, { x: 8.27, y: 4, heading: 170 }, { game: EMPTY });
    const { pose } = run(world, DRIVER, 2, { stick: [0, 0, -0.6] });
    assert.ok(pose.heading > 360, `it is at ${pose.heading}`);
    world.free();
});

test("the walls hold the robot, and the charge station tilts below it", () => {
    const wall = worldOf(DRIVER, { x: 8.27, y: 6.5, heading: 0 }, { game: EMPTY });
    const { pose } = run(wall, DRIVER, 1.5, { stick: [-1, 0, 0] }); // to the left
    assert.ok(pose.y > 7 && pose.y < 8.01 - 0.4, `it stands at ${pose.y}`);
    wall.free();

    const world = worldOf(DRIVER, { x: 2.2, y: 2.74, heading: 0 }, { game: EMPTY });
    let [highest, steepest] = [0, 0];
    run(world, DRIVER, 2.2, { stick: [0, -0.6, 0], onStep({ robot, moving: [station] }) {
        highest = Math.max(highest, robot.position.y);
        steepest = Math.max(steepest, Math.abs(tiltOf(station[0].rotation)));
    } });
    assert.ok(highest > 0.2, `it only got ${highest} m up`);
    near(steepest, (15 * Math.PI) / 180, 0.01);
    world.free();
});

test("a robot can drive across a corner of the charge station, but not in from its end", () => {
    const across = worldOf(DRIVER, { x: 1.85, y: 2.74, heading: 0 }, { game: EMPTY });
    const { pose } = run(across, DRIVER, 3.5, { stick: [-0.8, -0.8, 0] });
    assert.ok(pose.x > 4 && pose.y > 5, `it is stuck at ${pose.x}, ${pose.y}`);
    across.free();

    const beside = worldOf(DRIVER, { x: 3.9, y: 5, heading: 0 }, { game: EMPTY });
    const { robot, pose: after } = run(beside, DRIVER, 1.5, { stick: [0.6, 0, 0] });
    assert.ok(after.y > 4.3 && robot.position.y < 0.05, `it is inside, at ${after.y}`);
    beside.free();
});

test("a robot pushes a cone, and everything is back after a reset", () => {
    const start = { x: 6, y: 8.01 / 2 - 1.87, heading: 0 };
    const world = worldOf(DRIVER, { ...start, y: 8.01 / 2 - 3.09 }); // a cone is in front of it
    const [before] = world.state().pieces;
    assert.equal(before.kind, "cone");
    const { pieces } = run(world, DRIVER, 1, { stick: [0, -0.7, 0] });
    assert.ok(pieces[0].position.x > before.position.x + 0.2, "the cone did not move");
    world.reset(start);
    const after = world.state();
    near(after.pose.x, start.x, 0.001);
    near(after.pieces[0].position.x, before.position.x, 0.001);
    world.free();
});

/* ---- Parts of the robot ---- */
const liftOf = (state) => state.mechanisms.find(({ id }) => id === "lift");

test("a lift moves with its voltage, stops at its end, and sinks without one", () => {
    const world = worldOf({ ...LIFTER, drive: null }, { x: 6.5, y: 4, heading: 0 }, { game: EMPTY, mesh: null });
    const half = run(world, { drive: null }, 0.3, { volts: { LIFT: 3 } });
    assert.ok(liftOf(half).travel > 0.1 && liftOf(half).travel < 1);
    near(world.sensors().mechanisms.LIFT.position, (liftOf(half).travel / 0.0254 / (2 * Math.PI)) * 10, 1e-6);
    const top = run(world, { drive: null }, 2, { volts: { LIFT: 6 } });
    near(liftOf(top).travel, 1.3, 0.01);
    assert.ok(liftOf(top).current > 50, "a motor that is held back takes a lot of current");
    const later = run(world, { drive: null }, 1.5); // the motors brake, but the weight slowly wins
    assert.ok(liftOf(later).travel < 1.27 && liftOf(later).travel > 1.1, `it is at ${liftOf(later).travel}`);
    world.free();
});

test("the arm of a robot does not go through the field", () => {
    const world = worldOf(LIFTER, { x: 3.2, y: 4.005 - 2.937, heading: 180 }, { game: EMPTY }); // in front of a column for cubes
    const volts = () => ({ LIFT: liftTo(world, 0.7) });
    run(world, LIFTER, 1, { volts });
    const { pose } = run(world, LIFTER, 2, { volts, stick: [0, 0.5, 0] });
    near(pose.x, 1.79, 0.03); // the bumpers touch the grid
    const down = run(world, LIFTER, 1.5, { volts: { LIFT: -3 } });
    near(liftOf(down).travel, 0.14, 0.05); // the claw lies on the middle shelf
    world.free();
});

test("a robot with a heavy arm in front of it stands still", () => {
    const world = worldOf(LIFTER, { x: 6.5, y: 4, heading: 0 }, { game: EMPTY });
    const volts = () => ({ LIFT: liftTo(world, 1) });
    const { pose: before } = run(world, LIFTER, 1.5, { volts });
    const { pose: after } = run(world, LIFTER, 2, { volts });
    near(after.x, before.x, 0.0005);
    near(after.heading, before.heading, 0.01);
    world.free();
});

// Rounded, as in CAD. A box would not show the problem.
const roundBumper = (halfWidth, low = 0.02) => ({
    shape: "hull",
    points: [halfWidth, -halfWidth].flatMap((z) => [[0.4, low], [0.4, 0.145], [0.443, 0.145], [0.443, low], [0.465, low + 0.012], [0.465, 0.133], [0.47, 0.06], [0.47, 0.12]].flatMap(([x, y]) => [x, y, z])),
});
test("a robot that touches the grid stays there", () => {
    const robot = { ...DRIVER, size: { ...DRIVER.size, length: 0.8 }, frameSolids: [roundBumper(0.19)] };
    const world = worldOf(robot, { x: 1.845, y: 0.7, heading: 180 }, { game: EMPTY });
    let fastest = 0;
    for (let i = 0; i < 400; i++) {
        world.reset({ x: 1.845 + (i % 7) * 0.002, y: 0.7 + i * 0.01, heading: 178 + (i % 5) });
        world.step({ mechanisms: {}, modules: [] }, STEP);
        fastest = Math.max(fastest, world.state().speed);
    }
    near(fastest, 0, 0.3);
});

test("the tape on the carpet does not stop a robot with low bumpers", () => {
    const robot = { ...DRIVER, size: { ...DRIVER.size, length: 0.8 }, frameSolids: [roundBumper(0.4, 0.006)] };
    for (const x of [5.2, 5.4]) {
        const world = worldOf(robot, { x, y: 4.73, heading: 182 }, { game: EMPTY });
        run(world, robot, 0.6, { stick: [0, 1, 0] });
        const { pose } = run(world, robot, 0.8); // it brakes hard on the tape, and its nose goes down
        near(pose.heading, 182, 1);
        world.free();
    }
});
