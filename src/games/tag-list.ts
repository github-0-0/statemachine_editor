// AprilTags of a field, written as in WPILib's file of that year: measured from the corner of the blue alliance. Pure.
import { product, turnAbout } from "../simulation/vectors.ts";
import type { FieldDescription, FieldTag } from "./game.ts";

// X, Y and the height in meters, and where its face looks in degrees: 0 is away from the blue wall, and 90 to the left as
// seen from there. A tag can look up by a few degrees too, or down with a negative number.
export type TagRow = readonly [id: number, x: number, y: number, height: number, heading: number, up?: number];

const radians = (degrees: number) => (degrees * Math.PI) / 180;

export const tagsFrom = (rows: readonly TagRow[], { length, width }: Pick<FieldDescription, "length" | "width">) =>
    rows.map(([id, x, y, height, heading, up = 0]): FieldTag => ({
        id, position: { x: x - length / 2, y: height, z: width / 2 - y },
        rotation: product(turnAbout({ x: 0, y: 1, z: 0 }, radians(heading)), turnAbout({ x: 0, y: 0, z: 1 }, radians(up))),
    }));
