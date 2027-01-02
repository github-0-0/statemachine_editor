// Where the red alliance finds what the blue one has: fields are mirrored or turned around, as the game says. Pure.
import type { FieldPose } from "../core/path-drive.ts";
import type { Alliance, FieldDescription } from "./game.ts";

// Given for the blue alliance.
export function poseFor(alliance: Alliance, pose: FieldPose, { length, width, symmetry }: Pick<FieldDescription, "length" | "width" | "symmetry">): FieldPose {
    if (alliance === "blue") return pose;
    const { x, y, heading } = pose;
    return symmetry === "mirrored" ? { x: length - x, y, heading: 180 - heading } : { x: length - x, y: width - y, heading: heading + 180 };
}
