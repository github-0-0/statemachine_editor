// How the field simulation is set up. Kept in this browser, not in the project, because it says nothing about the robot code.
import type { FieldPose } from "../core/path-drive.ts";
import { readSetting, writeSetting } from "../core/storage.ts";
import * as store from "../core/store.ts";
import type { Sensor } from "../core/types.ts";
import type { IntakeDescription, IntakeSide } from "../simulation/intake.ts";
import type { DriveKeys } from "../simulation/gamepad.ts";
import { DEFAULT_ADDRESS } from "../simulation/robot-link.ts";
import { driverStation } from "../simulation/session.ts";
import { FIELD_2023 } from "../simulation/world.ts";

const KEY = "monophonic_field_simulation";
export const NONE = "none"; // instead of an id, if the user wants no intake or no sensor at it
const DEFAULTS = {
    address: DEFAULT_ADDRESS,
    mass: 55, // kg, with bumpers and battery
    camera: "field" as "field" | "robot",
    // Where the robot starts for the blue alliance. The red one starts at the mirrored place.
    x: 2, y: 4.6, heading: 0,
    // The intake: ids of its roller and sensor, or "" as long as nothing is chosen.
    intakeId: "", intakeSensorId: "", intakeSide: "front" as IntakeSide, intakeInward: 1 as 1 | -1,
    keys: {} as Partial<DriveKeys>, // empty until the user changes one
};
export type SimulationSettings = Readonly<typeof DEFAULTS>;

function read(): SimulationSettings {
    try {
        return { ...DEFAULTS, ...JSON.parse(readSetting(KEY) ?? "{}") };
    } catch {
        return DEFAULTS;
    }
}
let settings = read();

export const simulationSettings = () => settings;
export const simulationCamera = () => settings.camera;

export function changeSettings(changes: Partial<SimulationSettings>) {
    settings = { ...settings, ...changes };
    writeSetting(KEY, JSON.stringify(settings));
}

// The 2023 field is mirrored for the red alliance, not turned around.
export function startPose(): FieldPose {
    const { x, y, heading } = settings;
    return driverStation().alliance === "blue" ? { x, y, heading } : { x: FIELD_2023.length - x, y, heading: 180 - heading };
}

/* ---- Intake ---- */
const SEEING = ["DIO_DIGITAL_INPUT", "CANRANGE"] as const;
export type SimulatedSensor = Sensor & { readonly deviceType: (typeof SEEING)[number] };
export const simulatedSensors = () => store.list("sensor").filter((sensor): sensor is SimulatedSensor => SEEING.some((type) => type === sensor.deviceType));
export const rollers = () => store.list("subsystem").filter(({ simulation }) => simulation?.mechanism === "roller");

// What the user chose. If that is not in this project, the one that is called an intake, or else the first.
function chosenFrom<T extends { readonly id: string; readonly name: string }>(all: readonly T[], id: string): T | null {
    if (id === NONE) return null;
    return all.find((one) => one.id === id) ?? all.find(({ name }) => /intake/i.test(name)) ?? all[0] ?? null;
}
export const intakeRoller = () => chosenFrom(rollers(), settings.intakeId);
export const intakeSensor = () => (intakeRoller() ? chosenFrom(simulatedSensors(), settings.intakeSensorId) : null);

export function chosenIntake(): IntakeDescription | null {
    const roller = intakeRoller();
    return roller && { mechanism: roller.name, side: settings.intakeSide, inward: settings.intakeInward };
}
