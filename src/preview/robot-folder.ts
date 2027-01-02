// Reads the description of an AdvantageScope robot folder, such as FRCShaper exports. Pure: no graphics here.
//   config.json    how to turn and shift the .glb files into robot coordinates, and how many moving parts there are
//   mates.json     the names of the parts and the mates of the CAD. Newer exports have it. See mates.ts.
//   FRCShaper.md   the same for people, with less detail. Without both, the parts are only numbered.
// Robot coordinates are X forward, Y left and Z up. The 3D view has Y up, so what this returns is in the view's.
import type { AxisName, Motion, Unchecked, Vector } from "../core/types.ts";
import { readJson } from "../core/validate.ts";
import { withoutCircles } from "./attachments.ts";
import { parseMates, type MatedPart } from "./mates.ts";
import type { Loop, PartMass, RobotJoint } from "./types.ts";

export const CONFIG = "config.json";
export const NOTES = "FRCShaper.md";
export const BODY = "model.glb";
export const partFile = (index: number) => `model_${index}.glb`;

// How to turn and then shift something, in robot coordinates.
export interface Placement {
    readonly turns: readonly { readonly axis: AxisName; readonly degrees: number }[];
    readonly position: Vector;
}
export interface RobotFolder {
    readonly name: string;
    readonly body: Placement; // of the .glb files
    readonly joints: readonly RobotJoint[]; // one for each moving part, in order
    readonly loops: readonly Loop[]; // what makes linkages of them
    // Where AdvantageScope has to put each part so that it is as exported, in robot coordinates. Null if it would also
    // have to turn it.
    readonly origins: readonly (Vector | null)[];
    readonly gaps: readonly string[]; // what the preview cannot show, for the user
}
// What the notes say about one part.
type Note = Omit<MatedPart, "limits" | "follows" | "mass">;

const isObject = (value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value);
const isNumbers = (value: unknown): value is Vector => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

function check(ok: unknown, problem: string) {
    if (!ok) throw new Error(problem);
}

// Adding 0 avoids -0.
export const toView = ([x, y, z]: Vector): Vector => [x, z, -y + 0];
export const fromView = ([x, y, z]: Vector): Vector => [x, -z + 0, y];

const transposed = ([a, b, c]: PartMass["inertia"]): PartMass["inertia"] =>
    [[a[0], b[0], c[0]], [a[1], b[1], c[1]], [a[2], b[2], c[2]]];
const rowsToView = ([a, b, c]: PartMass["inertia"]): PartMass["inertia"] => [toView(a), toView(b), toView(c)];

const massToView = (mass: PartMass): PartMass =>
    ({ ...mass, center: toView(mass.center), inertia: rowsToView(transposed(rowsToView(mass.inertia))) });

// `prefix` is "" for the body and "zeroed" for a part.
function readPlace(value: Unchecked, place: string, prefix = ""): Placement {
    const key = (name: string) => (prefix ? `${prefix}${name[0].toUpperCase()}${name.slice(1)}` : name);
    const { [key("rotations")]: turns = [], [key("position")]: position = [0, 0, 0] } = value;
    check(Array.isArray(turns) && turns.every((turn) => ["x", "y", "z"].includes(turn?.axis) && Number.isFinite(turn.degrees)),
        `${place}: ${key("rotations")} must be a list of { axis, degrees }`);
    check(isNumbers(position), `${place}: ${key("position")} must be three numbers`);
    return { turns, position };
}

const numbersIn = (text: string) => {
    const numbers: unknown = text.split(",").map(Number);
    return isNumbers(numbers) ? numbers : null;
};

// The lines about each part, by its number. A line that is not known is left out, so newer notes can say more.
function readNotes(notes: string) {
    const parts = new Map<number, Note>();
    for (const section of notes.split(/^## /m).slice(1)) {
        const [heading, ...lines] = section.split(/\r?\n/);
        const [, index, name] = /^(\d+): (.+?)(?: \(model_\d+\.glb\))?\s*$/.exec(heading) ?? [];
        if (index === undefined) continue;
        const find = (pattern: RegExp) => lines.map((line) => pattern.exec(line)).find(Boolean);
        const [, verb, axis] = find(/^- Joint: .*: (turns|slides) [^()]*\(([^()]*)\)/) ?? [];
        const [, pivot] = find(/^- Pivot: \(([^()]*)\)/) ?? [];
        const [, parent] = find(/^- Moves with: (\d+)/) ?? [];
        const vector = axis ? numbersIn(axis) : null;
        parts.set(Number(index), {
            name,
            parent: parent === undefined ? null : Number(parent),
            motion: vector?.some(Boolean) ? MOTIONS[verb] : null,
            axis: vector,
            pivot: pivot ? numbersIn(pivot) : null,
        });
    }
    return parts;
}

const MOTIONS: Readonly<Record<string, Motion>> = { turns: "rotational", slides: "linear" };

function normalize([x, y, z]: Vector): Vector {
    const length = Math.hypot(x, y, z);
    return [x / length, y / length, z / length];
}

// `matesText` is empty for exports without a mates.json.
export function parseRobotFolder(configText: string, notesText = "", matesText = ""): RobotFolder {
    const config = readJson(configText);
    check(isObject(config), `${CONFIG} is not the description of a robot.`);
    const { name, components = [] } = config;
    check(Array.isArray(components) && components.every(isObject), `${CONFIG}: components must be a list`);
    const body = readPlace(config, CONFIG);
    const mates = matesText ? parseMates(matesText, components.map((_: unknown, index: number) => partFile(index))) : null;
    const notes: ReadonlyMap<number, Note & Partial<MatedPart>> = mates ? new Map(mates.parts.entries()) : readNotes(notesText);
    const names: string[] = [];
    for (const index of components.keys()) {
        const own = notes.get(index)?.name ?? `Part ${index}`;
        names.push(names.includes(own) ? `${own} (${index})` : own); // subsystems are linked by name
    }
    const joints = components.map((component: Unchecked, index: number): RobotJoint => {
        const { position } = readPlace(component, `${CONFIG}, component ${index}`, "zeroed");
        const { parent = null, motion = null, axis = null, pivot = null, limits = null, follows = null, mass = null } = notes.get(index) ?? {};
        // This moves the pivot to the robot's origin. If it moves nothing, the pivot was not set.
        const isSet = position.some(Boolean);
        const [bodyX, bodyY, bodyZ] = body.position;
        const known = pivot ?? (isSet ? [bodyX - position[0], bodyY - position[1], bodyZ - position[2]] as const : null);
        return {
            name: names[index],
            parent: names[parent as number] ?? null,
            motion,
            axis: motion && normalize(toView(axis!)),
            pivot: known && toView(known),
            limits,
            follows: follows && { name: names[follows.part], ratio: follows.ratio },
            ...(mass && { mass: massToView(mass) }),
        };
    });
    const origins = components.map((component: Unchecked, index: number): Vector | null => {
        const { turns, position: [x, y, z] } = readPlace(component, `${CONFIG}, component ${index}`, "zeroed");
        const [bodyX, bodyY, bodyZ] = body.position;
        const isTurned = JSON.stringify(turns.map(({ axis, degrees }) => [axis, degrees])) !== JSON.stringify(body.turns.map(({ axis, degrees }) => [axis, degrees]));
        return isTurned ? null : [bodyX - x, bodyY - y, bodyZ - z];
    });
    const nameOf = (index: number | null) => (index === null ? null : names[index]);
    const loops = (mates?.loops ?? []).map(({ parts: [a, b], point, lockedSlides, lockedTurns }): Loop =>
        ({ parts: [nameOf(a), nameOf(b)], point: toView(point), lockedSlides: lockedSlides.map(toView), lockedTurns: lockedTurns.map(toView) }));
    return { name: typeof name === "string" && name ? name : "Robot", body, joints: withoutCircles(joints), loops, origins, gaps: mates?.gaps ?? [] };
}
