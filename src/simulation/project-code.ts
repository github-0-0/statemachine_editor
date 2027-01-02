// What the state machines of the open project do, as plain data for the worker of the simulation. It is what the exported
// Java code does, without the code that a project leaves to robot code. Positions are in turns of a mechanism, and speeds in
// turns per second, as a TalonFX counts them.
import { isDefaultState } from "../core/default-state.ts";
import { pathsOn, type Path, type Step } from "../core/java/paths.ts";
import { measuredBy } from "../core/java/subsystems.ts";
import { machineTree, statesOf } from "../core/machines.ts";
import * as store from "../core/store.ts";
import { isSwerve } from "../core/swerve.ts";
import type { Boards, Machine, Params, State, Substate, Subsystem, Trigger, UnitBasis } from "../core/types.ts";
import { fieldPlaceOf } from "../preview/field-place.ts";
import type { FieldPose } from "../core/path-drive.ts";
import type { CurrentLimits } from "./motors.ts";
import { currentLimitsOf } from "./robot-description.ts";

/* ---- Subsystems ---- */
export type Measured = "position" | "velocity";
// What a substate tells a motor.
export type MotorRequest =
    | { readonly type: "neutral" }
    | { readonly type: "output"; readonly unit: "volts" | "amps"; readonly value: number }
    | { readonly type: Measured; readonly unit: "volts" | "amps"; readonly setpoint: number; readonly isProfiled: boolean; readonly feedforward: number };
export interface Gains {
    readonly kP: number;
    readonly kI: number;
    readonly kD: number;
    readonly kS: number;
    readonly kV: number;
    readonly kA: number;
    readonly kG: number;
    readonly isArm: boolean; // whether kG is for a horizontal arm
}
export interface MotorCode {
    readonly id: string;
    readonly name: string;
    readonly gains: Gains;
    readonly cruiseVelocity: number;
    readonly acceleration: number;
    readonly limits: CurrentLimits;
    readonly isBraking: boolean; // while it is neutral
    readonly tolerance: Readonly<Record<Measured, number>>;
    readonly requests: Readonly<Record<string, MotorRequest>>; // by the ID of the substate
}
// What a substate tells the swerve drive. `poses` are where it should be, one after the other. A single one is a point.
export type DriveRequest =
    | { readonly type: "gamepad"; readonly speed: number; readonly isFieldCentric: boolean }
    | { readonly type: "still" } | { readonly type: "locked" }
    | { readonly type: "along"; readonly poses: readonly FieldPose[]; readonly isMirrored: boolean };
export interface DriveCode {
    readonly id: string;
    readonly name: string;
    readonly limits: { readonly speed: number; readonly acceleration: number; readonly turnRate: number }; // m/s, m/s² and radians per second
    readonly gains: { readonly place: number; readonly turn: number };
    readonly tolerance: { readonly place: number; readonly turn: number }; // meters and radians
    readonly requests: Readonly<Record<string, DriveRequest>>;
}

/* ---- State machines ---- */
export type Condition =
    | { readonly type: "button"; readonly button: string }
    | { readonly type: "sensor"; readonly sensorId: string; readonly isInverted: boolean }
    | { readonly type: "target"; readonly sensorId: string } // a camera sees an AprilTag
    | { readonly type: "near"; readonly subsystemId: string; readonly tolerance: number | null } // null for that of the subsystem
    | { readonly type: "current"; readonly subsystemId: string; readonly amps: number }
    | { readonly type: "timer"; readonly seconds: number }
    | { readonly type: "finished" } // the state that it leads out of
    | { readonly type: "arrived"; readonly machineId: string }
    | { readonly type: "decision"; readonly id: string }
    | { readonly type: "never" }; // what the simulation cannot know
export interface Check {
    readonly condition: Condition;
    readonly isInverted: boolean; // with a NOT
    readonly hold: number; // seconds that the condition must be true
}
export interface StateCode {
    readonly id: string;
    readonly name: string;
    readonly isDefault: boolean;
    readonly machines: Readonly<Record<string, string>>; // the state that each machine below goes to
    readonly substates: Readonly<Record<string, string>>; // the substate that each subsystem takes
    readonly awaited: readonly string[]; // those of them that must be finished before the state is
}
export interface TransitionCode {
    readonly from: string;
    readonly to: string;
    readonly ways: readonly (readonly Check[])[]; // all checks of one of these must be true. The state must be finished too
}
export interface MachineCode {
    readonly id: string;
    readonly name: string;
    readonly states: readonly StateCode[];
    readonly transitions: readonly TransitionCode[]; // the first that is true wins
}
export interface ProjectCode {
    readonly machines: readonly MachineCode[];
    readonly motors: readonly MotorCode[];
    readonly drive: DriveCode | null;
    readonly topIds: Readonly<Record<"autonomous" | "teleop", string | null>>; // the machine that starts with each mode
}

/* ---- Reading subsystems ---- */
const TURN = 2 * Math.PI;
// Meters or turns for each unit of a position, and for each unit of a velocity.
const UNITS: Readonly<Record<UnitBasis, { readonly isLength: boolean; readonly position: number; readonly velocity: number }>> = {
    m: { isLength: true, position: 1, velocity: 1 }, cm: { isLength: true, position: 0.01, velocity: 0.01 }, in: { isLength: true, position: 0.0254, velocity: 0.0254 },
    rot: { isLength: false, position: 1, velocity: 1 }, rot_rpm: { isLength: false, position: 1, velocity: 1 / 60 }, deg: { isLength: false, position: 1 / 360, velocity: 1 / 360 },
};
const INCH = 0.0254;

// Turns of the mechanism for each unit of what is measured.
function turnsPerUnit({ unitBasis, simulation }: Subsystem, measured: Measured) {
    const { isLength, [measured]: size } = UNITS[unitBasis ?? "rot"] ?? UNITS.rot;
    return isLength ? size / (TURN * (Number(simulation?.params.sprocketRadius ?? 0) * INCH || 1)) : size;
}

function motorRequest(subsystem: Subsystem, substate: Substate): MotorRequest {
    const { templateId = "", params } = substate;
    const measured = measuredBy(substate);
    const unit = templateId.endsWith("torque_current_foc") ? "amps" : "volts";
    const setpoint = Number(params?.setpoint ?? 0);
    if (measured) {
        const isProfiled = templateId.includes("motion_magic");
        return { type: measured, unit, setpoint: setpoint * turnsPerUnit(subsystem, measured), isProfiled, feedforward: Number(params?.feedforward ?? 0) };
    }
    if (!params || templateId === "talonfx.neutral") return { type: "neutral" };
    return { type: "output", unit, value: templateId === "talonfx.duty_cycle" ? setpoint * 12 : setpoint };
}

function motorCode(subsystem: Subsystem): MotorCode {
    const { id, name, motorId, substates = [], positionTolerance = 0, velocityTolerance = 0 } = subsystem;
    const config = store.getAs("motor", motorId)?.config ?? {};
    const number = (key: string, fallback = 0) => Number(config[key] ?? fallback);
    const gain = (key: string) => number(`Slot0.${key}`);
    return {
        id, name,
        gains: {
            kP: gain("kP"), kI: gain("kI"), kD: gain("kD"), kS: gain("kS"), kV: gain("kV"), kA: gain("kA"), kG: gain("kG"),
            isArm: config["Slot0.GravityType"] === "Arm_Cosine",
        },
        cruiseVelocity: number("MotionMagic.MotionMagicCruiseVelocity"), acceleration: number("MotionMagic.MotionMagicAcceleration"),
        limits: currentLimitsOf(config),
        isBraking: config["MotorOutput.NeutralMode"] === "Brake",
        tolerance: { position: positionTolerance * turnsPerUnit(subsystem, "position"), velocity: velocityTolerance * turnsPerUnit(subsystem, "velocity") },
        requests: Object.fromEntries(substates.map((substate) => [substate.id, motorRequest(subsystem, substate)])),
    };
}

const POSES = 0.02; // seconds between two poses of a path

function driveRequest(substate: Substate): DriveRequest {
    const { templateId, params } = substate;
    if (templateId === "swerve.drive") return { type: "gamepad", speed: Number(params.speed ?? 1), isFieldCentric: params.fieldCentric !== false };
    if (templateId === "swerve.lock_wheels") return { type: "locked" };
    const { pose, drive, isKnown } = fieldPlaceOf(substate);
    if (!isKnown) return { type: "still" };
    const poses = drive ? Array.from({ length: Math.ceil(drive.seconds / POSES) + 1 }, (_, i) => drive.at(i * POSES)) : [pose];
    return { type: "along", poses, isMirrored: params?.mirrorForRed !== false };
}

function driveCode({ id, name, swerve, substates = [] }: Subsystem): DriveCode {
    const number = (key: string, fallback: number) => Number(swerve!.params[key] ?? fallback);
    return {
        id, name, limits: { speed: number("speedAt12Volts", 4), acceleration: number("maxAcceleration", 3), turnRate: number("maxTurnRate", 0.75) * TURN },
        gains: { place: number("pointKP", 3), turn: number("pointTurnKP", 7) },
        tolerance: { place: number("pointTolerance", 0.05), turn: (number("headingTolerance", 2) / 360) * TURN },
        requests: Object.fromEntries(substates.map((substate) => [substate.id, driveRequest(substate)])),
    };
}

/* ---- Reading state machines ---- */
function conditionOf(trigger: Trigger): Condition {
    if (trigger.source === "custom") return { type: "never" };
    const params: Params = trigger.params;
    const subsystemId = String(params.subsystemId ?? "");
    switch (trigger.templateId) {
        case "button": return Number(params.controllerPort) === 0 ? { type: "button", button: String(params.buttonName) } : { type: "never" };
        case "beam_break": {
            const sensor = store.getAs("sensor", String(params.sensorId));
            return sensor ? { type: "sensor", sensorId: sensor.id, isInverted: (sensor.inverted ?? false) !== params.inverted } : { type: "never" };
        }
        case "object_near": return { type: "sensor", sensorId: String(params.sensorId), isInverted: false };
        case "target_seen": return { type: "target", sensorId: String(params.sensorId) };
        case "at_setpoint": {
            const subsystem = store.getAs("subsystem", subsystemId);
            const tolerance = Number(params.tolerance);
            return subsystem ? { type: "near", subsystemId, tolerance: tolerance ? tolerance * turnsPerUnit(subsystem, "position") : null } : { type: "never" };
        }
        case "current_spike": return { type: "current", subsystemId, amps: Number(params.thresholdAmps) };
        case "timer_elapsed": return { type: "timer", seconds: Number(params.durationSec) };
        case "finished": return { type: "finished" };
        case "arrived": return { type: "arrived", machineId: String(params.machineId) };
        case "decision": return { type: "decision", id: trigger.id };
        default: return { type: "never" };
    }
}

function checkOf({ triggerId, isInverted }: Step): Check {
    const trigger = store.getAs("trigger", triggerId)!;
    const { debounceSec, holdTimeSec } = trigger.params ?? {};
    const condition = conditionOf(trigger);
    // What the simulation cannot know leads nowhere, also behind a NOT.
    return { condition, isInverted: isInverted && condition.type !== "never", hold: Number(debounceSec ?? holdTimeSec ?? 0) };
}

const isDecided = ({ ways }: TransitionCode) => ways.some((way) => way.some(({ condition, isInverted }) => condition.type === "decision" && !isInverted));

// One for each pair of states. Those with a decision come first.
function transitionsOf(paths: readonly Path[]): TransitionCode[] {
    const pairs = [...Map.groupBy(paths, ({ from, to }) => `${from} ${to}`).values()];
    const transitions = pairs.map((joined): TransitionCode => ({ from: joined[0].from, to: joined[0].to, ways: joined.map(({ steps }) => steps.map(checkOf)) }));
    return [...transitions.filter(isDecided), ...transitions.filter((transition) => !isDecided(transition))];
}

function stateCode(state: State): StateCode {
    const { id, name, assignments = {}, notAwaited = [] } = state;
    const chosen = (kind: "machine" | "subsystem") => Object.fromEntries(Object.entries(assignments).filter(([other]) => store.get(other)?.kind === kind));
    return {
        id, name, isDefault: isDefaultState(state), machines: chosen("machine"), substates: chosen("subsystem"),
        awaited: Object.keys(assignments).filter((other) => !notAwaited.includes(other)),
    };
}

const machineCode = ({ id, name }: Machine, board: Boards): MachineCode => ({
    id, name, states: statesOf(id).map(stateCode), transitions: transitionsOf(pathsOn(board, (itemId) => store.get(itemId)?.kind === "state")),
});

/* ---- The whole project ---- */
// The machines that no other one runs. One of them starts with each mode.
export const topMachines = () => machineTree().roots.map(({ machine }) => machine);

// `chosen` is what the user said, by the mode. Without that, a name like AUTO 1 or TELEOP decides.
function topOf(mode: "autonomous" | "teleop", chosen: string): string | null {
    const tops = topMachines();
    const isAuto = ({ name }: Machine) => /auto/i.test(name);
    const named = mode === "autonomous" ? tops.find(isAuto) : tops.find(({ name }) => /tele/i.test(name)) ?? tops.find((machine) => !isAuto(machine));
    return tops.find(({ id }) => id === chosen)?.id ?? named?.id ?? null;
}

export function describeCode(boardOf: (machineId: string) => Boards, chosen: Readonly<Record<"autonomous" | "teleop", string>>): ProjectCode {
    const subsystems = store.list("subsystem");
    const drive = subsystems.find(isSwerve);
    return {
        machines: store.list("machine").map((machine) => machineCode(machine, boardOf(machine.id))),
        motors: subsystems.filter((subsystem) => !isSwerve(subsystem)).map(motorCode),
        drive: drive ? driveCode(drive) : null,
        topIds: { autonomous: topOf("autonomous", chosen.autonomous), teleop: topOf("teleop", chosen.teleop) },
    };
}
