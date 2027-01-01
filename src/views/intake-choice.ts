// Which roller is the intake, where it is, and which sensor sees its piece. All but the roller is kept in the project.
import { FACINGS, fullIntake, type FullIntake } from "../core/intake.ts";
import { robotSize } from "../core/robot-paths.ts";
import * as store from "../core/store.ts";
import type { Intake, Sensor, Subsystem, Vector } from "../core/types.ts";
import { toView } from "../preview/robot-folder.ts";
import type { IntakeDescription, IntakePlace } from "../simulation/intake.ts";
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

export function intakeSensor(): SimulatedSensor | null {
    const intake = currentIntake();
    if (!intake || intake.sensorId === "") return null;
    return simulatedSensors().find(({ id }) => id === intake.sensorId) ?? firstOf(simulatedSensors());
}

const pointOf = ([x, y, z]: Vector) => ({ x, y, z });

export function placeOf({ position, facing, width, height, depth }: FullIntake): IntakePlace {
    const isSideways = facing === "left" || facing === "right";
    return {
        position: pointOf(toView(position)), outward: pointOf(toView(FACINGS[facing].direction)), width, height, depth,
        across: isSideways ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 },
    };
}

export function describeIntake(): IntakeDescription | null {
    const roller = intakeRoller();
    const intake = currentIntake();
    return roller && intake && { mechanism: roller.name, inward: intake.inward, ...placeOf(intake) };
}
