// Describes the robot model for the physics of the field simulation: which of its parts a mechanism moves as one body with a
// joint, and the meshes of all parts. Loaded together with scene.ts.
import * as THREE from "../../vendor/three/three.module.js";
import type { RobotSize } from "../core/robot-paths.ts";
import type { BodyDescription, PartMesh, PartMotion } from "../simulation/robot-description.ts";
import type { Robot } from "./types.ts";

// A subsystem that moves a part of the robot model.
export interface Driver {
    readonly name: string; // of its mechanism in the simulation
    readonly part: string;
    readonly range: readonly [min: number, max: number]; // of the mechanism, in meters or radians
}
// Where a part is, as a motion from its rest, while the mechanisms are somewhere. The others are at 0.
export type MotionAt = (part: string | null, positions: Readonly<Record<string, number>>) => THREE.Matrix4;

// A part that only the 3D view can move, and the body it is on.
export interface Carried {
    readonly part: string;
    readonly base: string | null;
}
export interface PhysicalParts {
    readonly bodies: readonly BodyDescription[];
    readonly carried: readonly Carried[];
}

const SMALLEST = 0.04; // meters. Smaller meshes, such as screws, never hit anything
const UNDER_BUMPERS = 0.2; // meters above the floor. The bumpers and wheels are there already
const SAMPLES = [0.45, 0.5, 0.55]; // of the travel, where a part is looked at
const SAME = 1e-4; // meters or radians

/* ---- How parts move ---- */
const isSame = (a: THREE.Matrix4, b: THREE.Matrix4) => a.elements.every((value, i) => Math.abs(value - b.elements[i]) < SAME);

const at = ([min, max]: Driver["range"], share: number) => min + (max - min) * share;
const plain = ({ x, y, z }: THREE.Vector3) => ({ x, y, z });

// The joint that makes this motion, if a mechanism at `value` moves the part `motionOf(value)`. Null if that is no joint.
function jointOf({ name, range }: Driver, motionOf: (value: number) => THREE.Matrix4): BodyDescription["joint"] {
    const values = SAMPLES.map((share) => at(range, share));
    const [low, middle, high] = values.map(motionOf);
    const moved = high.clone().multiply(low.clone().invert()); // from the low sample to the high one
    const travel = values[2] - values[0];
    const turn = new THREE.Quaternion().setFromRotationMatrix(moved);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(turn.w)));
    const joint = angle < SAME ? slideOf(moved) : turnOf(moved, turn, angle);
    if (!joint || !(travel > 0)) return null;
    const scale = joint.size / travel;
    const placed = { name, motion: joint.motion, axis: joint.axis, pivot: joint.pivot };
    const motionBy = (size: number) => matrixOf({ ...placed, size });
    // Where it is at 0, if it moves evenly from there.
    const offset = offsetOf(placed, low) - scale * values[0];
    if (!values.every((value, i) => isSame(motionBy(scale * value + offset), [low, middle, high][i]))) return null;
    return { mechanism: name, motion: joint.motion, axis: plain(joint.axis), pivot: plain(joint.pivot), scale, offset };
}

interface Movement {
    readonly motion: "linear" | "rotational";
    readonly axis: THREE.Vector3;
    readonly pivot: THREE.Vector3;
    readonly size: number; // meters or radians
}
function slideOf(moved: THREE.Matrix4): Movement | null {
    const offset = new THREE.Vector3().setFromMatrixPosition(moved);
    const size = offset.length();
    return size < SAME ? null : { motion: "linear", axis: offset.divideScalar(size), pivot: new THREE.Vector3(), size };
}
// The axis of a turn goes through the point that it leaves where it is.
function turnOf(moved: THREE.Matrix4, turn: THREE.Quaternion, angle: number): Movement {
    const axis = new THREE.Vector3(turn.x, turn.y, turn.z).multiplyScalar(turn.w < 0 ? -1 : 1).normalize();
    const shift = new THREE.Vector3().setFromMatrixPosition(moved);
    const pivot = shift.clone().add(axis.clone().cross(shift).divideScalar(Math.tan(angle / 2))).divideScalar(2);
    return { motion: "rotational", axis, pivot, size: angle };
}
function matrixOf({ motion, axis, pivot, size }: Movement) {
    if (motion === "linear") return new THREE.Matrix4().makeTranslation(axis.clone().multiplyScalar(size));
    const matrix = new THREE.Matrix4().makeRotationAxis(axis, size);
    return matrix.setPosition(pivot.clone().sub(pivot.clone().applyMatrix4(matrix)));
}
// How far along its joint a part is, if this is its motion.
function offsetOf({ motion, axis }: Omit<Movement, "size">, matrix: THREE.Matrix4) {
    if (motion === "linear") return new THREE.Vector3().setFromMatrixPosition(matrix).dot(axis);
    const { x, y, z, w } = new THREE.Quaternion().setFromRotationMatrix(matrix);
    return 2 * Math.atan2(axis.dot(new THREE.Vector3(x, y, z)), w);
}

// Every part, with those that carry others first.
function inOrder({ joints }: Robot) {
    const parents = new Map(joints.map(({ name, parent = null }) => [name, parent]));
    const depthOf = (name: string | null): number => (name === null ? 0 : 1 + depthOf(parents.get(name) ?? null));
    return joints.map(({ name }) => ({ name, parent: parents.get(name)! })).sort((a, b) => depthOf(a.name) - depthOf(b.name));
}

export function describeParts(robot: Robot, drivers: readonly Driver[], motionAt: MotionAt): PhysicalParts {
    const resting = Object.fromEntries(drivers.map(({ name, range }) => [name, at(range, SAMPLES[1])]));
    const bodies: BodyDescription[] = [];
    const carried: Carried[] = [];
    const baseOf = new Map<string | null, string | null>([[null, null]]); // of each part, the body that carries it
    for (const { name, parent } of inOrder(robot)) {
        const base = baseOf.get(parent) ?? null;
        const relative = (positions: Readonly<Record<string, number>>) => motionAt(base, positions).invert().multiply(motionAt(name, positions));
        const movers = drivers.filter(({ name: mechanism, range }) =>
            !isSame(relative({ ...resting, [mechanism]: at(range, SAMPLES[0]) }), relative({ ...resting, [mechanism]: at(range, SAMPLES[2]) })));
        const [driver] = movers;
        const joint = movers.length === 1 && driver.part === name ? jointOf(driver, (value) => relative({ ...resting, [driver.name]: value })) : null;
        baseOf.set(name, joint ? name : base);
        bodies.push({ name, parent: base, joint, solids: [] });
        if (!joint && movers.length) carried.push({ part: name, base });
    }
    return { bodies, carried };
}

export function motionData(matrix: THREE.Matrix4): PartMotion {
    const [position, { x, y, z, w }] = [new THREE.Vector3().setFromMatrixPosition(matrix), new THREE.Quaternion().setFromRotationMatrix(matrix)];
    return { position: plain(position), rotation: { x, y, z, w } };
}

/* ---- Meshes ---- */
// The part that an object of the robot model belongs to, or null for the frame.
export function partOf(robot: Robot, object: THREE.Object3D): string | null {
    const names = new Map<THREE.Object3D, string>([...robot.parts].map(([name, { node }]) => [node, name]));
    for (let at: THREE.Object3D | null = object; at; at = at.parent) if (names.has(at)) return names.get(at)!;
    return null;
}

// The corners of a mesh, in robot coordinates with every joint at rest. `restOf` says how a part gets there from where it is.
export function cornersAtRest(mesh: THREE.Mesh, restOf: THREE.Matrix4) {
    const corners = mesh.geometry.getAttribute("position");
    const matrix = restOf.clone().multiply(mesh.matrixWorld);
    const point = new THREE.Vector3();
    const vertices = new Float32Array(3 * corners.count);
    for (let i = 0; i < corners.count; i++) point.fromBufferAttribute(corners, i).applyMatrix4(matrix).toArray(vertices, 3 * i);
    return vertices;
}

function isUnderBumpers({ min, max }: THREE.Box3, { length, width, offsetX, offsetY }: RobotSize) {
    return max.y < UNDER_BUMPERS && Math.max(Math.abs(min.x - offsetX), Math.abs(max.x - offsetX)) <= length / 2
        && Math.max(Math.abs(min.z + offsetY), Math.abs(max.z + offsetY)) <= width / 2;
}

// All meshes that something can hit. `restOf` is the way of a part from where it is drawn to its rest.
export function meshesOf(robot: Robot, size: RobotSize, restOf: (part: string | null) => THREE.Matrix4): PartMesh[] {
    return robot.meshes.flatMap(({ mesh }): PartMesh[] => {
        const box = mesh.geometry.boundingBox ?? new THREE.Box3().setFromBufferAttribute(mesh.geometry.getAttribute("position") as THREE.BufferAttribute);
        if (Math.max(...box.getSize(new THREE.Vector3()).toArray()) * mesh.matrixWorld.getMaxScaleOnAxis() < SMALLEST) return [];
        const part = partOf(robot, mesh);
        const vertices = cornersAtRest(mesh, restOf(part));
        if (part === null && isUnderBumpers(new THREE.Box3().setFromArray(vertices), size)) return [];
        const { index } = mesh.geometry;
        const indices = index ? Uint32Array.from(index.array) : Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
        return [{ part, vertices, indices }];
    });
}
