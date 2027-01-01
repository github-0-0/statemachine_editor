// The velocity of a body while several contacts push it during one step. Calling the engine for each push would be slow.
import type { RigidBody, Vector } from "@dimforge/rapier3d-compat";
import { add, cross, dot, scaled } from "./vectors.ts";

// How easily a body turns, about the axes of the world. Copied, because Rapier 0.21 gives a view of memory that its next
// call overwrites.
function turnLightnessOf(body: RigidBody) {
    const { m11, m12, m13, m22, m23, m33 } = body.effectiveWorldInvInertia();
    return { m11, m12, m13, m22, m23, m33 };
}
type Matrix = ReturnType<typeof turnLightnessOf>;

const times = ({ m11, m12, m13, m22, m23, m33 }: Matrix, { x, y, z }: Vector): Vector =>
    ({ x: m11 * x + m12 * y + m13 * z, y: m12 * x + m22 * y + m23 * z, z: m13 * x + m23 * y + m33 * z });

// How easily an impulse at a point changes the velocity there, in its own direction. In 1/kg.
export function mobility(body: RigidBody, point: Vector, direction: Vector) {
    const lever = cross(add(point, scaled(body.worldCom(), -1)), direction);
    return body.invMass() + dot(times(turnLightnessOf(body), lever), lever);
}

export interface PushedBody {
    velocityAt(point: Vector): Vector;
    push(point: Vector, impulse: Vector): void;
    mobility(point: Vector, direction: Vector): number;
    apply(): void; // tells the engine
}

// A body that is held much more firmly than it seems, such as a part of an arm with its joints and motors. During this step
// it moves on as if nothing pushed it, and it feels the pushes in the next step of the engine.
export function firm(body: RigidBody): PushedBody {
    const [linear, angular, middle] = [body.linvel(), body.angvel(), body.worldCom()];
    let force: Vector = { x: 0, y: 0, z: 0 };
    let torque: Vector = { x: 0, y: 0, z: 0 };
    const leverOf = (point: Vector) => add(point, scaled(middle, -1));
    return {
        velocityAt: (point) => add(linear, cross(angular, leverOf(point))),
        push(point, impulse) {
            force = add(force, impulse);
            torque = add(torque, cross(leverOf(point), impulse));
        },
        mobility: () => 0,
        apply() {
            body.applyImpulse(force, true);
            body.applyTorqueImpulse(torque, true);
        },
    };
}

export function pushed(body: RigidBody): PushedBody {
    const middle = body.worldCom();
    const lightness = body.invMass();
    const turnLightness = turnLightnessOf(body);
    let linear: Vector = body.linvel();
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
            body.setLinvel(linear, true);
            body.setAngvel(angular, true);
        },
    };
}
