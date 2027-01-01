// The rollers of an intake. Each one is a row of soft wheels that turn together: where a wheel is squeezed by a piece, a
// spring pushes the two apart, and friction pulls the piece along with the surface. Nothing else holds a piece, so it slips
// if the grip is too small, and it holds the rollers back if it cannot move on, which stalls their motor.
import type { Collider, RigidBody, Vector } from "@dimforge/rapier3d-compat";
import { UPRIGHT, type PieceKind } from "../games/game.ts";
import { GRAVITY } from "./physics.ts";
import { pushed, type PushedBody } from "./impulses.ts";
import { placeOfBody, within, type Mount } from "./robot-bodies.ts";
import type { RollerDescription } from "./robot-description.ts";
import { add, cross, dot, length, normalized, scaled, turned } from "./vectors.ts";

const WHEEL = 0.02; // meters between two wheels
const GRIP = 1.1; // the friction of soft rubber
const DAMPING = 0.7; // of the squeezed rubber. 1 would not swing at all
const SOFT = { depth: 0.02, hardening: 20 }; // squeezed farther than this many meters, a wheel and a piece get that much stiffer
const ROUNDS = 10; // the contacts share the load better with more of them
const END_ON = 0.3; // a wheel that is touched from its flat end does not roll anything. This is how much of it may be sideways
const STILL: Vector = { x: 0, y: 0, z: 0 };

export interface RollerPiece {
    readonly kind: PieceKind;
    readonly body: RigidBody;
    readonly outline: Collider; // what the wheels squeeze
}
interface Contact {
    readonly piece: PushedBody;
    readonly part: PushedBody;
    readonly point: Vector;
    readonly normal: Vector; // from the wheel to the piece
    readonly along: Vector; // where the surface of the turning wheel goes
    readonly across: Vector;
    readonly lever: number; // meters per radian of the shaft that the surface moves along
    // Of the squeezed rubber: how far it wants to go apart, and how it gives way.
    readonly wanted: number;
    readonly softness: number;
    readonly masses: readonly [normal: number, along: number, across: number];
    force: [normal: number, along: number, across: number]; // impulses so far
}

// Where a wheel squeezes a piece, and how far. The normal points from the wheel to the piece, square to the axis.
function squeeze(middle: Vector, axis: Vector, radius: number, outline: Collider) {
    const { point, isInside } = outline.projectPoint(middle, false) ?? { point: middle, isInside: false };
    const offset = scaled(add(point, scaled(middle, -1)), isInside ? -1 : 1);
    const apart = isInside ? -length(offset) : length(offset);
    const radial = add(offset, scaled(axis, -dot(offset, axis)));
    if (apart >= radius || length(radial) <= END_ON * length(offset)) return null;
    return { point, normal: normalized(radial), depth: radius - apart };
}

// The force of a squeezed wheel, divided by how far it is squeezed.
const stiffnessAt = (depth: number, stiffness: number) =>
    (depth <= SOFT.depth ? stiffness : (stiffness * (SOFT.depth + SOFT.hardening * (depth - SOFT.depth))) / depth);

export function createRollers(rollers: readonly RollerDescription[], mountOf: (part: string | null) => Mount) {
    let touched: readonly RollerPiece[] = [];

    // The rollers where they are now, each with the middles of its wheels.
    const placed = () => rollers.map((roller) => {
        const { body, moved } = mountOf(roller.part);
        const { position, rotation } = within(placeOfBody(body), within(moved, { position: roller.position, rotation: UPRIGHT }));
        const axis = turned(rotation, roller.axis);
        const count = Math.max(1, Math.round(roller.width / WHEEL));
        const wheels = Array.from({ length: count }, (_, index) => add(position, scaled(axis, ((index + 0.5) / count - 0.5) * roller.width)));
        return { ...roller, body, position, axis, wheels, reach: roller.width / 2 + roller.radius, wheelWidth: roller.width / count };
    });

    function findContacts(pieces: readonly RollerPiece[], seconds: number, inertia: number) {
        const bodies = new Map<number, PushedBody>();
        const stateOf = (body: RigidBody, soon?: Vector) => {
            if (!bodies.has(body.handle)) bodies.set(body.handle, pushed(body, soon));
            return bodies.get(body.handle)!;
        };
        const gravity = { x: 0, y: -GRAVITY * seconds, z: 0 }; // comes in the next step, and the rollers hold against it
        const contacts: Contact[] = [];
        const found = new Set<RollerPiece>();
        for (const { body, position, axis, radius, spin, ratio, wheels, wheelWidth, reach } of placed()) {
            const near = pieces.filter((piece) => length(add(piece.body.worldCom(), scaled(position, -1))) < reach + pieceReach(piece));
            for (const piece of near) {
                for (const middle of wheels) {
                    const hit = squeeze(middle, axis, radius, piece.outline);
                    if (!hit) continue;
                    found.add(piece);
                    const { point, normal, depth } = hit;
                    const stiffness = stiffnessAt(depth, piece.kind.stiffness * wheelWidth);
                    const along = cross(axis, normal);
                    const [held, mount] = [stateOf(piece.body, gravity), stateOf(body)];
                    const lever = radius * spin * ratio;
                    const lightness = [normal, along, axis].map((way) => held.mobility(point, way) + mount.mobility(point, way));
                    // A soft constraint. It behaves like the spring, but does not overshoot however stiff it is.
                    const damping = 2 * DAMPING * Math.sqrt(stiffness / lightness[0]);
                    const give = seconds * (damping + seconds * stiffness);
                    contacts.push({
                        piece: held, part: mount, point, normal, along, across: axis, lever,
                        wanted: (depth * seconds * stiffness) / give, softness: 1 / give,
                        masses: [1 / (lightness[0] + 1 / give), 1 / (lightness[1] + lever ** 2 / inertia), 1 / lightness[2]], force: [0, 0, 0],
                    });
                }
            }
        }
        touched = [...found];
        return { contacts, bodies };
    }

    return {
        // Returns how fast the shaft still turns, in radians per second. Called before each step of the world.
        step(shaftSpeed: number, inertia: number, pieces: readonly RollerPiece[], seconds: number) {
            const { contacts, bodies } = findContacts(pieces, seconds, inertia);
            let speed = shaftSpeed;
            for (let round = 0; round < ROUNDS; round++) {
                for (const { piece, part, point, normal, along, across, lever, wanted, softness, masses, force } of contacts) {
                    const change = (parts: readonly [number, number, number]) => {
                        const impulse = add(add(scaled(normal, parts[0]), scaled(along, parts[1])), scaled(across, parts[2]));
                        piece.push(point, impulse);
                        part.push(point, scaled(impulse, -1));
                        speed -= (parts[1] * lever) / inertia;
                        parts.forEach((part, i) => { force[i] += part; });
                    };
                    const slipOf = () => add(piece.velocityAt(point), scaled(part.velocityAt(point), -1));
                    const apart = dot(slipOf(), normal);
                    const press = Math.max(0, force[0] + (wanted - apart - softness * force[0]) * masses[0]);
                    change([press - force[0], 0, 0]);
                    const slip = slipOf();
                    const next = [force[1] - (dot(slip, along) - speed * lever) * masses[1], force[2] - dot(slip, across) * masses[2]];
                    const share = Math.min(1, (GRIP * press) / (Math.hypot(next[0], next[1]) || 1));
                    change([0, next[0] * share - force[1], next[1] * share - force[2]]);
                }
            }
            if (contacts.length) for (const body of bodies.values()) body.apply();
            return speed;
        },
        // The pieces that touched a wheel in the last step.
        touched: () => touched,
        // A beam along the middle of all rollers, as a sensor between the two sides of an intake.
        beam() {
            const all = placed();
            if (!all.length) return null;
            const [{ axis, width }] = all;
            const middle = scaled(all.reduce((sum, { position }) => add(sum, position), STILL), 1 / all.length);
            return { start: add(middle, scaled(axis, -width / 2)), direction: axis, length: width };
        },
    };
}
export type Rollers = ReturnType<typeof createRollers>;

const reaches = new WeakMap<PieceKind, number>();

// The farthest point of a piece from its middle.
function pieceReach({ kind, outline }: RollerPiece) {
    if (!reaches.has(kind)) {
        const { vertices } = outline.shape as Partial<{ vertices: Float32Array }>;
        const { halfExtents } = outline.shape as Partial<{ halfExtents: Vector }>;
        let farthest = halfExtents ? length(halfExtents) * 1.5 : 0.5;
        if (vertices) for (let i = farthest = 0; i < vertices.length; i += 3) farthest = Math.max(farthest, Math.hypot(vertices[i], vertices[i + 1], vertices[i + 2]));
        reaches.set(kind, farthest);
    }
    return reaches.get(kind)!;
}
