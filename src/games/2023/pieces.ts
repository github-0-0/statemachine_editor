// The cones and cubes of 2023. Sizes and weights are from section 5 of the game manual, and the thickness of a cone is a
// guess. A cone is hollow, so that it can stand on a node.
import type { Outline, PieceKind, SimpleSolid, Solid, StagedPiece } from "../game.ts";
import { UPRIGHT } from "../game.ts";

export const CONE = {
    height: 0.325, mass: 0.653,
    base: 0.213, baseHeight: 0.02, hole: 0.15, // its square foot, and the opening in it
    bottom: 0.083, top: 0.0235, wall: 0.007, // the outer radius at both ends, and the thickness
    soft: 0.01, // how far the edge of its tip gives way
};
export const CUBE = { size: 0.24, rounding: 0.04, mass: 0.071 };
const COLORS = { cone: 0xf5b301, cube: 0x6d28d9 };
const FOOT_SHARE = 0.45; // of the mass of a cone
const SEGMENTS = 10; // of its wall

const middle = CONE.height / 2;
const SLOPE = (CONE.bottom - CONE.top) / (CONE.height - CONE.baseHeight); // of its wall
const [FLOOR, FOOT, TOP] = [-middle, CONE.baseHeight - middle, middle]; // heights, seen from the middle of a cone

function wallSegment(index: number): Solid {
    const angles = [index, index + 1].map((step) => (step * 2 * Math.PI) / SEGMENTS);
    const points = [[FOOT, CONE.bottom], [TOP, CONE.top]].flatMap(([y, outer]) => [outer, outer - CONE.wall].flatMap((radius) =>
        angles.flatMap((angle) => [radius * Math.cos(angle), y, radius * Math.sin(angle)])));
    return { shape: "hull", points };
}
// The foot is a square with a hole, made of four bars.
function footBars(): SimpleSolid[] {
    const bar = (CONE.base - CONE.hole) / 2;
    const offset = (CONE.hole + bar) / 2;
    const y = (FLOOR + FOOT) / 2;
    return [-1, 1].flatMap((side): SimpleSolid[] => [
        { shape: "box", size: { x: bar, y: CONE.baseHeight, z: CONE.base }, at: { x: side * offset, y, z: 0 } },
        { shape: "box", size: { x: CONE.hole, y: CONE.baseHeight, z: bar }, at: { x: 0, y, z: side * offset } },
    ]);
}
const withShare = (solids: readonly Solid[], share: number) => solids.map((solid) => ({ ...solid, share: share / solids.length }));

// The wall as if it were solid. Its soft tip gives way, as if it were round.
const WALL_OUTLINE: Outline = {
    shape: "lathe", line: [[0, FOOT], [CONE.bottom, FOOT], [CONE.top + CONE.soft * SLOPE, TOP - CONE.soft], [CONE.top - CONE.soft, TOP], [0, TOP]],
};

export const CONE_KIND: PieceKind = {
    label: "cone", mass: CONE.mass, friction: 0.7, bounce: 0.1, stiffness: 45000,
    held: { into: { x: 0, y: 1, z: 0 }, along: { x: 1, y: 0, z: 0 }, at: { x: 0, y: 0.14, z: 0 } }, // by its tip
    solids: [...withShare(Array.from({ length: SEGMENTS }, (_, index) => wallSegment(index)), 1 - FOOT_SHARE), ...withShare(footBars(), FOOT_SHARE)],
    outlines: [WALL_OUTLINE, { shape: "box", size: { x: CONE.base, y: CONE.baseHeight, z: CONE.base }, at: { x: 0, y: (FLOOR + FOOT) / 2, z: 0 } }],
    looks: [
        { shape: "lathe", color: COLORS.cone, line: [
            [CONE.hole / 2, FLOOR], [CONE.bottom - CONE.wall, FOOT], [CONE.top - CONE.wall, TOP], [CONE.top, TOP], [CONE.bottom, FOOT],
        ] },
        ...footBars().map((solid) => ({ ...solid, color: COLORS.cone })),
    ],
};

const cubeSolid: SimpleSolid = { shape: "box", size: { x: CUBE.size, y: CUBE.size, z: CUBE.size }, rounding: CUBE.rounding };
export const CUBE_KIND: PieceKind = {
    label: "cube", mass: CUBE.mass, friction: 0.8, bounce: 0.4, stiffness: 4000,
    held: { into: { x: 0, y: 1, z: 0 }, along: { x: 1, y: 0, z: 0 }, at: { x: 0, y: 0.05, z: 0 } },
    solids: [{ ...cubeSolid, share: 1 }], outlines: [cubeSolid], looks: [{ ...cubeSolid, color: COLORS.cube }],
};

export const HEIGHTS: Readonly<Record<string, number>> = { cone: CONE.height, cube: CUBE.size }; // of a standing piece

// The four staging marks on each side. Teams choose what is on them, so this is only an example.
const MARKS = { x: 1.2, z: [3.09, 1.87, 0.65, -0.57], kinds: ["cone", "cube", "cone", "cone"] };
export const STAGED: readonly StagedPiece[] = [-1, 1].flatMap((side) => MARKS.z.map((z, index) => {
    const kind = MARKS.kinds[index];
    return { kind, position: { x: side * MARKS.x, y: HEIGHTS[kind] / 2, z }, rotation: UPRIGHT };
}));
