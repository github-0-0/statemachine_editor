// The intake: a roller that pulls in one cone or cube, holds it, and pushes it out again. It can be on a part that moves.
// The piece moves with the surface of the roller. When it is all the way in, it blocks the roller, so its motor stalls.
import type { RigidBody, Rotation, Vector } from "@dimforge/rapier3d-compat";
import { add, cross, dot, inverse, length, product, scaled, turned } from "./vectors.ts";

// In the coordinates of the robot while all its parts are at rest: X is forward, Y up and Z to the right.
export interface IntakePlace {
    readonly position: Vector; // the middle of the roller, and of a piece that it holds
    readonly outward: Vector; // where the pieces come from, of length 1
    readonly across: Vector; // along the roller, of length 1
    readonly width: number;
    readonly height: number; // of the space for the middle of a piece, half on each side of the roller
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
export const REACH = 0.25; // outward from the roller to the middle of a piece
const EXIT = 0.15; // from the roller to the middle of a piece that it lets go while it pushes it out
const SLOWEST = 0.3; // meters per second that the roller needs to move a piece
const PUSH = 1; // meters per second that a pushed out piece gets besides the speed of the roller, because it was squeezed
const FASTEST = 3; // meters per second of a piece. A faster roller slips on it

interface Piece {
    readonly body: RigidBody;
}
interface Grip<P> {
    readonly piece: P;
    start: Vector; // from the roller to where its path begins
    readonly rotation: Rotation;
    path: number; // meters from there to the place where it is held
    moved: number; // meters of the path
}

export function createIntake<P extends Piece>({ position, outward, across, width, height, inward }: IntakeDescription, frame: RigidBody, pieces: readonly P[]) {
    let motion: PartMotion = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
    let grip: Grip<P> | null = null;

    const isHeld = () => grip !== null && grip.moved >= grip.path;
    const rotationNow = () => product(frame.rotation(), motion.rotation);

    // Between the world and the intake, whose origin is the middle of the roller. Its axes are those of the robot at rest.
    function toWorld(point: Vector) {
        const onRobot = add(motion.position, turned(motion.rotation, add(position, point)));
        return add(frame.translation(), turned(frame.rotation(), onRobot));
    }
    function fromWorld(point: Vector) {
        const onRobot = turned(inverse(frame.rotation()), add(point, scaled(frame.translation(), -1)));
        return add(turned(inverse(motion.rotation), add(onRobot, scaled(motion.position, -1))), scaled(position, -1));
    }

    function isInReach(place: Vector) {
        const distance = dot(place, outward);
        return distance > 0 && distance < REACH && Math.abs(dot(place, across)) < width / 2
            && Math.abs(dot(place, cross(outward, across))) < height / 2;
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
        const sideways = cross(outward, across);
        const toTheSide = scaled(sideways, dot(start, sideways));
        const rest = add(start, scaled(toTheSide, -1));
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
            if (isHeld() && speed < 0) Object.assign(grip, { start: scaled(outward, EXIT), path: EXIT, moved: EXIT }); // straight out
            grip.moved = Math.min(grip.path, grip.moved + speed * seconds);
            carry(grip);
            if (grip.moved < 0) release(PUSH - speed);
        },
        release: () => release(),
        state: () => (grip ? { piece: grip.piece, isHeld: isHeld() } : null),
    };
}
