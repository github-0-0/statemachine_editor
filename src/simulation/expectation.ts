// Wheels and rollers push before the engine makes its step, so they cannot see what the engine will do to the same body: an
// arm pulls at the robot, and a wall stops a piece. Most of that is the same as in the step before. So this learns it, and
// the wheels and rollers expect it. Without that, a robot would creep while it stands, and a held piece would turn slowly.
import type { RigidBody, Vector } from "@dimforge/rapier3d-compat";
import { add, cross, inverse, product, scaled } from "./vectors.ts";

const LEARNING = 0.2; // how much one step counts. A single hit should not count much
const STILL: Vector = { x: 0, y: 0, z: 0 };
const AT_REST = { linear: STILL, angular: STILL };
const change = (from: Vector, to: Vector) => add(to, scaled(from, -1));

export function createExpectation(body: RigidBody) {
    let expected = AT_REST; // how the engine will change the speed
    let moved = AT_REST; // how fast the body really was in the last step
    const look = () => ({ linear: body.linvel(), angular: body.angvel(), middle: body.worldCom(), rotation: body.rotation() });
    let before = look();
    const at = ({ linear, angular }: typeof AT_REST, point: Vector) => add(linear, cross(angular, change(before.middle, point)));
    const learned = (known: Vector, next: Vector) => add(scaled(known, 1 - LEARNING), scaled(next, LEARNING));

    return {
        // How much faster a point of the body will be after the step of the engine.
        changeAt: (point: Vector) => at(expected, point),
        // How fast a point of the body was during the last step. The speed that the engine tells is not always the one that
        // it moved the body with.
        speedAt: (point: Vector) => at(moved, point),
        // Called right before the step of the engine, and right after it.
        watch() {
            before = look();
        },
        learn(seconds: number) {
            const turn = product(body.rotation(), inverse(before.rotation));
            moved = {
                linear: scaled(change(before.middle, body.worldCom()), 1 / seconds),
                angular: scaled(turn, (2 * Math.sign(turn.w)) / seconds),
            };
            expected = {
                linear: learned(expected.linear, change(before.linear, moved.linear)),
                angular: learned(expected.angular, change(before.angular, moved.angular)),
            };
        },
        forget() {
            expected = AT_REST;
        },
    };
}
export type Expectation = ReturnType<typeof createExpectation>;
