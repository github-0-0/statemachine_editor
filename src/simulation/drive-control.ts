// What robot code does for a swerve drive: turns the speeds that the robot should have into voltages for its modules, and
// works out those speeds from the gamepad or from where the robot should be. Pure.
import type { FieldPose } from "../core/path-drive.ts";
import { wrapAngle } from "../core/path-file.ts";
import { backVoltage, limitedVoltage, type Gearbox } from "./motors.ts";
import type { DriveCode } from "./project-code.ts";
import type { DriveDescription, ModuleDescription } from "./robot-description.ts";
import type { Gamepad } from "./robot-link.ts";
import type { SimulatedWorld, Voltages } from "./world.ts";

// Meters and radians per second, as seen from the robot. It turns to the left.
export interface RobotSpeeds {
    readonly forward: number;
    readonly left: number;
    readonly turn: number;
}

const DEADBAND = 0.05; // of a stick
const STEER_GAIN = 25; // radians per second for each radian that a wheel still has to turn
const STEER_FRICTION = 0.15; // volts. A little less than the gears need to move, or the wheel would swing
const LEAD = 0.02; // seconds between two poses of a path
const RADIANS = Math.PI / 180;
export const STILL: RobotSpeeds = { forward: 0, left: 0, turn: 0 };

// Seen from the robot instead of from the field.
function fromRobot(x: number, y: number, turn: number, heading: number): RobotSpeeds {
    const [cos, sin] = [Math.cos(heading * RADIANS), Math.sin(heading * RADIANS)];
    return { forward: x * cos + y * sin, left: y * cos - x * sin, turn };
}

/* ---- Modules ---- */
type Sensors = Pick<ReturnType<SimulatedWorld["sensors"]>, "modules" | "battery">;

const shaftSpeed = (turnsPerSecond: number, { ratio }: Gearbox) => (turnsPerSecond * 2 * Math.PI) / ratio;

// Turns the wheel to `angle`, the shorter way, because the wheel can also roll backwards. Returns how far it still has to
// turn and which way it rolls then. The motor slows itself down when it is faster than its voltage wants.
function steerTo(angle: number, { steer: gearbox, limits }: ModuleDescription, { encoderPosition, steerVelocity }: Sensors["modules"][number], battery: number) {
    const halfTurns = (angle - encoderPosition * 2 * Math.PI) / Math.PI;
    const error = (halfTurns - Math.round(halfTurns)) * Math.PI;
    const voltage = backVoltage(gearbox, STEER_GAIN * error) + Math.sign(error) * STEER_FRICTION;
    const steer = limitedVoltage(gearbox, voltage, shaftSpeed(steerVelocity, gearbox), limits.steer, battery);
    return { error, direction: Math.round(halfTurns) % 2 ? -1 : 1, steer };
}

export function moduleVoltages({ forward, left, turn }: RobotSpeeds, drive: DriveDescription, { modules: sensors, battery }: Sensors): Voltages["modules"] {
    const wanted = drive.modules.map(({ x, y }) => [forward - turn * y, left + turn * x] as const);
    const fastest = Math.max(drive.topSpeed, ...wanted.map(([a, b]) => Math.hypot(a, b)));
    const share = drive.topSpeed / fastest; // all wheels are slowed down together
    return wanted.map(([a, b], i) => {
        const { drive: gearbox, limits } = drive.modules[i];
        const limited = (voltage: number) => limitedVoltage(gearbox, voltage, shaftSpeed(sensors[i].driveVelocity, gearbox), limits.drive, battery);
        const speed = Math.hypot(a, b) * share;
        if (speed < 1e-3) return { drive: limited(0), steer: 0 };
        const { error, direction, steer } = steerTo(Math.atan2(b, a), drive.modules[i], sensors[i], battery);
        return { drive: limited(backVoltage(gearbox, speed / drive.wheelRadius) * direction * Math.cos(error)), steer };
    });
}

// All wheels point to the middle, so that nothing can push the robot away.
export const lockedVoltages = ({ modules }: DriveDescription, { modules: sensors, battery }: Sensors): Voltages["modules"] =>
    modules.map((module, i) => ({ drive: 0, steer: steerTo(Math.atan2(module.y, module.x), module, sensors[i], battery).steer }));

/* ---- Speeds ---- */
// How fast to drive and turn, for each stick position. It is the same as in TeleopDrive of the robot library, so that the robot
// drives here as it does with its code: the speed grows with the square of the stick, so that small moves are slow.
function stickSpeeds({ axes: [right = 0, back = 0, turnRight = 0] }: Gamepad, { topSpeed, turnRate }: DriveDescription) {
    const tilt = Math.hypot(right, back); // more than 1 in the corners
    const speed = tilt > DEADBAND ? Math.min(1, tilt) ** 2 * topSpeed : 0;
    const turn = Math.max(0, Math.abs(turnRight) - DEADBAND) / (1 - DEADBAND);
    return { away: (-back / (tilt || 1)) * speed, left: (-right / (tilt || 1)) * speed, turn: -Math.sign(turnRight) * turn * turnRate };
}

// Away from the driver is always forward, whichever way the robot faces. Without `isFieldCentric`, the robot's own front is.
export function gamepadSpeeds(gamepad: Gamepad, drive: DriveDescription, yaw: number, alliance: "blue" | "red", { speed = 1, isFieldCentric = true } = {}): RobotSpeeds {
    const { away, left, turn } = stickSpeeds(gamepad, drive);
    const heading = isFieldCentric ? yaw + (alliance === "red" ? 180 : 0) : 0;
    return fromRobot(away * speed, left * speed, turn * speed, heading);
}

// Follows poses, one every 0.02 s. A single pose is a point to go to.
export function createFollower(poses: readonly FieldPose[], { limits, gains, tolerance }: DriveCode) {
    let seconds = 0;
    let isThere = false;
    let speed = { x: 0, y: 0 };
    const at = (time: number) => poses[Math.min(poses.length - 1, Math.round(time / LEAD))];
    const isPath = poses.length > 1;
    // The speed towards a place, from which the robot can still stop there.
    const towards = (far: number) => Math.min(limits.speed, gains.place * far, Math.sqrt(2 * limits.acceleration * far));

    return {
        isThere: () => isThere,
        speeds(pose: FieldPose, passed: number): RobotSpeeds {
            seconds += passed;
            const [target, next] = [at(seconds), at(seconds + LEAD)];
            const [x, y, turn] = [target.x - pose.x, target.y - pose.y, wrapAngle(target.heading - pose.heading) * RADIANS];
            const far = Math.hypot(x, y);
            isThere = target === poses.at(-1) && far <= tolerance.place && Math.abs(turn) <= tolerance.turn;
            const pull = towards(far) / (far || 1);
            const wanted = { x: (next.x - target.x) / LEAD + x * pull, y: (next.y - target.y) / LEAD + y * pull };
            // A point can be far away, so the robot speeds up slowly. A path already does that.
            const change = Math.hypot(wanted.x - speed.x, wanted.y - speed.y);
            const share = isPath ? 1 : Math.min(1, (limits.acceleration * passed) / (change || 1));
            speed = { x: speed.x + (wanted.x - speed.x) * share, y: speed.y + (wanted.y - speed.y) * share };
            const turnSpeed = (wrapAngle(next.heading - target.heading) * RADIANS) / LEAD + gains.turn * turn;
            return fromRobot(speed.x, speed.y, Math.max(-limits.turnRate, Math.min(limits.turnRate, turnSpeed)), pose.heading);
        },
    };
}
export type Follower = ReturnType<typeof createFollower>;
