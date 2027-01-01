// How the field simulation is set up. Kept in this browser, not in the project, because it says nothing about the robot code.
import type { FieldPose } from "../core/path-drive.ts";
import { readSetting, writeSetting } from "../core/storage.ts";
import { gameOf } from "../games/registry.ts";
import { poseFor } from "../games/sides.ts";
import type { DriveKeys } from "../simulation/gamepad.ts";
import { DEFAULT_ADDRESS } from "../simulation/robot-link.ts";
import { driverStation } from "../simulation/session.ts";

const KEY = "monophonic_field_simulation";
const OLD_MASS = 55; // kg. It was the default when a robot had no arm with a weight of its own
const DEFAULTS = {
    gameId: "", // or "" for the newest one
    address: DEFAULT_ADDRESS,
    mass: 65, // kg, with bumpers and battery
    camera: "field" as "field" | "robot" | "driver",
    hasColliders: false, // whether the 3D view shows what the physics engine knows
    // Where the robot starts for the blue alliance. The red one starts at the mirrored place.
    x: 2, y: 4.6, heading: 0,
    preload: "", // the kind of piece that the robot starts with, or "" for none
    hasStateMachines: true, // whether the state machines of the project run while no robot code is connected
    machineIds: { autonomous: "", teleop: "" }, // what the user chose, or "" for the one with a fitting name
    intakeId: "", // the roller that is the intake, or "" as long as none is chosen
    refill: null as string | null, // the kind of piece that human players put on the shelves. "" is none, and null the first kind
    keys: {} as Partial<DriveKeys>, // empty until the user changes one
};
export type SimulationSettings = Readonly<typeof DEFAULTS>;

function read(): SimulationSettings {
    try {
        const { mass, ...stored } = JSON.parse(readSetting(KEY) ?? "{}");
        return { ...DEFAULTS, ...stored, ...(mass !== undefined && mass !== OLD_MASS && { mass }) };
    } catch {
        return DEFAULTS;
    }
}
let settings = read();

export const simulationSettings = () => settings;
export const simulationCamera = () => settings.camera;
export const simulatedGame = () => gameOf(settings.gameId);

export function changeSettings(changes: Partial<SimulationSettings>) {
    settings = { ...settings, ...changes };
    writeSetting(KEY, JSON.stringify(settings));
}

// What human players put on the shelves, or null for nothing.
export function refillKind() {
    const kinds = Object.keys(simulatedGame().kinds);
    const wanted = settings.refill ?? kinds[0];
    return kinds.includes(wanted) ? wanted : null;
}

// What the robot starts with, or null for nothing.
export const preloadKind = () => (Object.hasOwn(simulatedGame().kinds, settings.preload) ? settings.preload : null);

export function startPose(): FieldPose {
    const { x, y, heading } = settings;
    return poseFor(driverStation().alliance, { x, y, heading }, simulatedGame().field);
}
