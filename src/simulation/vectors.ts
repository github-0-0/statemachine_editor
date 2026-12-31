// The few vector functions that the simulated world needs. The physics engine has none.
import type { Rotation, Vector } from "@dimforge/rapier3d-compat";

export const add = (a: Vector, b: Vector): Vector => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const scaled = ({ x, y, z }: Vector, factor: number): Vector => ({ x: x * factor, y: y * factor, z: z * factor });
export const dot = (a: Vector, b: Vector) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vector, b: Vector): Vector => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export const length = (vector: Vector) => Math.hypot(vector.x, vector.y, vector.z);

export function turned({ x, y, z, w }: Rotation, vector: Vector): Vector {
    const axis = { x, y, z };
    const twice = scaled(cross(axis, vector), 2);
    return add(add(vector, scaled(twice, w)), cross(axis, twice));
}

// Of rotations: the turn back, and `second` followed by `first`.
export const inverse = ({ x, y, z, w }: Rotation): Rotation => ({ x: -x, y: -y, z: -z, w });
export function product(first: Rotation, second: Rotation): Rotation {
    const axis = add(add(scaled(second, first.w), scaled(first, second.w)), cross(first, second));
    return { ...axis, w: first.w * second.w - dot(first, second) };
}
