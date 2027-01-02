// The AprilTags of 2023, where WPILib's 2023-chargedup.json has them. Each grid has three, and each double substation one.
import type { FieldTag } from "../game.ts";

const FACING = { toBlue: { x: 0, y: 1, z: 0, w: 0 }, toRed: { x: 0, y: 0, z: 0, w: 1 } };
const GRID = { x: 7.243, height: 0.463 };
const SUBSTATION = { x: 7.908, height: 0.695, z: -2.743 };
const COLUMNS = [2.935, 1.259, -0.418]; // Z of the middle column of each part of a grid

const gridTag = (id: number, side: -1 | 1, z: number): FieldTag =>
    ({ id, position: { x: side * GRID.x, y: GRID.height, z }, rotation: side < 0 ? FACING.toRed : FACING.toBlue });
const substationTag = (id: number, side: -1 | 1): FieldTag =>
    ({ id, position: { x: side * SUBSTATION.x, y: SUBSTATION.height, z: SUBSTATION.z }, rotation: side < 0 ? FACING.toRed : FACING.toBlue });

const [far, middle, near] = COLUMNS;
export const TAGS: readonly FieldTag[] = [
    gridTag(1, 1, far), gridTag(2, 1, middle), gridTag(3, 1, near), substationTag(4, 1),
    substationTag(5, -1), gridTag(6, -1, near), gridTag(7, -1, middle), gridTag(8, -1, far),
];
