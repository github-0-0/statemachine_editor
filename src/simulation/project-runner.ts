// Moves the robot while no robot code is connected: runs the state machines of the project, controls the motors as their
// TalonFX would, and lets the gamepad drive what no state machine uses.
import type { FieldDescription } from "../games/game.ts";
import { poseFor } from "../games/sides.ts";
import { createFollower, gamepadSpeeds, lockedVoltages, moduleVoltages, STILL, type Follower } from "./drive-control.ts";
import { createMotorControl, type MotorControl } from "./motor-control.ts";
import type { DriveCode, DriveRequest, ProjectCode, StateCode } from "./project-code.ts";
import type { MechanismDescription, RobotDescription } from "./robot-description.ts";
import { isPressed } from "./gamepad.ts";
import type { Controls, Gamepad } from "./robot-link.ts";
import { createStateMachines, type StateMachines } from "./state-machines.ts";
import type { SimulatedWorld, Voltages } from "./world.ts";

const LOOP = 0.02; // seconds between two loops of the robot code
const NOTHING: Voltages = { mechanisms: {}, modules: [] };

const INTAKE = 6; // volts for the rollers of the intake, at most
type Sensors = ReturnType<SimulatedWorld["sensors"]>;

// Without state machines, the left trigger pulls a piece in and the right one pushes it out.
function intakeVoltages(gamepad: Gamepad, { intake }: RobotDescription): Voltages["mechanisms"] {
    const direction = Number(isPressed(gamepad, "leftTrigger")) - Number(isPressed(gamepad, "rightTrigger"));
    return intake ? { [intake.mechanism]: direction * INTAKE * intake.inward } : {};
}

/* ---- What a state machine uses ---- */
// The ids of the subsystems that a machine or one below it runs.
function subsystemsOf(code: ProjectCode, machineId: string | null): Set<string> {
    const machine = code.machines.find(({ id }) => id === machineId);
    const idsOf = (key: "substates" | "machines") => machine?.states.flatMap((state: StateCode) => Object.keys(state[key])) ?? [];
    return new Set([...idsOf("substates"), ...idsOf("machines").flatMap((id) => [...subsystemsOf(code, id)])]);
}

/* ---- The drive ---- */
function createDriveRunner(code: DriveCode, robot: RobotDescription, field: FieldDescription, world: SimulatedWorld) {
    let request: DriveRequest = { type: "still" };
    let follower: Follower | null = null;
    return {
        isDone: () => !follower || follower.isThere(),
        set(next: DriveRequest, { alliance }: Controls) {
            request = next;
            const poses = next.type === "along" ? next.poses.map((pose) => (next.isMirrored ? poseFor(alliance, pose, field) : pose)) : null;
            follower = poses && createFollower(poses, code);
        },
        voltages({ gamepad, alliance }: Controls, sensors: Sensors, seconds: number): Voltages["modules"] {
            const { drive } = robot;
            if (!drive) return [];
            if (request.type === "locked") return lockedVoltages(drive, sensors);
            const speeds = follower ? follower.speeds(world.pose(), seconds)
                : request.type === "gamepad" ? gamepadSpeeds(gamepad, drive, sensors.gyro.yaw, alliance, request) : STILL;
            return moduleVoltages(speeds, drive, sensors);
        },
    };
}

/* ---- Everything ---- */
// `code` is null if only the gamepad moves the robot.
export function createProjectRunner(code: ProjectCode | null, robot: RobotDescription, field: FieldDescription, world: SimulatedWorld) {
    const described = new Map<string, MechanismDescription>(robot.mechanisms.map((mechanism) => [mechanism.id, mechanism]));
    const motors = new Map<string, MotorControl>();
    for (const motor of code?.motors ?? []) {
        const mechanism = described.get(motor.id);
        if (mechanism) motors.set(motor.id, createMotorControl(motor, mechanism.gearbox));
    }
    const requests = new Map(code?.motors.map(({ id, requests: byId }) => [id, byId]));
    const drive = code?.drive ? createDriveRunner(code.drive, robot, field, world) : null;
    let machines: StateMachines | null = null;
    let startedMode: Controls["mode"] | null = null; // null while the robot is disabled
    let topId: string | null = null; // the machine that runs
    let used: ReadonlySet<string> = new Set(); // the subsystems that it runs
    let controls: Controls | null = null;
    let sinceLoop = 0;

    // In each motor of a subsystem.
    const currentOf = (id: string) => {
        const mechanism = described.get(id);
        return mechanism ? Math.abs(world.currentOf(mechanism.name)) / mechanism.gearbox.count : 0;
    };
    const create = (from: ProjectCode) => createStateMachines(from.machines, {
        isPressed: (name) => isPressed(controls!.gamepad, name),
        isTripped: (sensorId) => controls!.sensors.find(({ id }) => id === sensorId)?.isTripped ?? false,
        hasTarget: (sensorId) => world.cameras().some(({ id, seen }) => id === sensorId && seen.length > 0),
        isNear: (id, tolerance) => motors.get(id)?.isNear(tolerance) ?? true, // what is not simulated is never waited for
        amperes: currentOf,
        isDone: (id) => (id === from.drive?.id ? drive!.isDone() : motors.get(id)?.isNear() ?? true),
        enter(id, substateId) {
            if (id === from.drive?.id) drive!.set(from.drive.requests[substateId] ?? { type: "still" }, controls!);
            else motors.get(id)?.set(requests.get(id)?.[substateId] ?? { type: "neutral" });
        },
    });

    // The machine of this mode starts each time the robot is enabled in it, as in the robot code.
    function startMachine(mode: Controls["mode"]) {
        if (!code || mode === startedMode) return;
        startedMode = mode;
        topId = code.topIds[mode];
        used = subsystemsOf(code, topId);
        machines ??= create(code);
        if (topId) machines.start(topId);
    }

    function motorVoltages({ mechanisms, battery }: Sensors, seconds: number): Voltages["mechanisms"] {
        return Object.fromEntries([...used].flatMap((id) => {
            const mechanism = described.get(id);
            const motor = motors.get(id);
            return mechanism && motor ? [[mechanism.name, motor.volts(mechanisms[mechanism.name], battery, seconds)]] : [];
        }));
    }

    function voltagesByHand({ gamepad, alliance }: Controls, sensors: Sensors) {
        return robot.drive ? moduleVoltages(gamepadSpeeds(gamepad, robot.drive, sensors.gyro.yaw, alliance), robot.drive, sensors) : [];
    }

    return {
        // The voltages for the next step of the world, which takes `seconds`.
        voltages(next: Controls | null, seconds: number): Voltages {
            controls = next;
            if (!controls?.isEnabled) {
                startedMode = null;
                return NOTHING;
            }
            startMachine(controls.mode);
            sinceLoop += seconds;
            if (topId && sinceLoop >= LOOP) {
                machines!.step(topId, sinceLoop);
                sinceLoop = 0;
            }
            const sensors = world.sensors();
            return {
                mechanisms: { ...intakeVoltages(controls.gamepad, robot), ...motorVoltages(sensors, seconds) },
                modules: drive && used.has(code!.drive!.id) ? drive.voltages(controls, sensors, seconds) : voltagesByHand(controls, sensors),
            };
        },
        // Starts from the beginning when the robot is enabled the next time.
        restart() {
            [machines, startedMode, topId, used] = [null, null, null, new Set()];
        },
        // Of each machine that was started, by the ids.
        states: () => machines?.states() ?? {},
    };
}
export type ProjectRunner = ReturnType<typeof createProjectRunner>;
