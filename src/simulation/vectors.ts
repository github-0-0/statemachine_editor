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

export const normalized = (vector: Vector): Vector => scaled(vector, 1 / (length(vector) || 1));

export function turnAbout(axis: Vector, angle: number): Rotation {
    return { ...scaled(axis, Math.sin(angle / 2)), w: Math.cos(angle / 2) };
}

// The shortest turn from one direction to another one. Both have the length 1.
export function turnBetween(from: Vector, to: Vector): Rotation {
    const cosine = dot(from, to);
    if (cosine < -0.999999) { // half a turn, about anything that is square to it
        const other = Math.abs(from.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
        return { ...normalized(cross(from, other)), w: 0 };
    }
    const axis = cross(from, to);
    const size = Math.sqrt(2 * (1 + cosine));
    return { ...scaled(axis, 1 / size), w: size / 2 };
}
export const turnFromX = (axis: Vector) => turnBetween({ x: 1, y: 0, z: 0 }, axis);
