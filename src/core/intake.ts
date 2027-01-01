// Where the intake is on the robot, and which way it takes cones and cubes. Only the field simulation uses it.
import type { RobotSize } from "./robot-paths.ts";
import type { Facing, Intake, Unchecked, Vector } from "./types.ts";

// As in robot coordinates: X is forward, Y to the left and Z up.
export const FACINGS: Readonly<Record<Facing, { readonly label: string; readonly direction: Vector }>> = {
    front: { label: "Front", direction: [1, 0, 0] }, back: { label: "Back", direction: [-1, 0, 0] },
    left: { label: "Left", direction: [0, 1, 0] }, right: { label: "Right", direction: [0, -1, 0] },
    down: { label: "Down", direction: [0, 0, -1] }, up: { label: "Up", direction: [0, 0, 1] },
};

const HEIGHT = 0.37; // meters, just above the bumpers
const MARGIN = 0.05; // meters at both ends of the roller
const WIDTH_ON_PART = 0.4; // meters. An intake on an arm is usually narrower than the robot

export type FullIntake = Required<Omit<Intake, "sensorId">> & Pick<Intake, "sensorId">;

// What is not chosen yet: an intake at the edge of the bumpers, on the side that it faces.
export function fullIntake({ part = null, facing = "front", position, width, inward = 1, sensorId }: Intake, size: RobotSize): FullIntake {
    const [x, y] = FACINGS[facing].direction;
    const edge: Vector = [size.offsetX + (x * size.length) / 2, size.offsetY + (y * size.width) / 2, HEIGHT];
    return { part, facing, inward, sensorId, position: position ?? edge, width: width ?? (part ? WIDTH_ON_PART : (y ? size.length : size.width) - 2 * MARGIN) };
}

export function isIntake(intake: Unchecked) {
    if (intake === null || typeof intake !== "object" || Array.isArray(intake)) return false;
    const { part, facing, position, width, inward, sensorId } = intake;
    return (part === undefined || part === null || (typeof part === "string" && part !== ""))
        && (facing === undefined || (typeof facing === "string" && Object.hasOwn(FACINGS, facing)))
        && (position === undefined || (Array.isArray(position) && position.length === 3 && position.every(Number.isFinite)))
        && (width === undefined || (Number.isFinite(width) && width > 0))
        && [undefined, 1, -1].includes(inward)
        && (sensorId === undefined || typeof sensorId === "string");
}
