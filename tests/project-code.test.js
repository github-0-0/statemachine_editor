// What the field simulation does without robot code: it runs the state machines of the project, and controls the motors with
// their gains.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boardOf } from "../src/core/boards.ts";
import { restoreGraph } from "../src/core/project.ts";
import * as store from "../src/core/store.ts";
import { createFollower, gamepadSpeeds } from "../src/simulation/drive-control.ts";
import { driverGamepad } from "../src/simulation/gamepad.ts";
import { createMotorControl } from "../src/simulation/motor-control.ts";
import { rotorInertia, speedAfter } from "../src/simulation/motors.ts";
import { describeCode } from "../src/simulation/project-code.ts";
import { createProjectRunner } from "../src/simulation/project-runner.ts";
import { describeRobot } from "../src/simulation/robot-description.ts";
import { createStateMachines } from "../src/simulation/state-machines.ts";
import { javaProjectWithDrive } from "./java-project.js";
import { DRIVER, EMPTY, STEP, worldOf } from "./simulated-robot.js";

const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not about ${expected}`);
const ANY = { autonomous: "", teleop: "" };

/* ---- Reading a project ---- */
test("a project becomes plain data with the units of a TalonFX", () => {
    restoreGraph(javaProjectWithDrive);
    const code = describeCode(boardOf, ANY);
    assert.deepEqual(structuredClone(code), code); // it goes to a worker
    assert.deepEqual(code.topIds, { autonomous: "auto", teleop: "teleop" });

    const [elevator, arm, roller] = ["elevator", "arm", "roller"].map((id) => code.motors.find((motor) => motor.id === id));
    assert.deepEqual(elevator.requests.eOff, { type: "neutral" });
    const { setpoint, ...score } = elevator.requests.eScore;
    near(setpoint, 55.5 / (2 * Math.PI), 1e-9); // its sprocket has a radius of 1 in
    assert.deepEqual(score, { type: "position", unit: "volts", isProfiled: true, feedforward: -0.25 });
    assert.equal(elevator.gains.kP, 10);
    assert.deepEqual(elevator.limits, { stator: 40, supply: Infinity });
    assert.equal(elevator.isBraking, true);
    assert.equal(arm.gains.isArm, true);
    near(arm.requests.aScore.setpoint, 60 / 360, 1e-9);
    assert.equal(arm.requests.aHome.unit, "amps");
    assert.deepEqual(arm.requests.aWiggle, { type: "neutral" }, "robot code is not known here");
    assert.deepEqual(roller.requests.rIn, { type: "velocity", unit: "volts", setpoint: 20, isProfiled: false, feedforward: 0 });
    near(roller.tolerance.velocity, 0.5, 1e-9);

    assert.deepEqual(code.drive.requests.dSlow, { type: "gamepad", speed: 0.3, isFieldCentric: false });
    assert.deepEqual(code.drive.requests.dLock, { type: "locked" });
    assert.deepEqual(code.drive.requests.dPoint, { type: "along", poses: [{ x: 1.2, y: 7.05, heading: -54 }], isMirrored: true });
});

test("the ways of a board become transitions, and a decision goes first", () => {
    restoreGraph(javaProjectWithDrive);
    const { machines } = describeCode(boardOf, ANY);
    const main = machines.find(({ id }) => id === "main");
    assert.equal(main.states.find(({ isDefault }) => isDefault).id, "mDefault");
    assert.deepEqual(main.states.find(({ id }) => id === "mScore").awaited.toSorted(), ["arm", "elevator"]);
    assert.deepEqual(main.transitions.filter(({ from }) => from === "mHold").map(({ to }) => to), ["mScore", "mDefault"]);

    const ways = main.transitions.find(({ from, to }) => from === "mIntake" && to === "mHold").ways;
    const typesOf = (way) => way.map(({ condition, isInverted }) => (isInverted ? "!" : "") + condition.type).join(" ");
    assert.deepEqual(ways.map(typesOf).toSorted(), ["current never", "never", "sensor", "sensor near"]); // a NOT of what nobody knows is not true
    assert.equal(ways.find((way) => typesOf(way) === "sensor")[0].hold, 0.1);
});

/* ---- State machines ---- */
const check = (condition, others) => ({ condition, isInverted: false, hold: 0, ...others });
const button = (name) => check({ type: "button", button: name });
const state = (id, others) => ({ id, name: id, isDefault: false, machines: {}, substates: {}, awaited: [], ...others });
const way = (from, to, ...checks) => ({ from, to, ways: [checks] });

const stateIds = (running) => Object.fromEntries(Object.entries(running.states()).map(([id, { stateId }]) => [id, stateId]));

// `seen` can be changed while it runs: the pressed buttons and the subsystems that are where they should be.
function start(machines, top) {
    const seen = { pressed: new Set(), done: new Set(), amperes: 0, entered: [] };
    const running = createStateMachines(machines, {
        isPressed: (name) => seen.pressed.has(name), isTripped: () => false, isNear: () => false, amperes: () => seen.amperes,
        isDone: (id) => seen.done.has(id), enter: (id, substate) => seen.entered.push(`${id} ${substate}`),
    });
    running.start(top);
    const wait = (seconds) => { for (let time = 0; time < seconds - 1e-9; time += 0.02) running.step(top, 0.02); return stateIds(running); };
    return { seen, wait, running };
}

test("a state is left only when it is finished, and a trigger can have to hold", () => {
    const { seen, wait } = start([{
        id: "m", name: "M",
        states: [state("home", { isDefault: true, substates: { arm: "down" }, awaited: ["arm"] }), state("up", { substates: { arm: "up" } })],
        transitions: [way("home", "up", button("a")), way("up", "home", check({ type: "current", subsystemId: "arm", amps: 30 }, { hold: 0.1 }))],
    }], "m");
    assert.deepEqual(seen.entered, ["arm down"]);
    seen.pressed.add("a");
    assert.equal(wait(0.1).m, "home");
    seen.done.add("arm");
    assert.equal(wait(0.02).m, "up");
    assert.deepEqual(seen.entered, ["arm down", "arm up"]);
    seen.pressed.clear();

    seen.amperes = 40;
    assert.equal(wait(0.08).m, "up");
    seen.amperes = 0; // it starts again
    wait(0.02);
    seen.amperes = 40;
    assert.equal(wait(0.08).m, "up");
    assert.equal(wait(0.06).m, "home");
});

test("a timer counts from when the state is entered, and the machine tells what the way out still waits for", () => {
    const { seen, wait, running } = start([{
        id: "m", name: "M",
        states: [state("home", { isDefault: true, substates: { arm: "down" }, awaited: ["arm"] }), state("up")],
        transitions: [way("home", "up", check({ type: "timer", seconds: 0.5 }))],
    }], "m");
    assert.equal(wait(0.6).m, "home", "the timer is over, but the arm still moves");
    const { seconds, awaited } = running.states().m;
    near(seconds, 0.6, 1e-9);
    assert.deepEqual(awaited, ["arm"]);
    seen.done.add("arm");
    assert.deepEqual(running.states().m.awaited, []);
    assert.equal(wait(0.02).m, "up");
});

test("a machine goes the shortest way to what the one above wants, and only then it is finished", () => {
    const decision = (id) => check({ type: "decision", id });
    const main = {
        id: "main", name: "MAIN",
        states: [state("rest", { isDefault: true }), state("ready"), state("score"), state("detour")],
        transitions: [way("rest", "ready", decision("toReady")), way("rest", "detour", decision("toDetour")), way("detour", "ready", decision("back")), way("ready", "score", decision("toScore"), check({ type: "timer", seconds: 0.1 }))],
    };
    const top = {
        id: "top", name: "TOP",
        states: [state("idle", { isDefault: true, machines: { main: "rest" }, awaited: ["main"] }), state("go", { machines: { main: "score" }, awaited: ["main"] }), state("end")],
        transitions: [way("idle", "go", button("y")), way("go", "end", check({ type: "finished" }))],
    };
    const { seen, wait } = start([main, top], "top");
    assert.deepEqual(wait(0.2), { main: "rest", top: "idle" }); // without a target, no decision is open
    seen.pressed.add("y");
    wait(0.02);
    assert.deepEqual(wait(0.04), { main: "ready", top: "go" });
    assert.deepEqual(wait(0.2), { main: "score", top: "end" });
});

/* ---- Motors ---- */
const ARM = { model: "X60", count: 1, ratio: 50 };
const motorCode = (gains, others) => ({
    id: "arm", name: "ARM", gains: { kP: 0, kI: 0, kD: 0, kS: 0, kV: 0, kA: 0, kG: 0, isArm: false, ...gains },
    cruiseVelocity: 0.5, acceleration: 2, limits: { stator: Infinity, supply: Infinity }, isBraking: true, tolerance: { position: 0.01, velocity: 0.1 }, requests: {}, ...others,
});
// Turns a flywheel with these gains. Returns where it was after each step, in turns.
function control(code, request, seconds) {
    const motor = createMotorControl(code, ARM);
    motor.set(request);
    let [position, speed] = [0, 0];
    const path = [];
    for (let time = 0; time < seconds; time += STEP) {
        const volts = motor.volts({ position: position * ARM.ratio, velocity: (speed * ARM.ratio) / (2 * Math.PI) }, 12, STEP);
        speed = speedAfter(ARM, volts, speed, 0, 0.5 + rotorInertia(ARM), STEP);
        position += (speed * STEP) / (2 * Math.PI);
        path.push({ position, turns: speed / (2 * Math.PI), volts });
    }
    return { path, motor };
}
const toward = (setpoint, others) => ({ type: "position", unit: "volts", setpoint, isProfiled: false, feedforward: 0, ...others });

test("gains bring a mechanism to its setpoint", () => {
    const { path, motor } = control(motorCode({ kP: 100, kD: 3 }), toward(0.25), 1.5);
    near(path.at(-1).position, 0.25, 0.003);
    assert.equal(motor.isNear(), true);
    motor.set(toward(1));
    assert.equal(motor.isNear(), false);
    assert.equal(motor.isNear(2), true, "a trigger can have its own tolerance");
});

test("a move with a profile keeps to its speed and acceleration", () => {
    const { path } = control(motorCode({ kP: 200, kV: 6 }), toward(1, { isProfiled: true }), 3);
    near(path.at(-1).position, 1, 0.003);
    near(Math.max(...path.map(({ turns }) => turns)), 0.5, 0.05);
    near(path[Math.round(0.125 / STEP)].turns, 0.25, 0.06); // 2 turns/s² for an eighth of a second
    assert.ok(path.findIndex(({ position }) => position > 0.99) * STEP > 2, "it is faster than its profile");
});

test("the limit of the current is a limit of the force", () => {
    const reached = (changes) => control(motorCode({ kP: 1000 }, { limits: { stator: Infinity, supply: Infinity, ...changes } }), toward(1), 0.1).path.at(-1).position;
    const free = reached({});
    for (const limit of ["stator", "supply"]) assert.ok(reached({ [limit]: 20 }) < free / 2, `${limit}: ${reached({ [limit]: 20 })} instead of ${free}`);
    const torque = control(motorCode({}), { type: "output", unit: "amps", value: 10 }, 0.2).path;
    near(torque.at(-1).turns / torque[24].turns, 2, 0.1); // a steady torque speeds it up evenly
});

/* ---- The drive ---- */
// As TeleopDrive of the robot library has it.
test("the sticks mean the same speeds as in the robot code", () => {
    const { topSpeed, turnRate } = DRIVER.drive;
    const speedsAt = (...axes) => gamepadSpeeds({ axes, buttons: [] }, DRIVER.drive, 0, "blue");
    near(speedsAt(0, -1, 0).forward, topSpeed, 1e-9);
    near(speedsAt(0, -0.5, 0).forward, topSpeed / 4, 1e-9);
    const { forward, left } = speedsAt(-1, -1, 0);
    near(Math.hypot(forward, left), topSpeed, 1e-9);
    near(forward, left, 1e-9);
    near(speedsAt(0, 0, -1).turn, turnRate, 1e-9);
    near(speedsAt(0, 0, 0.525).turn, -turnRate / 2, 1e-9);
    assert.deepEqual(Object.values(speedsAt(0.03, 0.03, 0.05)).map(Math.abs), [0, 0, 0]);
});

test("away from the driver is the same for both alliances", () => {
    const stick = { axes: [0, -1, 0, 0, 0, 0], buttons: [] };
    const blue = gamepadSpeeds(stick, DRIVER.drive, 0, "blue");
    assert.ok(blue.forward > 3);
    const red = gamepadSpeeds(stick, DRIVER.drive, 0, "red");
    near(red.forward, -blue.forward, 1e-9);
    near(gamepadSpeeds(stick, DRIVER.drive, 90, "blue").left, -blue.forward, 1e-9);
    near(gamepadSpeeds(stick, DRIVER.drive, 90, "red", { isFieldCentric: false, speed: 0.5 }).forward, blue.forward / 2, 1e-9);
});

test("a robot drives to a point and stops there", () => {
    const code = { limits: { speed: 4, acceleration: 3, turnRate: 5 }, gains: { place: 3, turn: 7 }, tolerance: { place: 0.05, turn: 0.04 } };
    const follower = createFollower([{ x: 3, y: 1, heading: 170 }], code);
    let pose = { x: 1, y: 1, heading: -170 };
    let fastest = 0;
    for (let time = 0; time < 3; time += 0.02) {
        const { forward, left, turn } = follower.speeds(pose, 0.02);
        const angle = (pose.heading * Math.PI) / 180;
        fastest = Math.max(fastest, Math.hypot(forward, left));
        pose = {
            x: pose.x + (forward * Math.cos(angle) - left * Math.sin(angle)) * 0.02, y: pose.y + (forward * Math.sin(angle) + left * Math.cos(angle)) * 0.02,
            heading: pose.heading + (turn * 180 / Math.PI) * 0.02,
        };
    }
    near(pose.x, 3, 0.05);
    near(pose.y, 1, 0.01);
    near(pose.heading, -190, 2); // the shorter way
    assert.ok(follower.isThere() && fastest < 2.6, `it drove ${fastest} m/s`);
});

/* ---- Everything together ---- */
const motor = (id, name, config) => ({ id, kind: "motor", name, model: "X60", color: "blue", port: 1, config });
const voltage = (id, name, setpoint) => ({ id, name, source: "template", templateId: "talonfx.position_voltage", params: { setpoint, enableFOC: true, feedforward: 0, slot: 0 } });
const pressed = (id, machineId, buttonName) => ({ id, kind: "trigger", machineId, name: id, source: "template", templateId: "button", params: { controllerPort: 0, buttonName, debounceSec: 0 } });
const LIFTING = JSON.stringify({
    format: "monophonic-project", version: 6, notBlocks: [],
    items: [
        { id: "teleop", kind: "machine", name: "TELEOP" },
        motor("liftMotor", "LIFT", { "Feedback.SensorToMechanismRatio": 10, "Slot0.kP": 30, "Slot0.kG": 0.3 }),
        { id: "lift", kind: "subsystem", name: "LIFT", motorId: "liftMotor", unitBasis: "in", positionTolerance: 0.5,
            simulation: { mechanism: "elevator", params: { sprocketRadius: 1, minHeight: 0, maxHeight: 40, carriageMass: 10 } }, substates: [voltage("down", "DOWN", 0), voltage("up", "UP", 20)] },
        { id: "home", kind: "state", machineId: "teleop", name: "DEFAULT", assignments: { lift: "down" } },
        { id: "high", kind: "state", machineId: "teleop", name: "HIGH", assignments: { lift: "up" } },
        pressed("toHigh", "teleop", "y"), pressed("toHome", "teleop", "x"),
    ],
    nodes: ["home", "toHigh", "high", "toHome"].map((itemId, i) => ({ id: `n-${itemId}`, itemId, position: [0, 40 * i], notSide: null })),
    arrows: [["home", "toHigh"], ["toHigh", "high"], ["high", "toHome"], ["toHome", "home"]].map(([from, to], i) => ({ id: `a${i}`, startNodeId: `n-${from}`, endNodeId: `n-${to}`, waypoints: [] })),
});

test("without robot code, a button moves the robot through its state machines", () => {
    restoreGraph(LIFTING);
    const { robot, problems } = describeRobot(50, null);
    assert.deepEqual(problems, ["The project has no swerve drive, so the robot stands still"]);
    const world = worldOf(robot, { x: 6, y: 4, heading: 0 }, { game: EMPTY, mesh: null });
    const runner = createProjectRunner(describeCode(boardOf, ANY), robot, EMPTY.field, world);
    const actions = new Set();
    const play = (seconds, isEnabled = true) => {
        for (let time = 0; time < seconds; time += STEP) {
            world.step(runner.voltages({ isEnabled, mode: "teleop", alliance: "blue", gamepad: driverGamepad(null, actions), sensors: [] }, STEP), STEP);
        }
        return { state: runner.states().teleop?.stateId, height: world.state().mechanisms[0].travel / 0.0254 };
    };
    const press = (action) => { actions.add(action); play(0.06); actions.delete(action); };

    assert.equal(play(0.2, false).state, undefined, "the machines start when the robot is enabled");
    assert.equal(play(0.2).state, "home");
    press("y");
    const { state: now, height } = play(1.5);
    assert.equal(now, "high");
    near(height, 20, 0.5);
    press("x");
    near(play(1.5).height, 0, 0.5);
    press("y");
    play(0.5);
    runner.restart();
    assert.equal(play(1.5).state, "home");

    press("y");
    assert.equal(play(0.1).state, "high");
    play(0.1, false);
    assert.equal(play(0.1).state, "home", "as in the robot code, the machine starts each time the robot is enabled");
    world.free();
    store.replaceAll([]);
});
