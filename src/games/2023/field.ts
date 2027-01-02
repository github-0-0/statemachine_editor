// The field of 2023 (Charged Up): what the model of AdvantageScope lacks, and where the nodes and human players are. Sizes
// are from section 5 of the game manual, and places were measured in the model. The field is mirrored for the red alliance.
import type { Vector } from "@dimforge/rapier3d-compat";
import { ALLIANCES, sideOf, type Alliance, type Box, type FieldDescription, type HumanStation, type Look, type SimpleSolid, type Solid } from "../game.ts";
import { turnAbout } from "../../simulation/vectors.ts";
import { HEIGHTS } from "./pieces.ts";
import { TAGS } from "./tags.ts";

export const LENGTH = 16.54;
export const WIDTH = 8.01;

/* ---- Grids. Distances are from the middle of the field to the blue side, which has a negative X ---- */
export type Row = "top" | "middle" | "bottom";
export const ROWS: readonly Row[] = ["top", "middle", "bottom"];
const COLUMNS = 9;
const FIRST_COLUMN = 3.496; // Z
const COLUMN = 0.5588; // from one to the next
const POLE = { radius: 0.021, top: { x: 7.901, height: 1.166 }, middle: { x: 7.469, height: 0.862 } };
const CUBE_SHELF = { top: { x: 7.915, height: 0.82 }, middle: { x: 7.475, height: 0.52 } };
const GRID_FRONT = 6.906;
export const HYBRID = { back: 7.31, front: GRID_FRONT, height: 0.45 }; // the space above the floor nodes

export interface GridNode {
    readonly alliance: Alliance;
    readonly row: Row;
    readonly column: number; // 0 to 8, from the red alliance's loading zone
    readonly kind: "cone" | "cube" | "both";
    readonly place: Vector; // the top of the pole, the middle of the shelf, or the middle of the floor node
}

const isCubeColumn = (column: number) => column % 3 === 1;

function nodeOf(alliance: Alliance, row: Row, column: number): GridNode {
    const side = sideOf(alliance);
    const z = FIRST_COLUMN - column * COLUMN;
    if (row === "bottom") return { alliance, row, column, kind: "both", place: { x: side * ((HYBRID.back + HYBRID.front) / 2), y: 0, z } };
    const { x, height } = (isCubeColumn(column) ? CUBE_SHELF : POLE)[row];
    return { alliance, row, column, kind: isCubeColumn(column) ? "cube" : "cone", place: { x: side * x, y: height, z } };
}
export const NODES: readonly GridNode[] = ALLIANCES.flatMap((alliance) => ROWS.flatMap((row) =>
    Array.from({ length: COLUMNS }, (_, column) => nodeOf(alliance, row, column))));

const poles = NODES.filter(({ kind }) => kind === "cone").map(({ place: { x, y, z } }): Solid =>
    ({ shape: "cylinder", radius: POLE.radius, height: y, at: { x, y: y / 2, z } }));
// The model's poles are thin skins, so the solid ones above replace them.
const poleSkins = NODES.filter(({ kind }) => kind === "cone").map(({ place: { x, y, z } }): Box =>
    ({ middle: { x, y: y / 2 + 0.1, z }, size: { x: 0.06, y, z: 0.06 } }));

/* ---- Substations. Each alliance has them at the other end of the field ---- */
const SHELF = { front: 7.93, back: 8.27, top: 0.946, thickness: 0.02, width: 0.83, color: 0xb9bec7 };
const PORTALS = [{ id: "near", label: "Shelf near the grid", z: -1.945 }, { id: "far", label: "Shelf near the wall", z: -3.535 }];
const DROP = 0.01; // meters from the hand to the shelf
const CHUTE = { x: 5.95, y: 1.45, z: -4.35, speed: 0.6, slope: 0.605 }; // slope in radians

// The sheet of the chute is smooth, or nothing would slide down.
const SHEET = { length: 0.37, width: 0.58, thickness: 0.02, y: 1.325, z: -4.345, friction: 0.05 };
const sheets = [-1, 1].map((side) => ({
    shape: "box" as const, size: { x: SHEET.width, y: SHEET.thickness, z: SHEET.length }, friction: SHEET.friction,
    at: { x: side * CHUTE.x, y: SHEET.y, z: SHEET.z }, turn: turnAbout({ x: 1, y: 0, z: 0 }, CHUTE.slope),
}));

// The model closes the opening in the wall, where the field has a soft curtain at most.
const curtains = [-1, 1].map((side): Box => ({ middle: { x: side * CHUTE.x, y: 1.42, z: -4.09 }, size: { x: 0.5, y: 0.58, z: 0.04 } }));

const shelfSolid = (side: number, z: number): SimpleSolid => ({
    shape: "box", size: { x: SHELF.back - SHELF.front, y: SHELF.thickness, z: SHELF.width },
    at: { x: (side * (SHELF.front + SHELF.back)) / 2, y: SHELF.top - SHELF.thickness / 2, z },
});
const shelves = [-1, 1].flatMap((side) => PORTALS.map(({ z }) => shelfSolid(side, z)));
const SHELF_LOOKS: readonly Look[] = shelves.map((solid) => ({ ...solid, color: SHELF.color }));

function stationsOf(alliance: Alliance): HumanStation[] {
    const side = -sideOf(alliance);
    const kinds = ["cone", "cube"];
    const shelfStations = PORTALS.map(({ id, label, z }): HumanStation => {
        const x = (side * (SHELF.front + SHELF.back)) / 2;
        return {
            id: `${alliance}-${id}`, label, alliance, kinds, isShelf: true, space: { middle: { x, y: SHELF.top + 0.15, z }, radius: 0.35 },
            give: (kind) => ({ position: { x, y: SHELF.top + DROP + HEIGHTS[kind] / 2, z }, rotation: { x: 0, y: 0, z: 0, w: 1 }, velocity: { x: 0, y: 0, z: 0 } }),
        };
    });
    // It lies on its side and slides down with its foot first.
    const { x, y, z, speed, slope } = CHUTE;
    const lean = turnAbout({ x: 1, y: 0, z: 0 }, slope - Math.PI / 2);
    return [...shelfStations, {
        id: `${alliance}-chute`, label: "Chute", alliance, kinds, isShelf: false, space: { middle: { x: side * x, y: 0.9, z: -4.1 }, radius: 0.45 },
        give: () => ({ position: { x: side * x, y, z }, rotation: lean, velocity: { x: 0, y: -speed * Math.sin(slope), z: speed * Math.cos(slope) } }),
    }];
}
export const HUMAN_STATIONS = ALLIANCES.flatMap(stationsOf);

/* ---- All of it ---- */
const BEHIND = { ends: 0.9, sides: 1.2 }; // how far behind the field the last walls are, so that human players have room
const WALL = 0.5;
const walls = [-1, 1].flatMap((side): Solid[] => [
    { shape: "box", size: { x: 2 * WALL, y: 6, z: 14 }, at: { x: side * (LENGTH / 2 + BEHIND.ends + WALL), y: 3, z: 0 } },
    { shape: "box", size: { x: 24, y: 6, z: 2 * WALL }, at: { x: 0, y: 3, z: side * (WIDTH / 2 + BEHIND.sides + WALL) } },
]);

export const FIELD: FieldDescription = {
    length: LENGTH, width: WIDTH, symmetry: "mirrored", model: new URL("../../../vendor/advantagescope/field23.glb", import.meta.url).href,
    leftOut: [...poleSkins, ...curtains], solids: [...poles, ...shelves, ...sheets], walls, looks: SHELF_LOOKS, tags: TAGS,
};
