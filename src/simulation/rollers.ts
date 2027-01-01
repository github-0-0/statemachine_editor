// The rollers of an intake. Each one is a row of soft wheels that turn together: where a wheel is squeezed by a piece, a
// spring pushes the two apart, and friction pulls the piece along with the surface. Nothing else holds a piece, so it slips
// if the grip is too small, and it holds the rollers back if it cannot move on, which stalls their motor.
import type { RigidBody, Vector } from "@dimforge/rapier3d-compat";
import { UPRIGHT, type Outline, type PieceKind, type Placed } from "../games/game.ts";
import { createExpectation, type Expectation } from "./expectation.ts";
import { firm, pushed, type PushedBody } from "./impulses.ts";
import { nearestTo, reachOf } from "./outlines.ts";
import { placeOfBody, within, type Mount } from "./robot-bodies.ts";
import type { RollerDescription } from "./robot-description.ts";
import { add, cross, dot, length, normalized, scaled, turned } from "./vectors.ts";

const WHEEL = 0.02; // meters between two wheels
const GRIP = 1.1; // the friction of soft rubber
const DAMPING = 0.7; // of the squeezed rubber. 1 would not swing at all
const SOFT = { depth: 0.02, hardening: 20 }; // squeezed farther than this many meters, a wheel and a piece get that much stiffer
const ROUNDS = 10; // the contacts share the load better with more of them
const SHEAR = 3; // how much stiffer the rubber is along its surface
const END_ON = 0.3; // a wheel that is touched from its flat end does not roll anything. This is how much of it may be sideways
const STILL: Vector = { x: 0, y: 0, z: 0 };

export interface RollerPiece {
    readonly kind: PieceKind;
    readonly body: RigidBody;
}
interface TouchedBody extends PushedBody {
    readonly expectation: Expectation;
}
interface Contact {
    readonly wheel: string; // which wheel touches which piece
    readonly piece: TouchedBody;
    readonly part: TouchedBody;
    readonly point: Vector;
    readonly expected: Vector; // how much faster the piece will be there after the step of the engine
    readonly normal: Vector; // from the wheel to the piece
    readonly along: Vector; // where the surface of the turning wheel goes
    readonly across: Vector;
    readonly lever: number; // meters per radian of the shaft that the surface moves along
    readonly springs: readonly [normal: Spring, along: Spring, across: Spring]; // of the rubber
    force: [normal: number, along: number, across: number]; // impulses so far
    readonly shear: Shear;
    hold: number; // from 0 to 1: how much of the wanted friction there is
}
// How far the rubber of a wheel is bent along its surface since it sticks to a piece, in meters. It wants to go back, so a
// piece that is held for long does not slowly creep out.
type Shear = readonly [along: number, across: number];
const NONE: Shear = [0, 0];
// How fast the piece moves past the axle of the wheel.
const slipOf = ({ piece, part, point, expected }: Contact) => add(add(piece.velocityAt(point), expected), scaled(part.velocityAt(point), -1));

// A soft constraint. It behaves like a spring with a damper, but does not overshoot however stiff it is.
interface Spring {
    readonly speed: number; // at which it wants to go back
    readonly softness: number;
    readonly mass: number; // what an impulse has to move
}
// `lightness` is how easily an impulse changes the speed there.
function springOf(bent: number, stiffness: number, lightness: number, seconds: number): Spring {
    const damping = 2 * DAMPING * Math.sqrt(stiffness / lightness);
    const give = seconds * (damping + seconds * stiffness);
    return { speed: (bent * seconds * stiffness) / give, softness: 1 / give, mass: 1 / (lightness + 1 / give) };
}
// The whole impulse of a spring that has given `force` so far, while the surfaces go apart at `speed`.
const pulled = (spring: Spring, force: number, speed: number) => force + (spring.speed - speed - spring.softness * force) * spring.mass;

// Where a wheel squeezes one outline of a piece, and how far. The normal points from the wheel to the piece.
function squeeze(middle: Vector, axis: Vector, radius: number, outline: Outline, piece: Placed) {
    const { point, normal, apart } = nearestTo(middle, outline, piece);
    const radial = add(normal, scaled(axis, -dot(normal, axis)));
    if (apart >= radius || length(radial) <= END_ON) return null;
    return { point, normal: scaled(normal, -1), depth: radius - apart };
}

// The force of a squeezed wheel, divided by how far it is squeezed.
const stiffnessAt = (depth: number, stiffness: number) =>
    (depth <= SOFT.depth ? stiffness : (stiffness * (SOFT.depth + SOFT.hardening * (depth - SOFT.depth))) / depth);

const middleOf = (points: readonly Vector[]) => scaled(points.reduce(add, STILL), 1 / points.length);
interface Mouth {
    readonly middle: Vector;
    readonly out: Vector;
    readonly axis: Vector;
}

// A roller where it is now.
interface PlacedRoller extends RollerDescription {
    readonly index: number;
    readonly body: RigidBody; // that carries it
    readonly wheels: readonly Vector[]; // their middles
    readonly wheelWidth: number;
    readonly reach: number; // the farthest point from its middle
}

export function createRollers(rollers: readonly RollerDescription[], mountOf: (part: string | null) => Mount) {
    let touched: ReadonlySet<RollerPiece> = new Set();
    // Of the last step:
    let contacts: readonly Contact[] = [];
    let bodies: ReadonlyMap<number, TouchedBody> = new Map(); // that touched each other
    let shears: ReadonlyMap<string, Shear> = new Map(); // of the wheels
    let shaft = 0; // how fast it turned

    // The rollers where they are now, each with the middles of its wheels.
    const placed = () => rollers.map((roller, index): PlacedRoller => {
        const { body, moved } = mountOf(roller.part);
        const { position, rotation } = within(placeOfBody(body), within(moved, { position: roller.position, rotation: UPRIGHT }));
        const axis = turned(rotation, roller.axis);
        const count = Math.max(1, Math.round(roller.width / WHEEL));
        const wheels = Array.from({ length: count }, (_, index) => add(position, scaled(axis, ((index + 0.5) / count - 0.5) * roller.width)));
        return { ...roller, index, body, position, axis, wheels, reach: roller.width / 2 + roller.radius, wheelWidth: roller.width / count };
    });

    // Where one wheel of a roller squeezes one outline of a piece, if it does. `onPiece` and `onPart` are asked only then.
    function contactOf(roller: PlacedRoller, number: number, { kind, body }: RollerPiece, outline: Outline, onPiece: () => TouchedBody, onPart: () => TouchedBody, seconds: number, inertia: number): Contact | null {
        const { index, axis, radius, spin, ratio, wheelWidth } = roller;
        const hit = squeeze(roller.wheels[number], axis, radius, outline, placeOfBody(body));
        if (!hit) return null;
        const { point, normal, depth } = hit;
        const along = normalized(cross(axis, normal));
        const across = cross(normal, along);
        const [piece, part] = [onPiece(), onPart()];
        const lightnessOf = (way: Vector) => piece.mobility(point, way) + part.mobility(point, way);
        const lever = radius * spin * ratio;
        const wheel = `${index} ${number} ${body.handle} ${outline.shape}`;
        const shear = shears.get(wheel) ?? NONE;
        const stiffness = kind.stiffness * wheelWidth;
        return {
            wheel, piece, part, point, normal, along, across, lever, shear, hold: 1, force: [0, 0, 0], expected: piece.expectation.changeAt(point),
            springs: [
                springOf(depth, stiffnessAt(depth, stiffness), lightnessOf(normal), seconds),
                springOf(-shear[0], stiffness * SHEAR, lightnessOf(along) + lever ** 2 / inertia, seconds),
                springOf(-shear[1], stiffness * SHEAR, lightnessOf(across), seconds),
            ],
        };
    }

    function findContacts(pieces: readonly RollerPiece[], seconds: number, inertia: number) {
        const found = { contacts: [] as Contact[], bodies: new Map<number, TouchedBody>(), pieces: new Set<RollerPiece>() };
        const stateOf = (body: RigidBody, create: typeof pushed) => () => {
            const { handle } = body;
            if (!found.bodies.has(handle)) found.bodies.set(handle, { ...create(body), expectation: bodies.get(handle)?.expectation ?? createExpectation(body) });
            return found.bodies.get(handle)!;
        };
        for (const roller of placed()) {
            const near = pieces.filter((piece) => length(add(piece.body.worldCom(), scaled(roller.position, -1))) < roller.reach + pieceReach(piece));
            for (const piece of near) for (const outline of piece.kind.outlines) for (const number of roller.wheels.keys()) {
                const contact = contactOf(roller, number, piece, outline, stateOf(piece.body, pushed), stateOf(roller.body, firm), seconds, inertia);
                if (!contact) continue;
                found.contacts.push(contact);
                found.pieces.add(piece);
            }
        }
        touched = found.pieces;
        ({ contacts, bodies } = found);
    }

    return {
        // Returns how fast the shaft still turns, in radians per second. Called before each step of the world.
        step(shaftSpeed: number, inertia: number, pieces: readonly RollerPiece[], seconds: number) {
            findContacts(pieces, seconds, inertia);
            let speed = shaftSpeed;
            for (let round = 0; round < ROUNDS; round++) {
                for (const contact of contacts) {
                    const { piece, part, point, normal, along, across, lever, springs, force } = contact;
                    const change = (parts: readonly [number, number, number]) => {
                        const impulse = add(add(scaled(normal, parts[0]), scaled(along, parts[1])), scaled(across, parts[2]));
                        piece.push(point, impulse);
                        part.push(point, scaled(impulse, -1));
                        speed -= (parts[1] * lever) / inertia;
                        parts.forEach((part, i) => { force[i] += part; });
                    };
                    const press = Math.max(0, pulled(springs[0], force[0], dot(slipOf(contact), normal)));
                    change([press - force[0], 0, 0]);
                    const slip = slipOf(contact);
                    const wanted = [pulled(springs[1], force[1], dot(slip, along) - speed * lever), pulled(springs[2], force[2], dot(slip, across))];
                    contact.hold = Math.min(1, (GRIP * press) / (Math.hypot(wanted[0], wanted[1]) || 1));
                    change([0, wanted[0] * contact.hold - force[1], wanted[1] * contact.hold - force[2]]);
                }
            }
            for (const body of bodies.values()) {
                body.apply();
                body.expectation.watch();
            }
            shaft = speed;
            return speed;
        },
        // Called after each step of the world. Bends the rubber as far as the piece really moved past each wheel.
        learn(seconds: number) {
            for (const { expectation } of bodies.values()) expectation.learn(seconds);
            shears = new Map(contacts.map(({ wheel, piece, part, point, along, across, lever, shear, hold }) => {
                const slip = add(piece.expectation.speedAt(point), scaled(part.expectation.speedAt(point), -1));
                return [wheel, [(shear[0] + (dot(slip, along) - shaft * lever) * seconds) * hold, (shear[1] + dot(slip, across) * seconds) * hold]];
            }));
        },
        // The pieces that touched a wheel in the last step.
        touched: () => touched,
        // The gap where rollers that turn against each other hold a piece: its middle, which way is out, and along the rollers.
        // Null if there is no such gap.
        mouth(): Mouth | null {
            const all = placed();
            const [ahead, back] = [1, -1].map((side) => all.filter(({ spin, ratio }) => spin * ratio * side > 0).map(({ position }) => position));
            if (!ahead.length || !back.length) return null;
            const [{ axis, body }] = all;
            const middle = middleOf(all.map(({ position }) => position));
            const open = normalized(cross(axis, add(middleOf(ahead), scaled(middleOf(back), -1))));
            const isOut = dot(open, add(middle, scaled(body.worldCom(), -1))) > 0; // the rest of the intake is behind the rollers
            return { middle, out: isOut ? open : scaled(open, -1), axis };
        },
        // A beam along the middle of all rollers, as a sensor between the two sides of an intake.
        beam() {
            const all = placed();
            if (!all.length) return null;
            const [{ axis, width }] = all;
            const middle = middleOf(all.map(({ position }) => position));
            return { start: add(middle, scaled(axis, -width / 2)), direction: axis, length: width };
        },
    };
}
export type Rollers = ReturnType<typeof createRollers>;

const reaches = new WeakMap<PieceKind, number>();

// The farthest that a piece can reach from its middle.
function pieceReach({ kind }: RollerPiece) {
    if (!reaches.has(kind)) reaches.set(kind, Math.max(...kind.outlines.map(reachOf)));
    return reaches.get(kind)!;
}
