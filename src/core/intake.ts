// Where the intake takes cones and cubes, and where it holds them. Only the field simulation uses it.
// As in robot coordinates: X is forward, Y to the left and Z up.
import type { RobotSize } from "./robot-paths.ts";
import type { Intake, Unchecked, Vector } from "./types.ts";

// Meters.
const ABOVE_BUMPERS = 0.37;
const DEPTH = 0.25;
const HEIGHT = 0.6; // it reaches pieces on the floor from above the bumpers
const MARGIN = 0.05; // at both ends of the roller
const WIDTH_ON_PART = 0.4; // an intake on an arm is usually narrower than the robot

export type FullIntake = Required<Omit<Intake, "sensorId">> & Pick<Intake, "sensorId">;

// What is not chosen yet: an intake in front of the bumpers, which holds a piece a little nearer to the middle of the robot.
export function fullIntake({
    part = null, position, depth = DEPTH, width, height = HEIGHT, hold, inward = 1, sensorId,
}: Intake, size: RobotSize): FullIntake {
    const place: Vector = position ?? [size.offsetX + size.length / 2 + DEPTH / 2, size.offsetY, ABOVE_BUMPERS];
    return {
        part, depth, height, inward, sensorId, position: place,
        width: width ?? (part ? WIDTH_ON_PART : size.width - 2 * MARGIN), hold: hold ?? towardMiddle(place),
    };
}

function towardMiddle([x, y, z]: Vector): Vector {
    const isAtSide = Math.abs(y) > Math.abs(x);
    return isAtSide ? [x, y - (Math.sign(y) * DEPTH) / 2, z] : [x - ((Math.sign(x) || 1) * DEPTH) / 2, y, z];
}

export function isIntake(intake: Unchecked) {
    if (intake === null || typeof intake !== "object" || Array.isArray(intake)) return false;
    const { part, position, depth, width, height, hold, inward, sensorId } = intake;
    return (part === undefined || part === null || (typeof part === "string" && part !== ""))
        && [position, hold].every((point) => point === undefined || (Array.isArray(point) && point.length === 3 && point.every(Number.isFinite)))
        && [depth, width, height].every((size) => size === undefined || (Number.isFinite(size) && size > 0))
        && [undefined, 1, -1].includes(inward)
        && (sensorId === undefined || typeof sensorId === "string");
}
