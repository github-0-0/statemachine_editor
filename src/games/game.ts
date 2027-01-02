// What a game is: its field, its pieces, its human players and its rules. Everything else, such as the physics, the 3D view
// and the Simulation tab, knows only what is in this file, so that a new year is one more folder next to this one.
//
// Coordinates are those of the 3D view, in meters: the origin is the middle of the field on the floor, X points away from
// the blue alliance, Y up, and Z to the right as seen by the blue alliance.
import type { Collider, Rotation, Vector } from "@dimforge/rapier3d-compat";
import type { World } from "@dimforge/rapier3d-compat";
import type { Physics } from "../simulation/physics.ts";

export const ALLIANCES = ["blue", "red"] as const;
export type Alliance = (typeof ALLIANCES)[number];

export interface Placed {
    readonly position: Vector;
    readonly rotation: Rotation;
}

/* ---- Shapes ---- */
// `at` and `turn` move a shape in what it belongs to. Cylinders stand along Y.
interface Somewhere { readonly at?: Vector; readonly turn?: Rotation }
export type SimpleSolid = Somewhere & (
    | { readonly shape: "box"; readonly size: Vector; readonly rounding?: number }
    | { readonly shape: "cylinder"; readonly radius: number; readonly height: number }
    | { readonly shape: "ball"; readonly radius: number }
);
// A solid shape for the physics engine. A hull is the smallest shape without hollows around its points: x, y, z, x, …
export type Solid = SimpleSolid | (Somewhere & { readonly shape: "hull"; readonly points: readonly number[] });
// A line of [radius, height] that is turned about Y.
type Lathe = Somewhere & { readonly shape: "lathe"; readonly line: readonly (readonly [number, number])[] };
// What a soft roller of an intake squeezes. The line of a lathe goes from the axis around to the axis, without hollows.
export type Outline = SimpleSolid | Lathe;
// What is drawn.
export type Look = (SimpleSolid | Lathe) & { readonly color: number };

export interface Box {
    readonly middle: Vector;
    readonly size: Vector;
}

/* ---- Pieces ---- */
export interface PieceKind {
    readonly label: string; // such as "cone"
    readonly mass: number; // kg
    readonly friction: number;
    readonly bounce: number; // from 0 to 1
    readonly solids: readonly (Solid & { readonly share: number })[]; // `share` is its part of the mass
    readonly outlines: readonly Outline[]; // without holes
    readonly stiffness: number; // N/m for each meter of a roller that squeezes it
    // How a robot holds it at the start of a match: which way of the piece points into the intake, which way lies along the
    // rollers, and which of its points is in the middle of them.
    readonly held: { readonly into: Vector; readonly along: Vector; readonly at: Vector };
    readonly looks: readonly Look[];
}
export interface StagedPiece extends Placed {
    readonly kind: string;
}

/* ---- The field ---- */
// An AprilTag. Its rotation turns X to where its face looks.
export interface FieldTag extends Placed {
    readonly id: number; // 52 at most
}
export interface FieldDescription {
    readonly length: number;
    readonly width: number;
    readonly symmetry: "mirrored" | "rotated"; // how the red side follows from the blue one
    readonly model: string | null; // the address of a .glb from vendor/advantagescope/shrink-field.mjs, which is also what things hit
    readonly leftOut: readonly Box[]; // triangles of the model whose middle is in one of these hit nothing, because `solids` does it better
    readonly solids: readonly (Solid & { readonly friction?: number })[]; // never move, and are not drawn
    readonly looks: readonly Look[]; // what the model lacks
    readonly tags: readonly FieldTag[]; // must be those that WPILib knows for this year
    readonly walls: readonly Solid[]; // behind the real ones, so that nothing is lost
}

// Something of the field that moves, such as a seesaw. It pushes pieces and the robot, and wheels can stand on it.
export interface MovingPart {
    // A wheel pushes on this collider. Returns whether it belongs to this part.
    push(collider: Collider, point: Vector, impulse: Vector): boolean;
    step(seconds: number): void;
    reset(): void;
    places(): readonly Placed[]; // one for each of its `looks`
}
export interface MovingPartKind {
    readonly looks: readonly Look[];
    readonly rest: readonly Placed[]; // where these are at the start
    readonly create: (engine: { readonly RAPIER: Physics; readonly world: World }) => MovingPart;
}

/* ---- Human players ---- */
export interface HumanStation {
    readonly id: string;
    readonly label: string;
    readonly alliance: Alliance;
    readonly kinds: readonly string[];
    readonly space: { readonly middle: Vector; readonly radius: number }; // has to be free of pieces before the next one
    readonly isShelf: boolean; // where a piece waits for a robot, so that a human player can fill it beforehand
    // Where a new piece starts, and how fast. The rest is up to the physics.
    give(kind: string): Placed & { readonly velocity: Vector };
}

/* ---- Rules ---- */
export type Period = "practice" | "auto" | "pause" | "teleop" | "over";
export interface MatchTimes { // seconds
    readonly auto: number;
    readonly pause: number;
    readonly teleop: number;
    readonly endgame: number; // the last part of teleop
}
// What a referee can see.
export interface Scene {
    readonly period: Period;
    readonly isEndgame: boolean;
    readonly pieces: readonly (Placed & { readonly kind: string; readonly speed: number; readonly isOnRobot: boolean })[];
    readonly robot: Placed & { readonly alliance: Alliance; readonly corners: readonly Vector[] }; // of its bumpers
    readonly moving: readonly (readonly Placed[])[]; // in the order of `moving`
}
export interface AllianceScore {
    readonly total: number;
    readonly lines: readonly (readonly [label: string, points: number])[]; // those without points are left out
    readonly counts: readonly (readonly [label: string, count: string])[];
}
export interface Referee {
    watch(scene: Scene): void; // a few times a second
    score(alliance: Alliance): AllianceScore;
    reset(): void;
}

export interface Game {
    readonly id: string; // kept in the settings, so it never changes
    readonly name: string;
    readonly year: number;
    readonly field: FieldDescription;
    readonly kinds: Readonly<Record<string, PieceKind>>;
    readonly staged: readonly StagedPiece[]; // on the field at the start
    readonly stock: Readonly<Record<string, number>>; // what the human players of one alliance have
    readonly moving: readonly MovingPartKind[];
    readonly stations: readonly HumanStation[];
    readonly times: MatchTimes;
    readonly createReferee: (() => Referee) | null; // null as long as the editor does not count the points of this game
}

/* ---- Help for the files of a game ---- */
export const UPRIGHT: Rotation = { x: 0, y: 0, z: 0, w: 1 };
export const sideOf = (alliance: Alliance) => (alliance === "blue" ? -1 : 1); // the sign of X at its wall
export const isInside = ({ middle, size }: Box, { x, y, z }: Vector) =>
    Math.abs(x - middle.x) <= size.x / 2 && Math.abs(y - middle.y) <= size.y / 2 && Math.abs(z - middle.z) <= size.z / 2;
