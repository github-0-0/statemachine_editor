// The rollers that take in game pieces. Only the field simulation uses them.
// As in robot coordinates: X is forward, Y to the left and Z up, in meters, with every joint of the robot model at rest.
import type { RobotSize } from "./robot-paths.ts";
import type { Intake, IntakeRoller, Unchecked, Vector } from "./types.ts";

export type FullIntake = Required<Pick<Intake, "rollers" | "inward">> & Pick<Intake, "sensorId">;

// Two upright rollers in front of the bumpers, for a robot whose rollers are not chosen yet. They grip a cube at its sides
// and a cone at its foot.
const CLAW = { radius: 0.05, gap: 0.19, height: 0.3, aboveFloor: 0.01, ahead: 0.14 };

function clawOf({ length, offsetX, offsetY }: RobotSize): IntakeRoller[] {
    const { radius, gap, height, aboveFloor, ahead } = CLAW;
    return [1, -1].map((side) => ({
        part: null, axis: [0, 0, 1], radius, width: height,
        position: [offsetX + length / 2 + ahead, offsetY + side * (gap / 2 + radius), aboveFloor + height / 2],
    }));
}

export const fullIntake = ({ rollers, inward = 1, sensorId }: Intake, size: RobotSize): FullIntake =>
    ({ rollers: rollers?.length ? rollers : clawOf(size), inward, sensorId });

/* ---- Which way each roller turns ---- */
const minus = ([a, b, c]: Vector, [x, y, z]: Vector): Vector => [a - x, b - y, c - z];
const dot = ([a, b, c]: Vector, [x, y, z]: Vector) => a * x + b * y + c * z;
const cross = ([a, b, c]: Vector, [x, y, z]: Vector): Vector => [b * z - c * y, c * x - a * z, a * y - b * x];
const DOWN: Vector = [0, 0, -1];
const ON_THE_WAY = 0.005; // meters. A roller this close to the way of a piece has it below, not beside

// A piece goes through between the rollers, toward `inside`. Each roller turns so that its side there moves the same way.
// Returns 1 for a roller that turns about its axis as a right-handed screw does.
export function spinsOf(rollers: readonly IntakeRoller[], inside: Vector): (1 | -1)[] {
    const middle = [0, 1, 2].map((axis) => rollers.reduce((sum, { position }) => sum + position[axis], 0) / rollers.length) as unknown as Vector;
    const inward = minus(inside, middle);
    return rollers.map(({ axis, position, isReversed }) => {
        const toMiddle = minus(middle, position);
        // Without the part that is along the way or along the axis.
        const aside = cross(axis, inward);
        const distance = dot(toMiddle, aside) / (Math.hypot(...aside) || 1);
        const toPiece = Math.abs(distance) < ON_THE_WAY ? DOWN : aside.map((value) => value * distance) as unknown as Vector;
        const spin = dot(cross(axis, toPiece), inward) >= 0 ? 1 : -1;
        return isReversed ? (-spin as 1 | -1) : spin;
    });
}

/* ---- Checking ---- */
const isVector = (value: Unchecked) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
const isObject = (value: Unchecked) => value !== null && typeof value === "object" && !Array.isArray(value);
const isPart = (part: Unchecked) => part === undefined || part === null || (typeof part === "string" && part !== "");

const isRoller = (roller: Unchecked) => isObject(roller) && isPart(roller.part) && isVector(roller.position) && isVector(roller.axis)
    && Math.hypot(...roller.axis) > 0 && [roller.radius, roller.width].every((size) => Number.isFinite(size) && size > 0)
    && [undefined, true, false].includes(roller.isReversed);

// Older projects also say in which box a piece is taken. That is not used any more, so it is not checked.
export function isIntake(intake: Unchecked) {
    if (!isObject(intake)) return false;
    const { rollers, inward, sensorId } = intake;
    return (rollers === undefined || (Array.isArray(rollers) && rollers.every(isRoller)))
        && [undefined, 1, -1].includes(inward)
        && (sensorId === undefined || typeof sensorId === "string");
}
