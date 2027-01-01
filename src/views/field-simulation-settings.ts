// How the field simulation is set up. Kept in this browser, not in the project, because it says nothing about the robot code.
import type { FieldPose } from "../core/path-drive.ts";
import { readSetting, writeSetting } from "../core/storage.ts";
import type { DriveKeys } from "../simulation/gamepad.ts";
import { DEFAULT_ADDRESS } from "../simulation/robot-link.ts";
import { driverStation } from "../simulation/session.ts";
import { FIELD_2023 } from "../simulation/world.ts";

const KEY = "monophonic_field_simulation";
const DEFAULTS = {
    address: DEFAULT_ADDRESS,
    mass: 55, // kg, with bumpers and battery
    camera: "field" as "field" | "robot",
    // Where the robot starts for the blue alliance. The red one starts at the mirrored place.
    x: 2, y: 4.6, heading: 0,
    intakeId: "", // the roller that is the intake, or "" as long as none is chosen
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
