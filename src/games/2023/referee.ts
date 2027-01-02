// Counts the score of 2023 from where the pieces and the robot really are, as in section 6 of the game manual. Pure.
// Ranking points, fouls and the "supercharged" nodes of full grids are left out.
import type { Vector } from "@dimforge/rapier3d-compat";
import { add, inverse, scaled, turned } from "../../simulation/vectors.ts";
import { sideOf, type Alliance, type AllianceScore, type Placed, type Referee, type Scene } from "../game.ts";
import { PLATFORM, STATIONS, tiltOf } from "./charge-station.ts";
import { HYBRID, LENGTH, NODES, ROWS, WIDTH, type GridNode, type Row } from "./field.ts";
import { CONE } from "./pieces.ts";

const POINTS: Readonly<Record<Row, { readonly auto: number; readonly teleop: number }>> = {
    top: { auto: 6, teleop: 5 }, middle: { auto: 4, teleop: 3 }, bottom: { auto: 3, teleop: 2 },
};
const LINK = 5;
const MOBILITY = 3;
const PARK = 2;
const STATION = { docked: { auto: 8, teleop: 6 }, engaged: { auto: 12, teleop: 10 } };
const LEVEL = (2.5 * Math.PI) / 180;

const SLOW = 0.25; // m/s. A faster piece is still falling, unless it was there before: then somebody shakes the grid
const SHELF_REACH = { side: 0.24, above: 0.35 }; // where the middle of a cube is that lies on a cube node
const HALF_COLUMN = 0.28;
const WIDER = 0.1; // that the outermost floor nodes are

// From the wall of the alliance. It is deeper in front of the charge station.
const COMMUNITY = { width: 5.486, shallow: 3.362, deep: 4.909, widthOfDeep: 3.978 };

type SeenPiece = Scene["pieces"][number];

// The top of the pole has to be inside the cone.
function isOnPole({ position, rotation }: Placed, top: Vector) {
    const { x, y, z } = turned(inverse(rotation), add(top, scaled(position, -1)));
    const height = y + CONE.height / 2;
    if (height < 0 || height > CONE.height) return false;
    return Math.hypot(x, z) < CONE.bottom + (CONE.top - CONE.bottom) * (height / CONE.height);
}

function isInNode({ kind, place, column }: GridNode, piece: SeenPiece) {
    if (piece.isOnRobot) return false;
    if (kind === "cone") return piece.kind === "cone" && isOnPole(piece, place);
    const { x, y, z } = piece.position;
    const [aside, along, above] = [Math.abs(z - place.z), Math.abs(x - place.x), y - place.y];
    if (kind === "cube") return piece.kind === "cube" && aside < SHELF_REACH.side && along < SHELF_REACH.side && above > 0 && above < SHELF_REACH.above;
    const isOutside = column === 0 || column === 8;
    return along < (HYBRID.back - HYBRID.front) / 2 && aside < HALF_COLUMN + (isOutside ? WIDER : 0) && above < HYBRID.height;
}

// From the blue wall and the right side, as the manual draws the field. For red, it is mirrored.
function placeInCommunity(alliance: Alliance, { x, z }: Vector) {
    return { depth: LENGTH / 2 + x * -sideOf(alliance), width: WIDTH / 2 - z };
}
function isInCommunity(alliance: Alliance, corner: Vector) {
    const { depth, width } = placeInCommunity(alliance, corner);
    return width < COMMUNITY.width && depth < (width < COMMUNITY.widthOfDeep ? COMMUNITY.deep : COMMUNITY.shallow);
}

// Where the robot is on the charge station of its alliance.
function stationState({ robot: { alliance, position }, moving }: Scene): "none" | "docked" | "engaged" {
    const index = alliance === "blue" ? 0 : 1;
    const middle = STATIONS[index];
    const isOn = position.y > PLATFORM.height / 2 && Math.abs(position.x - middle.x) < PLATFORM.depth / 2 && Math.abs(position.z - middle.z) < PLATFORM.width / 2;
    if (!isOn) return "none";
    return Math.abs(tiltOf(moving[index][0].rotation)) < LEVEL ? "engaged" : "docked";
}

// Three in a row, and no piece counts twice.
function linksIn(filled: readonly boolean[]) {
    let links = 0;
    for (let column = 0; column + 2 < filled.length; column++) {
        if (!filled[column] || !filled[column + 1] || !filled[column + 2]) continue;
        links++;
        column += 2;
    }
    return links;
}

export function createReferee(): Referee {
    let filled = new Map<GridNode, "auto" | "teleop">(); // when it was filled
    let robotOf: Alliance | null = null;
    let [hasStartedInside, hasLeft] = [false, false];
    let inAuto: "none" | "docked" | "engaged" = "none";
    let now: "none" | "docked" | "engaged" = "none";
    let isParked = false;

    function score(alliance: Alliance): AllianceScore {
        const isOwn = alliance === robotOf;
        const own = [...filled].filter(([node]) => node.alliance === alliance);
        const pointsIn = (row: Row) => own.filter(([node]) => node.row === row).reduce((sum, [, period]) => sum + POINTS[row][period], 0);
        const links = ROWS.reduce((sum, row) => sum + linksIn(Array.from({ length: 9 }, (_, column) =>
            own.some(([node]) => node.row === row && node.column === column))), 0);
        const stationPoints = (state: typeof now, period: "auto" | "teleop") => (isOwn && state !== "none" ? STATION[state][period] : 0);
        const lines = ([
            ["Top row", pointsIn("top")], ["Middle row", pointsIn("middle")], ["Bottom row", pointsIn("bottom")], ["Links", links * LINK],
            ["Left the community", isOwn && hasLeft ? MOBILITY : 0], ["Charge station, autonomous", stationPoints(inAuto, "auto")],
            [now === "engaged" ? "Charge station, level" : "Charge station", stationPoints(now, "teleop")],
            ["Parked", isOwn && isParked && now === "none" ? PARK : 0],
        ] as const).filter(([, points]) => points > 0);
        return {
            total: lines.reduce((sum, [, points]) => sum + points, 0), lines,
            counts: [["Cones and cubes", `${own.length} of 27`], ["Links", String(links)]],
        };
    }

    return {
        watch(scene) {
            const { period, pieces, robot, isEndgame } = scene;
            robotOf = robot.alliance;
            if (period === "over") return; // what counts is where everything was at the end
            const isAuto = period === "auto" || period === "pause";
            filled = new Map(NODES.filter((node) => pieces.some((piece) => (piece.speed <= SLOW || filled.has(node)) && isInNode(node, piece)))
                .map((node) => [node, filled.get(node) ?? (isAuto ? "auto" : "teleop")]));
            const isPartlyInside = robot.corners.some((corner) => isInCommunity(robot.alliance, corner));
            if (period === "auto") {
                hasStartedInside ||= isPartlyInside;
                hasLeft ||= hasStartedInside && !isPartlyInside;
            }
            if (isAuto) inAuto = stationState(scene);
            else now = stationState(scene);
            isParked = isEndgame && isPartlyInside;
        },
        score,
        reset() {
            filled = new Map();
            [hasStartedInside, hasLeft, isParked] = [false, false, false];
            [inAuto, now] = ["none", "none"];
        },
    };
}
