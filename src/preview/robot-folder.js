// Reads the description of an AdvantageScope robot folder, such as FRCShaper exports. Pure: no graphics here.
//   config.json    how to turn and shift the .glb files into robot coordinates, and how many moving parts there are
//   FRCShaper.md   the names of the parts and their joints. Without it, the parts are only numbered.
// Robot coordinates are X forward, Y left and Z up. The 3D view has Y up, so what this returns is in the view's.
import { readJson } from "../core/validate.js";

export const CONFIG = "config.json";
export const NOTES = "FRCShaper.md";
export const BODY = "model.glb";
export const partFile = (index) => `model_${index}.glb`;

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isNumbers = (value) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

function check(ok, problem) {
    if (!ok) throw new Error(problem);
}

// Adding 0 avoids -0.
export const toView = ([x, y, z]) => [x, z, -y + 0];

// `prefix` is "" for the body and "zeroed" for a part.
function readPlace(value, place, prefix = "") {
    const key = (name) => (prefix ? `${prefix}${name[0].toUpperCase()}${name.slice(1)}` : name);
    const { [key("rotations")]: turns = [], [key("position")]: position = [0, 0, 0] } = value;
    check(Array.isArray(turns) && turns.every((turn) => ["x", "y", "z"].includes(turn?.axis) && Number.isFinite(turn.degrees)),
        `${place}: ${key("rotations")} must be a list of { axis, degrees }`);
    check(isNumbers(position), `${place}: ${key("position")} must be three numbers`);
    return { turns, position };
}

const numbersIn = (text) => {
    const numbers = text.split(",").map(Number);
    return isNumbers(numbers) ? numbers : null;
};

// The lines about each part, by its number. A line that is not known is left out, so newer notes can say more.
function readNotes(notes) {
    const parts = new Map();
    for (const section of notes.split(/^## /m).slice(1)) {
        const [heading, ...lines] = section.split(/\r?\n/);
        const [, index, name] = /^(\d+): (.+?)(?: \(model_\d+\.glb\))?\s*$/.exec(heading) ?? [];
        if (index === undefined) continue;
        const find = (pattern) => lines.map((line) => pattern.exec(line)).find(Boolean);
        const [, verb, axis] = find(/^- Joint: .*: (turns|slides) [^()]*\(([^()]*)\)/) ?? [];
        const [, pivot] = find(/^- Pivot: \(([^()]*)\)/) ?? [];
        const [, parent] = find(/^- Moves with: (\d+)/) ?? [];
        const vector = axis && numbersIn(axis);
        parts.set(Number(index), {
            name,
            parent: parent === undefined ? null : Number(parent),
            motion: vector?.some(Boolean) ? { turns: "rotational", slides: "linear" }[verb] : null,
            axis: vector,
            pivot: pivot ? numbersIn(pivot) : null,
        });
    }
    return parts;
}

// Whether following the parents from this part leads back to it.
function isInCircle(index, parents) {
    const seen = new Set();
    for (let at = parents[index]; at !== null && !seen.has(at); at = parents[at]) {
        if (at === index) return true;
        seen.add(at);
    }
    return false;
}

function normalize(vector) {
    const length = Math.hypot(...vector);
    return vector.map((n) => n / length);
}

// Returns { name, body, joints }. `body` is how to place the .glb files: { turns, position }, in robot coordinates.
// There is one joint for each moving part, in order: { name, parent, motion, axis, pivot, limits }. `parent` is the name
// of the part that it moves with, or null. `motion` and `axis` are null if there is no joint in the CAD, and `pivot` is
// null if nobody knows it.
export function parseRobotFolder(configText, notesText = "") {
    const config = readJson(configText);
    check(isObject(config), `${CONFIG} is not the description of a robot.`);
    const { name, components = [] } = config;
    check(Array.isArray(components) && components.every(isObject), `${CONFIG}: components must be a list`);
    const body = readPlace(config, CONFIG);
    const notes = readNotes(notesText);
    const names = [];
    for (const index of components.keys()) {
        const own = notes.get(index)?.name ?? `Part ${index}`;
        names.push(names.includes(own) ? `${own} (${index})` : own); // subsystems are linked by name
    }
    const parents = components.map((_, index) => {
        const parent = notes.get(index)?.parent ?? null;
        return parent !== null && parent < components.length ? parent : null;
    });
    const joints = components.map((component, index) => {
        const { position } = readPlace(component, `${CONFIG}, component ${index}`, "zeroed");
        const { motion = null, axis, pivot } = notes.get(index) ?? {};
        // This moves the pivot to the robot's origin. If it moves nothing, the pivot was not set.
        const isSet = position.some(Boolean);
        const known = pivot ?? (isSet ? position.map((n, side) => body.position[side] - n) : null);
        return {
            name: names[index],
            parent: parents[index] === null || isInCircle(index, parents) ? null : names[parents[index]],
            motion,
            axis: motion && normalize(toView(axis)),
            pivot: known && toView(known),
            limits: null,
        };
    });
    return { name: typeof name === "string" && name ? name : "Robot", body, joints };
}
