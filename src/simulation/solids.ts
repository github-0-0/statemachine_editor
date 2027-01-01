// Makes colliders of the solids of a game or a robot.
import type { ColliderDesc } from "@dimforge/rapier3d-compat";
import type { Solid } from "../games/game.ts";
import type { Physics } from "./physics.ts";

const THINNEST = 0.002; // meters. A flat hull has no inside

// Null for points that have no hull, such as those of a plane.
export function colliderOf({ ColliderDesc: Desc }: Physics, solid: Solid): ColliderDesc | null {
    const { at, turn } = solid;
    const shape = shapeOf(Desc, solid);
    if (!shape) return null;
    if (at) shape.setTranslation(at.x, at.y, at.z);
    if (turn) shape.setRotation(turn);
    return shape;
}

function shapeOf(Desc: Physics["ColliderDesc"], solid: Solid): ColliderDesc | null {
    switch (solid.shape) {
        case "box": {
            const { size, rounding = 0 } = solid;
            const [x, y, z] = [size.x, size.y, size.z].map((length) => Math.max(THINNEST, length) / 2 - rounding);
            return rounding ? Desc.roundCuboid(x, y, z, rounding) : Desc.cuboid(x, y, z);
        }
        case "cylinder": return Desc.cylinder(solid.height / 2, solid.radius);
        case "ball": return Desc.ball(solid.radius);
        case "hull": return Desc.convexHull(Float32Array.from(solid.points));
    }
}
