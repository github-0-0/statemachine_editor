// The intake: a roller that pulls in one cone or cube, holds it, and pushes it out again. It can be on a part that moves.
// The piece moves with the surface of the roller. When it is all the way in, it blocks the roller, so its motor stalls.
import type { RigidBody, Rotation, Vector } from "@dimforge/rapier3d-compat";
import { add, dot, inverse, length, product, scaled, turned } from "./vectors.ts";

// In the coordinates of the robot while all its parts are at rest: X is forward, Y up and Z to the right.
export interface IntakePlace {
    readonly position: Vector; // the middle of the box in which the middle of a piece has to be
    readonly size: Vector; // of this box
    readonly hold: Vector; // the middle of a piece that it holds
}
export interface IntakeDescription extends IntakePlace {
    readonly mechanism: string; // the name of the roller
    readonly inward: 1 | -1; // the sign of the voltage that pulls a piece in
}
// How far the part with the intake has moved from its rest, seen from the robot.
export interface PartMotion {
    readonly position: Vector;
    readonly rotation: Rotation;
}

// Guesses in meters.
const ROLLER_RADIUS = 0.025;
const SHORTEST_EXIT = 0.1; // that a piece moves before the roller lets it go
const SLOWEST = 0.3; // meters per second that the roller needs to move a piece
const PUSH = 1; // meters per second that a pushed out piece gets besides the speed of the roller, because it was squeezed
const FASTEST = 3; // meters per second of a piece. A faster roller slips on it

interface Piece {
    readonly body: RigidBody;
}
interface Grip<P> {
    readonly piece: P;
    start: Vector; // from the holding point to where its path begins
    readonly rotation: Rotation;
    path: number; // meters from there to the place where it is held
    moved: number; // meters of the path
}

export function createIntake<P extends Piece>({ position, size, hold, inward }: IntakeDescription, frame: RigidBody, pieces: readonly P[]) {
    let motion: PartMotion = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
    let grip: Grip<P> | null = null;

    // A piece is pushed out from the holding point through the middle of the box, or forward if both are the same.
    const wayOut = add(position, scaled(hold, -1));
    const outward = length(wayOut) > 0.001 ? scaled(wayOut, 1 / length(wayOut)) : { x: 1, y: 0, z: 0 };
    const exit = Math.max(SHORTEST_EXIT, length(wayOut));

    const isHeld = () => grip !== null && grip.moved >= grip.path;
    const rotationNow = () => product(frame.rotation(), motion.rotation);

    // Between the world and the intake, whose origin is the holding point. Its axes are those of the robot at rest.
    function toWorld(point: Vector) {
        const onRobot = add(motion.position, turned(motion.rotation, add(hold, point)));
        return add(frame.translation(), turned(frame.rotation(), onRobot));
    }
    function fromWorld(point: Vector) {
        const onRobot = turned(inverse(frame.rotation()), add(point, scaled(frame.translation(), -1)));
        return add(turned(inverse(motion.rotation), add(onRobot, scaled(motion.position, -1))), scaled(hold, -1));
    }

    function isInReach(place: Vector) {
        const { x, y, z } = add(place, scaled(wayOut, -1));
        return Math.abs(x) < size.x / 2 && Math.abs(y) < size.y / 2 && Math.abs(z) < size.z / 2;
    }

    function grab() {
        const piece = pieces.find(({ body }) => isInReach(fromWorld(body.translation())));
        if (!piece) return;
        const start = fromWorld(piece.body.translation());
        grip = { piece, start, rotation: product(inverse(rotationNow()), piece.body.rotation()), path: length(start), moved: 0 };
        piece.body.setEnabled(false); // it moves with the robot now, and touches nothing
    }

    // First sideways and then in, so that a piece from the floor goes over the bumpers.
    function carry({ piece: { body }, start, rotation, path, moved }: Grip<P>) {
        const left = 1 - moved / path;
        const rest = scaled(outward, dot(start, outward));
        const toTheSide = add(start, scaled(rest, -1));
        body.setTranslation(toWorld(add(scaled(rest, left), scaled(toTheSide, 1 - Math.sin(((1 - left) * Math.PI) / 2)))), true);
        body.setRotation(product(rotationNow(), rotation), true);
    }

    function release(outwardSpeed = 0) {
        if (!grip) return;
        const { body } = grip.piece;
        body.setEnabled(true);
        body.setLinvel(add(frame.linvel(), scaled(turned(rotationNow(), outward), outwardSpeed)), true);
        body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        grip = null;
    }

    return {
        // The direction in which the roller cannot turn, or 0.
        blocked: () => (isHeld() ? inward : 0),
        move(next: PartMotion) { motion = next; },
        // Called after each step of the world. `rollerSpeed` is in radians per second, `voltage` is that of its motor.
        step(rollerSpeed: number, voltage: number, seconds: number) {
            const speed = Math.min(FASTEST, Math.max(-FASTEST, rollerSpeed * inward * ROLLER_RADIUS)); // positive is inward
            const isMoving = Math.abs(speed) > SLOWEST;
            // A roller that only runs down after it was switched off takes nothing new.
            if (!grip && isMoving && speed > 0 && voltage * inward > 0) grab();
            if (!grip) return;
            if (!isMoving) return isHeld() ? carry(grip) : release();
            if (isHeld() && speed < 0) Object.assign(grip, { start: scaled(outward, exit), path: exit, moved: exit }); // straight out
            grip.moved = Math.min(grip.path, grip.moved + speed * seconds);
            carry(grip);
            if (grip.moved < 0) release(PUSH - speed);
        },
        release: () => release(),
        state: () => (grip ? { piece: grip.piece, isHeld: isHeld() } : null),
    };
}
