// Which subsystem turns the intake, where its rollers are, and which sensor sees its piece. All but the subsystem is kept in
// the project.
import { fullIntake, spinsOf, type FullIntake } from "../core/intake.ts";
import { robotSize } from "../core/robot-paths.ts";
import * as store from "../core/store.ts";
import type { Intake, IntakeRoller, Sensor, Subsystem, Vector } from "../core/types.ts";
import { fromView, toView } from "../preview/robot-folder.ts";
import type { RobotJoint } from "../preview/types.ts";
import type { IntakeDescription, RollerDescription } from "../simulation/robot-description.ts";
import { changeSettings, simulationSettings } from "./field-simulation-settings.ts";

export const NONE = "none"; // instead of an id, if the user wants no intake
const SEEING = ["DIO_DIGITAL_INPUT", "CANRANGE"] as const;
export type SimulatedSensor = Sensor & { readonly deviceType: (typeof SEEING)[number] };
export const simulatedSensors = () => store.list("sensor").filter((sensor): sensor is SimulatedSensor => SEEING.some((type) => type === sensor.deviceType));
export const rollers = () => store.list("subsystem").filter(({ simulation }) => simulation?.mechanism === "roller");

// At first the one that is called an intake, or else the first.
function firstOf<T extends { readonly name: string }>(all: readonly T[]): T | null {
    return all.find(({ name }) => /intake/i.test(name)) ?? all[0] ?? null;
}

export function intakeRoller(): Subsystem | null {
    const { intakeId } = simulationSettings();
    if (intakeId === NONE) return null;
    return rollers().find(({ id }) => id === intakeId) ?? firstOf(rollers());
}
export const chooseRoller = (intakeId: string) => changeSettings({ intakeId });

export function changeIntake(changes: Intake) {
    const roller = intakeRoller();
    if (roller) store.edit(roller.id, ({ intake }: Subsystem) => ({ intake: { ...intake, ...changes } }));
}

export function currentIntake(): FullIntake | null {
    const roller = intakeRoller();
    return roller && fullIntake(roller.intake ?? {}, robotSize());
}

export const hasOwnRollers = () => Boolean(intakeRoller()?.intake?.rollers?.length);

export function intakeSensor(): SimulatedSensor | null {
    const intake = currentIntake();
    if (!intake || intake.sensorId === "") return null;
    return simulatedSensors().find(({ id }) => id === intake.sensorId) ?? firstOf(simulatedSensors());
}

const pointOf = ([x, y, z]: Vector) => ({ x, y, z });
const directionOf = (axis: Vector) => pointOf(axis.map((value) => value / Math.hypot(...axis)) as unknown as Vector);

// Where pieces go between the rollers: toward the joint of the part that the first roller is on, or the middle of the robot.
function insideOf([{ part, position }]: readonly IntakeRoller[], joints: readonly RobotJoint[]): Vector {
    const joint = joints.find(({ name }) => name === part);
    if (joint?.motion === "rotational" && joint.pivot) return fromView(joint.pivot);
    const { offsetX, offsetY } = robotSize();
    return [offsetX, offsetY, position[2]];
}

// `joints` are those of the robot model, if there is one.
export function describeIntake(joints: readonly RobotJoint[] = []): IntakeDescription | null {
    const subsystem = intakeRoller();
    const intake = currentIntake();
    if (!subsystem || !intake) return null;
    const spins = spinsOf(intake.rollers, insideOf(intake.rollers, joints));
    const rollers = intake.rollers.map(({ part = null, position, axis, radius, width }, i): RollerDescription =>
        ({ part, position: pointOf(toView(position)), axis: directionOf(toView(axis)), radius, width, spin: (spins[i] * intake.inward) as 1 | -1, ratio: 1 }));
    return { mechanism: subsystem.name, inward: intake.inward, rollers };
}
