// The intake: a roller at one side of the robot that pulls in one cone or cube, holds it, and pushes it out again.
// The piece moves with the surface of the roller. When it is all the way in, it blocks the roller, so its motor stalls.
import type { RigidBody, Rotation, Vector } from "@dimforge/rapier3d-compat";
import type { RobotSize } from "../core/robot-paths.ts";
import { add, cross, dot, inverse, product, scaled, turned } from "./vectors.ts";

export type IntakeSide = "front" | "back" | "left" | "right";
export interface IntakeDescription {
    readonly mechanism: string; // the name of the roller
    readonly side: IntakeSide;
    readonly inward: 1 | -1; // the sign of the voltage that pulls a piece in
}

// Guesses in meters, because the project does not say where the intake is.
const ROLLER_RADIUS = 0.025;
const REACH = { outward: 0.25, up: 0.4 }; // how far from the bumpers and the floor the middle of a piece can be
const MARGIN = 0.05; // at both ends of the roller
const HOLD = { inside: 0, height: 0.37 }; // where a held piece is, measured from the bumpers and the floor. Above them, so that one can see it
const SLOWEST = 0.1; // meters per second that the roller needs to grab a piece
const FASTEST = 3; // meters per second of a piece. A faster roller slips on it

const UP: Vector = { x: 0, y: 1, z: 0 };
// In the coordinates of the robot: X is forward, Z is to the right.
const OUTWARD: Readonly<Record<IntakeSide, Vector>> = {
    front: { x: 1, y: 0, z: 0 }, back: { x: -1, y: 0, z: 0 }, left: { x: 0, y: 0, z: -1 }, right: { x: 0, y: 0, z: 1 },
};

interface Piece {
    readonly body: RigidBody;
}
interface Grip<P> {
    readonly piece: P;
    readonly start: Vector; // where it was grabbed, seen from the robot
    readonly rotation: Rotation;
    readonly path: number; // meters to the place where it is held
    moved: number; // meters of the path
}

export function createIntake<P extends Piece>({ side, inward }: IntakeDescription, size: RobotSize, frame: RigidBody, pieces: readonly P[]) {
    const outward = OUTWARD[side];
    const across = cross(UP, outward);
    const middle: Vector = { x: size.offsetX, y: 0, z: -size.offsetY };
    const isAtEnd = side === "front" || side === "back";
    const [edge, rollerEnd] = isAtEnd ? [size.length / 2, size.width / 2 - MARGIN] : [size.width / 2, size.length / 2 - MARGIN];
    const hold = add(middle, add(scaled(outward, edge - HOLD.inside), scaled(UP, HOLD.height)));
    let grip: Grip<P> | null = null;

    const isHeld = () => grip !== null && grip.moved >= grip.path;
    const seenFromRobot = (point: Vector) => turned(inverse(frame.rotation()), add(point, scaled(frame.translation(), -1)));

    function isInReach(place: Vector) {
        const fromMiddle = add(place, scaled(middle, -1));
        const distance = dot(fromMiddle, outward) - edge;
        return distance > 0 && distance < REACH.outward && Math.abs(dot(fromMiddle, across)) < rollerEnd && place.y < REACH.up;
    }

    function grab() {
        const piece = pieces.find(({ body }) => isInReach(seenFromRobot(body.translation())));
        if (!piece) return;
        const start = seenFromRobot(piece.body.translation());
        const way = add(hold, scaled(start, -1));
        grip = { piece, start, rotation: product(inverse(frame.rotation()), piece.body.rotation()), path: Math.sqrt(dot(way, way)), moved: 0 };
        piece.body.setEnabled(false); // it moves with the robot now, and touches nothing
    }

    function carry({ piece: { body }, start, rotation, path, moved }: Grip<P>) {
        const part = moved / path;
        const flat = add(scaled(start, 1 - part), scaled(hold, part));
        const place = { ...flat, y: start.y + (hold.y - start.y) * Math.sin((part * Math.PI) / 2) }; // up first, over the bumpers
        body.setTranslation(add(frame.translation(), turned(frame.rotation(), place)), true);
        body.setRotation(product(frame.rotation(), rotation), true);
    }

    function release(outwardSpeed = 0) {
        if (!grip) return;
        const { body } = grip.piece;
        body.setEnabled(true);
        body.setLinvel(add(frame.linvel(), scaled(turned(frame.rotation(), outward), outwardSpeed)), true);
        body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        grip = null;
    }

    return {
        // The direction in which the roller cannot turn, or 0.
        blocked: () => (isHeld() ? inward : 0),
        // Called after each step of the world. `rollerSpeed` is in radians per second.
        step(rollerSpeed: number, seconds: number) {
            const speed = Math.min(FASTEST, Math.max(-FASTEST, rollerSpeed * inward * ROLLER_RADIUS)); // positive is inward
            if (!grip && speed > SLOWEST) grab();
            if (!grip) return;
            grip.moved = Math.min(grip.path, grip.moved + speed * seconds);
            carry(grip);
            if (grip.moved < 0) release(-speed);
        },
        release: () => release(),
        state: () => (grip ? { piece: grip.piece, isHeld: isHeld() } : null),
    };
}
