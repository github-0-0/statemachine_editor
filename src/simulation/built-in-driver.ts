// Drives the simulated robot with the gamepad while no robot code is connected, to try the field, the drive and the intake.
import type { IntakeDescription } from "./intake.ts";
import type { Gamepad } from "./robot-link.ts";
import type { DriveDescription } from "./robot-description.ts";
import type { SimulatedWorld, Voltages } from "./world.ts";

const DEADBAND = 0.08;
const FULL = 10; // volts for the drive motors, at most
const STEER_GAIN = 25; // volts for each radian
const STEER_DAMPING = 0.4; // volts for each turn of the steer motor in a second, against swinging

const INTAKE = 6; // volts for the roller of the intake, at most
const [LEFT_TRIGGER, RIGHT_TRIGGER] = [4, 5]; // of the axes

const withDeadband = (value = 0) => (Math.abs(value) < DEADBAND ? 0 : value);

// The left trigger pulls a piece in, the right one pushes it out.
export const intakeWithGamepad = ({ axes }: Gamepad, { mechanism, inward }: IntakeDescription): Voltages["mechanisms"] =>
    ({ [mechanism]: (withDeadband(axes[LEFT_TRIGGER]) - withDeadband(axes[RIGHT_TRIGGER])) * INTAKE * inward });

// Away from the driver is always forward, whichever way the robot faces.
export function driveWithGamepad({ axes }: Gamepad, { modules }: DriveDescription, world: SimulatedWorld, alliance: "blue" | "red"): Voltages["modules"] {
    const [left, away, turnRight] = [-withDeadband(axes[0]), -withDeadband(axes[1]), withDeadband(axes[2])];
    const { gyro, modules: sensors } = world.sensors();
    const heading = (gyro.yaw * Math.PI) / 180 + (alliance === "red" ? Math.PI : 0);
    const [forward, sideways] = [away * Math.cos(heading) + left * Math.sin(heading), left * Math.cos(heading) - away * Math.sin(heading)];
    const reach = Math.max(...modules.map(({ x, y }) => Math.hypot(x, y)));
    const wanted = modules.map(({ x, y }) => [forward + (turnRight * y) / reach, sideways - (turnRight * x) / reach] as const);
    const fastest = Math.max(1, ...wanted.map(([a, b]) => Math.hypot(a, b)));
    return wanted.map(([a, b], i) => {
        const speed = Math.hypot(a, b) / fastest;
        const { encoderPosition, steerVelocity } = sensors[i];
        const halfTurns = (Math.atan2(b, a) - encoderPosition * 2 * Math.PI) / Math.PI;
        const error = (halfTurns - Math.round(halfTurns)) * Math.PI; // the wheel can also roll backwards
        const direction = Math.round(halfTurns) % 2 ? -1 : 1;
        if (!speed) return { drive: 0, steer: -STEER_DAMPING * steerVelocity };
        return { drive: speed * FULL * direction * Math.cos(error), steer: STEER_GAIN * error - STEER_DAMPING * steerVelocity };
    });
}
