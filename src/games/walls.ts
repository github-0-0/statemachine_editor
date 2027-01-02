// The last walls of a simulated field. They are behind the real ones, so that nothing that gets over those is lost. Pure.
import type { FieldDescription, Solid } from "./game.ts";

const BEHIND = { ends: 0.9, sides: 1.2 }; // meters from the edge of the field, so that human players have room
const WALL = 0.5; // half of how thick they are
const LONGER = { ends: 6, sides: 7.5 }; // so that they meet at the corners

export const wallsAround = ({ length, width }: Pick<FieldDescription, "length" | "width">) => [-1, 1].flatMap((side): Solid[] => [
    { shape: "box", size: { x: 2 * WALL, y: 6, z: width + LONGER.ends }, at: { x: side * (length / 2 + BEHIND.ends + WALL), y: 3, z: 0 } },
    { shape: "box", size: { x: length + LONGER.sides, y: 6, z: 2 * WALL }, at: { x: 0, y: 3, z: side * (width / 2 + BEHIND.sides + WALL) } },
]);
