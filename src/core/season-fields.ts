// The fields of past games and their default points: the places where a robot scores, picks up pieces or climbs. Pure.
// Places are those of the blue alliance, in meters from the blue corner, and headings in degrees, as in PathPlanner.
// They come from the AprilTag layouts of WPILib, the sizes in the game manuals and, where noted, from the drawings.
import { FIELD_2026, fieldWidth, type FieldScale } from "./fields.ts";
import { placeAt, type Place } from "./path-file.ts";
import type { RobotSize } from "./robot-paths.ts";
import type { ChosenField } from "./types.ts";

interface DefaultPoint extends Place {
    readonly name: string;
    readonly heading: number;
    // What is at the place: the front edge of the bumpers, or the middle of the robot.
    readonly touches: "front" | "middle";
}
// How the red side follows from the blue one: the field is turned by half a turn, or mirrored at the line in its middle.
type Symmetry = "rotated" | "mirrored";
export interface SeasonField {
    readonly id: string; // kept in the settings of the browser, so it never changes
    readonly year: number;
    readonly name: string;
    readonly scale: FieldScale;
    readonly symmetry: Symmetry;
    readonly points: readonly DefaultPoint[];
}

const facing = (name: string, x: number, y: number, heading: number): DefaultPoint => ({ name, x, y, heading, touches: "front" });
const standing = (name: string, x: number, y: number, heading: number): DefaultPoint => ({ name, x, y, heading, touches: "middle" });

// PathPlanner's drawings before 2026 have no room around the field.
const drawing = (pixelsWide: number, pixelsHigh: number, pixelsPerMeter: number): FieldScale =>
    ({ pixelsWide, pixelsHigh, length: pixelsWide / pixelsPerMeter, margin: 0 });

/* ---- 2026 ---- */
const HUB = { front: 4.028, y: 4.035 };
const TRENCH_FROM_WALL = 0.644; // its middle
const BUMP_FROM_HUB = 1.524; // from middle to middle
const FUEL = { edge: 7.356, side: 1.31 }; // the middle of each half of the fuel in the neutral zone

const REBUILT: readonly DefaultPoint[] = [
    facing("HUB", HUB.front, HUB.y, 0),
    facing("TOWER", 1.143, 3.746, 180),
    facing("DEPOT", 0.686, 5.965, 180), // measured in the drawing
    facing("OUTPOST", 0, 0.666, 180),
    facing("TRENCH LEFT", HUB.front, 2 * HUB.y - TRENCH_FROM_WALL, 0),
    facing("TRENCH RIGHT", HUB.front, TRENCH_FROM_WALL, 0),
    facing("BUMP LEFT", 4.062, HUB.y + BUMP_FROM_HUB, 0),
    facing("BUMP RIGHT", 4.062, HUB.y - BUMP_FROM_HUB, 0),
    facing("FUEL LEFT", FUEL.edge, HUB.y + FUEL.side, 0),
    facing("FUEL RIGHT", FUEL.edge, HUB.y - FUEL.side, 0),
];

/* ---- 2025 ---- */
const PIPE_FROM_MIDDLE = 0.165; // the two pipes of a reef face are 13 inches apart
// Each face of the reef with its two pipes, and the direction in which a robot looks at it.
const REEF_FACES = [
    { pipes: "AB", x: 3.658, y: 4.026, heading: 0 },
    { pipes: "CD", x: 4.074, y: 3.306, heading: 60 },
    { pipes: "EF", x: 4.905, y: 3.306, heading: 120 },
    { pipes: "GH", x: 5.321, y: 4.026, heading: 180 },
    { pipes: "IJ", x: 4.905, y: 4.745, heading: -120 },
    { pipes: "KL", x: 4.074, y: 4.745, heading: -60 },
];
// The first pipe of a face is on the left of a robot that looks at it.
const reefPoints = REEF_FACES.flatMap(({ pipes: [left, right], x, y, heading }) => {
    const pipe = (name: string, side: 1 | -1) => {
        const at = placeAt({ x, y }, heading + side * 90, PIPE_FROM_MIDDLE);
        return facing(`REEF ${name}`, at.x, at.y, heading);
    };
    return [pipe(left, 1), pipe(right, -1), facing(`ALGAE ${left}${right}`, x, y, heading)];
});
const CAGE_X = 8.774;
const CAGES = { left: 7.261, middle: 6.169, right: 5.08 };
const CORAL_MARK_X = 1.22; // measured in the drawing, and their Y too

const REEFSCAPE: readonly DefaultPoint[] = [
    ...reefPoints,
    facing("STATION LEFT", 0.851, 7.396, 126),
    facing("STATION RIGHT", 0.851, 0.655, -126),
    facing("PROCESSOR", 5.988, 0, -90),
    facing("NET", 8.19, CAGES.middle, 0),
    standing("CAGE LEFT", CAGE_X, CAGES.left, 0),
    standing("CAGE MIDDLE", CAGE_X, CAGES.middle, 0),
    standing("CAGE RIGHT", CAGE_X, CAGES.right, 0),
    facing("CORAL LEFT", CORAL_MARK_X, 5.855, 180),
    facing("CORAL MIDDLE", CORAL_MARK_X, 4.026, 180),
    facing("CORAL RIGHT", CORAL_MARK_X, 2.197, 180),
];

/* ---- 2024 ---- */
const NOTES_NEAR_WALL = { x: 2.896, y: [6.996, 5.548, 4.105] };
const CENTER_NOTES = { x: 8.27, first: 7.457, apart: 1.676 };

const CRESCENDO: readonly DefaultPoint[] = [
    facing("SPEAKER", 0.914, 5.548, 180),
    // The slanted sides of the subwoofer, measured in the drawing.
    facing("SPEAKER AMP SIDE", 0.45, 6.3, -120),
    facing("SPEAKER SOURCE SIDE", 0.45, 4.8, 120),
    facing("AMP", 1.841, 8.204, 90),
    facing("SOURCE", 15.632, 0.565, -60),
    facing("CENTER STAGE", 5.321, 4.105, 180),
    facing("STAGE LEFT", 4.641, 4.498, -60),
    facing("STAGE RIGHT", 4.641, 3.713, 60),
    ...NOTES_NEAR_WALL.y.map((y, i) => facing(`NOTE ${i + 1}`, NOTES_NEAR_WALL.x, y, 0)),
    ...[0, 1, 2, 3, 4].map((i) => facing(`CENTER NOTE ${i + 1}`, CENTER_NOTES.x, CENTER_NOTES.first - i * CENTER_NOTES.apart, 0)),
];

/* ---- 2023 ---- */
const GRID = { front: 1.364, first: 0.509, apart: 0.5588 };
const SHELF_FRONT = 16.2;
const STAGED = { x: 7.068, first: 0.919, apart: 1.219 };
const isCubeColumn = (column: number) => column % 3 === 1;

const CHARGED_UP: readonly DefaultPoint[] = [
    ...Array.from({ length: 9 }, (_, i) =>
        facing(`GRID ${i + 1} ${isCubeColumn(i) ? "CUBE" : "CONE"}`, GRID.front, GRID.first + i * GRID.apart, 180)),
    facing("SHELF LEFT", SHELF_FRONT, 7.54, 0),
    facing("SHELF RIGHT", SHELF_FRONT, 5.95, 0),
    facing("CHUTE", 14.22, 8.01, 90),
    standing("CHARGE STATION", 3.885, 2.74, 0),
    ...[0, 1, 2, 3].map((i) => facing(`PIECE ${i + 1}`, STAGED.x, STAGED.first + i * STAGED.apart, 0)),
];

/* ---- All of them ---- */
// The first is the one that the tab starts with.
export const SEASON_FIELDS: readonly SeasonField[] = [
    { id: "", year: 2026, name: "Rebuilt (2026)", scale: FIELD_2026, symmetry: "rotated", points: REBUILT },
    { id: "2025", year: 2025, name: "Reefscape (2025)", scale: drawing(3510, 1610, 200), symmetry: "rotated", points: REEFSCAPE },
    { id: "2024", year: 2024, name: "Crescendo (2024)", scale: drawing(3256, 1616, 196.85), symmetry: "mirrored", points: CRESCENDO },
    { id: "2023", year: 2023, name: "Charged Up (2023)", scale: drawing(3256, 1578, 196.85), symmetry: "mirrored", points: CHARGED_UP },
];

export const seasonOf = (year: number) => SEASON_FIELDS.find((season) => season.year === year);

// What converts places between the two alliances. Lengths are in meters.
export interface FieldShape {
    readonly name: string;
    readonly length: number;
    readonly width: number;
    readonly symmetry: Symmetry;
}
// A user's own field counts as rotated, like those since 2025.
export function shapeOf(field: ChosenField = { season: SEASON_FIELDS[0].year }): FieldShape {
    if (!("season" in field)) return { name: field.name, length: field.length, width: field.width, symmetry: "rotated" };
    const { name, scale, symmetry } = seasonOf(field.season)!;
    return { name, length: scale.length, width: fieldWidth(scale), symmetry };
}

const toCentimeters = (value: number) => Math.round(value * 100) / 100;

// Where the middle of this robot is at a default point, as the params of "Go to point".
export function paramsOf({ x, y, heading, touches }: DefaultPoint, { length, offsetX, offsetY }: RobotSize) {
    const ahead = touches === "front" ? offsetX + length / 2 : offsetX;
    const bumpersAt = placeAt({ x, y }, heading, -ahead);
    const middle = placeAt(bumpersAt, heading + 90, -offsetY);
    return { x: toCentimeters(middle.x), y: toCentimeters(middle.y), heading };
}
