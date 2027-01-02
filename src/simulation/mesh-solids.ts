// Makes solids for the physics engine of the meshes of a robot model. A mesh that is nearly convex, as most parts of a robot
// are, becomes its hull. One with a large hollow, such as a bracket around something, becomes several hulls.
import type { Vector } from "@dimforge/rapier3d-compat";
import type { Solid } from "../games/game.ts";
import type { Physics } from "./physics.ts";
import type { BodyDescription, PartMesh, RobotDescription, RollerDescription } from "./robot-description.ts";
import { add, cross, dot, length, normalized, scaled } from "./vectors.ts";

const HOLLOW = 0.35; // of its hull that a mesh fills at most, if it is worth several hulls
const LARGE = 0.08; // meters. Smaller meshes are always one hull
const SPLITTING = { maxConvexHulls: 8, resolution: 32, concavity: 0.05 };
const MARGIN = { around: 1.1, along: 0.05 }; // of a roller: what is this near to it belongs to it

// Evenly spread, so that a hull of the farthest points has nearly the shape of the mesh.
const DIRECTIONS: readonly Vector[] = [-2, -1, 0, 1, 2].flatMap((x) => [-2, -1, 0, 1, 2].flatMap((y) => [-2, -1, 0, 1, 2].map((z) => ({ x, y, z }))))
    .filter(({ x, y, z }) => Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) === 2).map(normalized);

const pointAt = (values: ArrayLike<number>, index: number): Vector => ({ x: values[3 * index], y: values[3 * index + 1], z: values[3 * index + 2] });

// The corners of a mesh that are the farthest in some direction.
function farthestPoints(vertices: ArrayLike<number>): Vector[] {
    const found = new Set<number>();
    for (const { x, y, z } of DIRECTIONS) {
        let [best, farthest] = [0, -Infinity];
        for (let i = 0; i < vertices.length; i += 3) {
            const distance = vertices[i] * x + vertices[i + 1] * y + vertices[i + 2] * z;
            if (distance > farthest) [best, farthest] = [i / 3, distance];
        }
        found.add(best);
    }
    return [...found].map((index) => pointAt(vertices, index));
}

const hullOf = (points: readonly Vector[]): Solid => ({ shape: "hull", points: points.flatMap(({ x, y, z }) => [x, y, z]) });

// The space inside a closed mesh: the sum of the pyramids from the origin to each triangle.
function volumeOf({ vertices, indices }: PartMesh) {
    let sum = 0;
    for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((corner) => pointAt(vertices, indices[i + corner]));
        sum += dot(a, cross(b, c)) / 6;
    }
    return Math.abs(sum);
}

function isOfRoller(points: readonly Vector[], { position, axis, radius, width }: RollerDescription) {
    return points.every((point) => {
        const offset = add(point, scaled(position, -1));
        const along = dot(offset, axis);
        return Math.abs(along) <= width / 2 + MARGIN.along && length(add(offset, scaled(axis, -along))) <= radius * MARGIN.around;
    });
}

// Fills in the solids of a robot whose parts come as meshes. Slow, so this is done once, before the world starts.
export function withSolids(RAPIER: Physics, robot: RobotDescription, meshes: readonly PartMesh[]): RobotDescription {
    const { ColliderDesc, Compound, ConvexPolyhedron } = RAPIER;
    const workshop = new RAPIER.World({ x: 0, y: 0, z: 0 }); // only to measure shapes
    const rollers = robot.intake?.rollers ?? [];

    function solidsOf(mesh: PartMesh): Solid[] {
        const points = farthestPoints(mesh.vertices);
        if (rollers.some((roller) => roller.part === mesh.part && isOfRoller(points, roller))) return [];
        const size = Math.max(...["x" as const, "y" as const, "z" as const].map((axis) =>
            Math.max(...points.map((point) => point[axis])) - Math.min(...points.map((point) => point[axis]))));
        const shape = ColliderDesc.convexHull(Float32Array.from(points.flatMap(({ x, y, z }) => [x, y, z])));
        if (!shape) return []; // flat or a line
        if (size < LARGE || volumeOf(mesh) > HOLLOW * workshop.createCollider(shape).volume()) return [hullOf(points)];
        const hulls = split(mesh);
        return hulls.length ? hulls : [hullOf(points)];
    }
    // Several hulls that together are the mesh.
    function split({ vertices, indices }: PartMesh): Solid[] {
        const shape = ColliderDesc.convexDecomposition(vertices, indices, SPLITTING)?.shape;
        if (!(shape instanceof Compound)) return [];
        return shape.shapes.flatMap((part, index) => (part instanceof ConvexPolyhedron ? [{ ...hullOf(farthestPoints(part.vertices)), at: shape.positions[index] }] : []));
    }
    const solidsOn = (part: string | null) => meshes.filter((mesh) => mesh.part === part).flatMap(solidsOf);
    const bodies = robot.bodies.map((body): BodyDescription => ({ ...body, solids: [...body.solids, ...solidsOn(body.name)] }));
    const frameSolids = [...robot.frameSolids, ...solidsOn(null)];
    workshop.free();
    return { ...robot, bodies, frameSolids };
}
