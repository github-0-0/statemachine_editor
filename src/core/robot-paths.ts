// The paths of PathPlanner in the open robot project, with the changes that are not saved yet. They belong to the robot
// project and not to the project of the editor, but undo and saving include them.
import { changed } from "./changes.ts";
import { deleteFile, jsonEssence, listFiles, readFile, writeFile } from "./folder-files.ts";
import {
    followLinks, formatPath, newPath, parsePath, type FieldPath, type PathLimits,
} from "./path-file.ts";

const FOLDER = "src/main/deploy/pathplanner";
const PATHS = `${FOLDER}/paths`;
const ENDING = ".path";

// Seen from above, with bumpers, in meters. PathPlanner calls the offset of its middle "bumper offset".
export interface RobotSize {
    readonly length: number;
    readonly width: number;
    readonly offsetX: number;
    readonly offsetY: number;
}
interface PathSettings {
    readonly robot: RobotSize;
    readonly limits: PathLimits;
}
interface PathFile {
    readonly text: string;
    readonly path: FieldPath | null; // null if it cannot be read
    readonly problem: string;
}
export type PathFolder = PathSettings & { readonly files: ReadonlyMap<string, PathFile> };

let folder: PathFolder | null = null;
// Null is a path that does not exist, because its creation was undone. `edits` is what undo and redo change.
let edits = new Map<string, FieldPath | null>();
const beforeEdits = new Map<string, FieldPath | null>(); // each path as it was before its first edit

const essenceOf = (path: FieldPath | null | undefined) => (path ? JSON.stringify(path) : "");
const savedPath = (name: string) => folder?.files.get(name)?.path ?? null;

/* ---- Reading ---- */
const fileOf = (name: string) => `${PATHS}/${name}${ENDING}`;

function readPathFile(text: string): PathFile {
    try {
        return { text, path: parsePath(text), problem: "" };
    } catch (error) {
        return { text, path: null, problem: (error as Error).message };
    }
}

// The defaults are those of PathPlanner.
export function parseSettings(text: string | null): PathSettings {
    let settings: Record<string, unknown> = {};
    try {
        settings = JSON.parse(text ?? "{}") ?? {};
    } catch { /* PathPlanner itself starts with its defaults then */ }
    const number = (key: string, fallback: number) => (Number.isFinite(settings[key]) ? settings[key] as number : fallback);
    return {
        robot: {
            length: number("robotLength", 0.9), width: number("robotWidth", 0.9),
            offsetX: number("bumperOffsetX", 0), offsetY: number("bumperOffsetY", 0),
        },
        limits: {
            maxVelocity: number("defaultMaxVel", 3), maxAcceleration: number("defaultMaxAccel", 3),
            maxAngularVelocity: number("defaultMaxAngVel", 540), maxAngularAcceleration: number("defaultMaxAngAccel", 720),
            nominalVoltage: number("defaultNominalVoltage", 12),
        },
    };
}

export async function readPaths(root: FileSystemDirectoryHandle): Promise<PathFolder> {
    const names = (await listFiles(root, PATHS)).filter((name) => name.endsWith(ENDING) && name !== ENDING).map((name) => name.slice(0, -ENDING.length));
    const files = await Promise.all(names.map(async (name) => [name, await readFile(root, fileOf(name))] as const));
    return {
        ...parseSettings(await readFile(root, `${FOLDER}/settings.json`)),
        files: new Map(files.flatMap(([name, text]) => (text === null ? [] : [[name, readPathFile(text)] as const]))),
    };
}

// A path with unsaved changes stays known as it was before them. So saving still asks if its file changed meanwhile.
function withKnownFiles(next: PathFolder, unsaved: ReadonlySet<string>): PathFolder {
    const files = new Map(next.files);
    for (const name of unsaved) {
        if (essenceOf(files.get(name)?.path) === essenceOf(pathNamed(name))) continue; // the file has the same changes now
        const known = folder!.files.get(name);
        if (known) files.set(name, known);
        else files.delete(name);
    }
    return { ...next, files };
}

// Takes what is in the folder now. A path with unsaved changes keeps them. Null closes the folder and forgets all changes.
export function showPaths(next: PathFolder | null) {
    const unsaved = new Set(unsavedPaths());
    const wasOpen = folder !== null;
    folder = next && withKnownFiles(next, unsaved);
    if (!next) {
        edits.clear();
        beforeEdits.clear();
        if (wasOpen) changed();
        return;
    }
    for (const name of beforeEdits.keys()) {
        if (!unsaved.has(name) && essenceOf(pathNamed(name)) !== essenceOf(savedPath(name))) edits.set(name, savedPath(name));
    }
    changed();
}

/* ---- Looking ---- */
export const arePathsOpen = () => folder !== null;
export const robotSize = () => (folder ?? parseSettings(null)).robot;

// Undefined or null if there is no such path, or if it cannot be read.
export function pathNamed(name: string) {
    if (edits.has(name)) return edits.get(name);
    return beforeEdits.has(name) ? beforeEdits.get(name) : savedPath(name);
}
export const problemOf = (name: string) => folder?.files.get(name)?.problem ?? "";

export function pathNames() {
    const names = new Set([...folder?.files.keys() ?? [], ...edits.keys()]);
    return [...names].filter((name) => pathNamed(name) || problemOf(name)).sort((a, b) => a.localeCompare(b));
}

export const unsavedPaths = () => [...beforeEdits.keys()].filter((name) => essenceOf(pathNamed(name)) !== essenceOf(savedPath(name)));

/* ---- Editing ---- */
function setPath(name: string, path: FieldPath | null) {
    if (!beforeEdits.has(name)) beforeEdits.set(name, pathNamed(name) ?? null);
    edits.set(name, path);
}

export function editPath(name: string, change: (path: FieldPath) => FieldPath) {
    const path = pathNamed(name);
    const next = path && change(path);
    if (!next || essenceOf(next) === essenceOf(path)) return;
    setPath(name, followLinks(next, next));
    for (const other of pathNames()) {
        const linked = other !== name && pathNamed(other);
        const moved = linked && followLinks(linked, next);
        if (moved && moved !== linked) setPath(other, moved);
    }
    changed();
}

// Returns the reason if a path cannot have this name.
export function addPath(name: string): string | undefined {
    if (!name) return "Enter a name for the path.";
    if (/[\\/:*?"<>|\u0000-\u001f]|^\.|\.$/.test(name)) return `"${name}" cannot be the name of a file.`;
    // Windows and macOS take names that differ only in capital letters for the same file.
    if (pathNames().some((other) => other.toLowerCase() === name.toLowerCase())) return `"${name}" already exists.`;
    setPath(name, newPath(folder!.limits));
    changed();
}

// Its file is deleted when the project is saved. A path that cannot be read stays, because undo could not bring it back.
export function deletePath(name: string) {
    if (!pathNamed(name)) return;
    setPath(name, null);
    changed();
}

export const serializePaths = () => JSON.stringify([...edits]);

export function restorePaths(snapshot: string) {
    edits = new Map(JSON.parse(snapshot));
    changed();
}

/* ---- Saving ---- */
export interface PathsSaved {
    readonly saved: readonly string[];
    readonly kept: readonly string[]; // those that the user did not want to replace
}

// Writes the paths with changes. `canReplace` is asked about files that are not as they were read.
export async function savePaths(root: FileSystemDirectoryHandle, canReplace: (names: readonly string[]) => Promise<boolean>): Promise<PathsSaved> {
    const names = unsavedPaths();
    const known = (name: string) => folder?.files.get(name)?.text;
    const essence = (text: string | null | undefined) => (text == null ? "" : jsonEssence(text));
    const replaced: string[] = [];
    for (const name of names) {
        if (essence(await readFile(root, fileOf(name))) !== essence(known(name))) replaced.push(name);
    }
    if (replaced.length && !(await canReplace(replaced))) return { saved: [], kept: names };
    for (const name of names) {
        const path = pathNamed(name);
        const files = new Map(folder!.files);
        if (path) {
            const text = formatPath(path, known(name));
            await writeFile(root, fileOf(name), text);
            files.set(name, { text, path, problem: "" });
        } else {
            if (await readFile(root, fileOf(name)) !== null) await deleteFile(root, fileOf(name));
            files.delete(name);
        }
        folder = { ...folder!, files };
    }
    return { saved: names, kept: [] };
}
