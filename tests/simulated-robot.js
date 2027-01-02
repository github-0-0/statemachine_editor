// Robots of boxes for the field simulation: one that only drives, one with two rollers in front of its bumpers, and one with
// a lift and a claw. The claw hangs from a boom and holds a piece from above.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import RAPIER from "@dimforge/rapier3d-compat";
import { CHARGED_UP } from "../src/games/2023/index.ts";
import { HEIGHTS } from "../src/games/2023/pieces.ts";
import { fullIntake, spinsOf } from "../src/core/intake.ts";
import { readFieldMesh } from "../src/simulation/field-mesh.ts";
import { gamepadSpeeds, moduleVoltages } from "../src/simulation/drive-control.ts";
import { createWorld } from "../src/simulation/world.ts";

await RAPIER.init();
export { RAPIER };
export function meshOf({ field: { model } }) {
    const file = readFileSync(fileURLToPath(model));
    return readFieldMesh(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
}
export const FIELD = meshOf(CHARGED_UP);
export const STEP = 0.004;
export const EMPTY = { ...CHARGED_UP, staged: [] }; // without pieces on the field

const box = (x, y, z, at) => ({ shape: "box", size: { x, y, z }, at });
const gearbox = (ratio, count = 1, model = "X60") => ({ model, count, ratio });
const limits = { drive: { stator: 120, supply: 70 }, steer: { stator: 60, supply: 70 } };
const moduleAt = (x, y) => ({ x, y, drive: gearbox(6.75), steer: gearbox(21.4), limits });

export const DRIVER = {
    size: { length: 0.85, width: 0.85, offsetX: 0, offsetY: 0 }, mass: 60, mechanisms: [], bodies: [], frameSolids: [], cameras: [], intake: null,
    drive: { name: "DRIVE", wheelRadius: 0.0508, coupleRatio: 3.57, topSpeed: 4.5, turnRate: 1.5 * Math.PI, modules: [moduleAt(0.25, 0.25), moduleAt(0.25, -0.25), moduleAt(-0.25, 0.25), moduleAt(-0.25, -0.25)] },
};

const LIFT = {
    id: "lift", name: "LIFT", type: "elevator", gearbox: gearbox(10, 2), range: [0, 1.3], radius: 0.0254,
    mass: 5, inertia: 5 * 0.0254 ** 2, gravity: 5 * 9.81 * 0.0254, reach: 0,
};
export const CLAW = {
    id: "claw", name: "CLAW", type: "roller", gearbox: gearbox(1, 1, "X44"), range: [-Infinity, Infinity], radius: 1, mass: 0, inertia: 0.0006, gravity: 0, reach: 0,
};
export const REACH = 1.1; // meters from the middle of the robot to its claw
const ROLLERS = { height: 0.45, apart: 0.09, above: 0.06, radius: 0.025, width: 0.3 }; // two pairs, one above the other

const rollerAt = (side, level) => ({
    part: "Carriage", position: { x: REACH + (side * ROLLERS.apart) / 2, y: ROLLERS.height + (level * ROLLERS.above) / 2, z: 0 }, axis: { x: 0, y: 0, z: 1 },
    radius: ROLLERS.radius, width: ROLLERS.width, spin: -side, ratio: 1,
});
export const LIFTER = {
    ...DRIVER, mechanisms: [LIFT, CLAW],
    bodies: [{
        name: "Carriage", parent: null,
        joint: { mechanism: "LIFT", motion: "linear", axis: { x: 0, y: 1, z: 0 }, pivot: { x: 0, y: 0, z: 0 }, scale: 1, offset: 0 },
        solids: [box(REACH, 0.04, 0.1, { x: REACH / 2, y: 0.7, z: 0 }), ...[-1, 1].map((side) => box(0.2, 0.3, 0.01, { x: REACH, y: 0.56, z: side * 0.17 }))],
    }],
    intake: { mechanism: "CLAW", inward: 1, rollers: [-1, 1].flatMap((level) => [rollerAt(1, level), rollerAt(-1, level)]) },
};

// A robot whose rollers are not chosen yet: two upright ones in front of its bumpers.
const toView = ([x, y, z]) => ({ x, y: z, z: -y });
const standardRollers = fullIntake({}, DRIVER.size).rollers;
const spins = spinsOf(standardRollers, [0, 0, 0.3]);
export const COLLECTOR = {
    ...DRIVER, mechanisms: [CLAW],
    intake: { mechanism: "CLAW", inward: 1, rollers: standardRollers.map(({ part, position, axis, radius, width }, i) =>
        ({ part, position: toView(position), axis: toView(axis), radius, width, spin: spins[i], ratio: 1 })) },
};

export const standing = (kind, x, z) => ({ kind, position: { x, y: HEIGHTS[kind] / 2, z }, rotation: { x: 0, y: 0, z: 0, w: 1 } });

export const worldOf = (robot, start, others) => createWorld(RAPIER, { game: CHARGED_UP, mesh: FIELD, robot, start, ...others });

// Runs a world for some seconds. `stick` is [right, back, turn right], as the axes of a gamepad, and `volts` are those of the
// mechanisms, or a function that says them for each step.
export function run(world, robot, seconds, { stick = [0, 0, 0], volts = {}, onStep = () => {} } = {}) {
    for (let time = 0; time < seconds; time += STEP) {
        const sensors = world.sensors();
        const wheels = robot.drive ? moduleVoltages(gamepadSpeeds({ axes: stick, buttons: [] }, robot.drive, sensors.gyro.yaw, "blue"), robot.drive, sensors) : [];
        world.step({ mechanisms: typeof volts === "function" ? volts() : volts, modules: wheels }, STEP);
        onStep(world.state());
    }
    return world.state();
}

// The voltage that brings the lift to a height and keeps it there.
export function liftTo(world, height) {
    const { travel } = world.state().mechanisms.find(({ id }) => id === LIFT.id);
    return Math.max(-3, Math.min(6, 0.35 + 30 * (height - travel)));
}
