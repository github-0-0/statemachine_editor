// The velocity of a body while several contacts push it during one step. Calling the engine for each push would be slow.
import type { RigidBody, SdpMatrix3, Vector } from "@dimforge/rapier3d-compat";
import { add, cross, dot, scaled } from "./vectors.ts";

const times = ({ m11, m12, m13, m22, m23, m33 }: SdpMatrix3, { x, y, z }: Vector): Vector =>
    ({ x: m11 * x + m12 * y + m13 * z, y: m12 * x + m22 * y + m23 * z, z: m13 * x + m23 * y + m33 * z });

// How easily an impulse at a point changes the velocity there, in its own direction. In 1/kg.
export function mobility(body: RigidBody, point: Vector, direction: Vector) {
    const lever = cross(add(point, scaled(body.worldCom(), -1)), direction);
    return body.invMass() + dot(times(body.effectiveWorldInvInertia(), lever), lever);
}

export interface PushedBody {
    velocityAt(point: Vector): Vector;
    push(point: Vector, impulse: Vector): void;
    mobility(point: Vector, direction: Vector): number;
    apply(): void; // tells the engine
}

// `soon` is a change of its velocity that the next step of the engine makes, such as that of gravity.
export function pushed(body: RigidBody, soon: Vector = { x: 0, y: 0, z: 0 }): PushedBody {
    const middle = body.worldCom();
    const lightness = body.invMass();
    const turnLightness = body.effectiveWorldInvInertia();
    let linear = add(body.linvel(), soon);
    let angular: Vector = body.angvel();
    const leverOf = (point: Vector) => add(point, scaled(middle, -1));
    return {
        velocityAt: (point) => add(linear, cross(angular, leverOf(point))),
        push(point, impulse) {
            linear = add(linear, scaled(impulse, lightness));
            angular = add(angular, times(turnLightness, cross(leverOf(point), impulse)));
        },
        mobility(point, direction) {
            const lever = cross(leverOf(point), direction);
            return lightness + dot(times(turnLightness, lever), lever);
        },
        apply() {
            body.setLinvel(add(linear, scaled(soon, -1)), true);
            body.setAngvel(angular, true);
        },
    };
}
