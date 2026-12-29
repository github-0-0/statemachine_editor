// The 3D robot of a project, in the folder of a robot project:
//   assets/Robot_<robot>/            the files that the user loaded, so that AdvantageScope can show them, see plain-glb.ts
//   monophonic/<project>.robot.json  which robot the project has, and what the user changed about its parts
import { deleteFile, jsonEssence, openFile, readFile, writeFile } from "../core/folder-files.ts";
import { fileNameOf, pathOf, type KnownFiles } from "../core/robot-project.ts";
import { hashOfFile } from "./hash.ts";
import { plainGlb } from "./plain-glb.ts";
import { contentsOf, readParts, type PackedRobot } from "./project-file.ts";
import { idOf } from "./project-model.ts";
import { readRobotFiles } from "./robot-files.ts";

const ASSETS = "assets";
const HASH_LENGTH = 64;

interface RobotNote {
    readonly name: string;
    readonly folder: string;
    readonly files: readonly string[];
    readonly parts: unknown;
}
export interface RobotPlan {
    readonly folder: string | null; // null if the project has no robot
    readonly notePath: string;
    readonly note: string | null; // null to delete it
    readonly id: string | null; // of the robot model
    readonly files: readonly { readonly path: string; readonly bytes: ArrayBuffer | null }[]; // null to delete the file
}

const notePathOf = (project: string) => pathOf(project, ".robot.json");
const isFileName = (name: unknown) => typeof name === "string" && !/^\.{0,2}$|[\\/]/.test(name);

function parseNote(text: string): RobotNote {
    const note = JSON.parse(text) as Partial<RobotNote> | null;
    const [assets, name, ...deeper] = typeof note?.folder === "string" ? note.folder.split("/") : [];
    const isGood = typeof note?.name === "string" && assets === ASSETS && isFileName(name) && !deeper.length
        && Array.isArray(note.files) && note.files.every(isFileName);
    if (!isGood) throw new Error("It does not say which robot the project has.");
    return note as RobotNote;
}

/* ---- What is known of the files ---- */
// What a project last read or wrote. Several projects can use the same robot, so each one has its own notes. For a big
// file, that is its hash, and the size and date with which it does not have to be read again.
const keyOf = (notePath: string, path: string) => `${notePath}: ${path}`;
const modelKey = (notePath: string) => keyOf(notePath, "model");
const hashIn = (state: string | null | undefined) => state?.slice(0, HASH_LENGTH);

// Null if there is no such file.
async function stateOf(root: FileSystemDirectoryHandle, path: string, known: string | undefined) {
    const file = await openFile(root, path);
    if (!file) return null;
    const stamp = ` ${file.size} ${file.lastModified}`;
    return known?.slice(HASH_LENGTH) === stamp ? known : `${await hashOfFile(path, await file.arrayBuffer())}${stamp}`;
}

/* ---- Writing ---- */
export async function planRobot(root: FileSystemDirectoryHandle, project: string, robot: PackedRobot | null): Promise<RobotPlan | null> {
    const notePath = notePathOf(project);
    const oldText = await readFile(root, notePath);
    // The files stay, because AdvantageScope or another project can use them.
    if (!robot) return oldText === null ? null : { folder: null, notePath, note: null, id: null, files: [] };

    // The browser keeps the files as they were loaded. These are for AdvantageScope too.
    const contents = Object.fromEntries(Object.entries(contentsOf(robot.files))
        .map(([name, bytes]) => [name, name.toLowerCase().endsWith(".glb") ? plainGlb(bytes) : bytes]));
    const folder = `${ASSETS}/${fileNameOf(`Robot_${robot.files.name.replace(/\.glb$/i, "")}`, "")}`;
    const note: RobotNote = { name: robot.files.name, folder, files: Object.keys(contents), parts: robot.parts };
    let old: RobotNote | null = null;
    try {
        old = oldText === null ? null : parseNote(oldText);
    } catch { /* it is replaced, after a question */ }
    const unused = old?.folder === folder ? old.files.filter((name) => !Object.hasOwn(contents, name)) : [];
    return {
        folder, notePath, id: await idOf(robot.files), note: `${JSON.stringify(note, null, 2)}\n`,
        files: [
            ...unused.map((name) => ({ path: `${folder}/${name}`, bytes: null })),
            ...Object.entries(contents).map(([name, bytes]) => ({ path: `${folder}/${name}`, bytes })),
        ],
    };
}

// Whether writing the plan would lose something: a file holds neither what the project knows nor what it would write.
export async function isRobotChangedOutside(root: FileSystemDirectoryHandle, { notePath, note, files }: RobotPlan, known: KnownFiles) {
    const current = await readFile(root, notePath);
    if (current !== null && ![known[notePath], note !== null && jsonEssence(note)].includes(jsonEssence(current))) return true;
    for (const { path, bytes } of files) {
        const last = known[keyOf(notePath, path)];
        const state = await stateOf(root, path, last);
        if (state && ![hashIn(last), bytes && await hashOfFile(path, bytes)].includes(hashIn(state))) return true;
    }
    return false;
}

// Returns what is known from now on, and whether a file of the robot was written. One that is the same already is left
// alone, so git does not grow with each save.
export async function writeRobot(root: FileSystemDirectoryHandle, { notePath, note, id, files }: RobotPlan, known: KnownFiles) {
    const next = Object.fromEntries(Object.entries(known).filter(([key]) => !key.startsWith(keyOf(notePath, ""))));
    let isWritten = false;
    for (const { path, bytes } of files) {
        const state = await stateOf(root, path, known[keyOf(notePath, path)]);
        if (!bytes) {
            if (state) await deleteFile(root, path);
            continue;
        }
        const isSame = hashIn(state) === await hashOfFile(path, bytes);
        if (!isSame) {
            await writeFile(root, path, bytes);
            isWritten = true;
        }
        next[keyOf(notePath, path)] = isSame ? state! : (await stateOf(root, path, undefined))!;
    }
    const current = await readFile(root, notePath);
    if (note === null) {
        if (current !== null) await deleteFile(root, notePath);
        delete next[notePath];
    } else {
        if (current === null || jsonEssence(current) !== jsonEssence(note)) await writeFile(root, notePath, note);
        next[notePath] = jsonEssence(note);
        next[modelKey(notePath)] = id!;
    }
    return { known: next as KnownFiles, isWritten };
}

/* ---- Reading ---- */
// The ID of the model that the project had when it was last opened or saved here, or undefined if it had none.
export const knownRobot = (project: string, known: KnownFiles): string | undefined => known[modelKey(notePathOf(project))];

// The robot of a project, with what is known from now on, or null if it has none. Throws a message for the user.
export async function readRobotAssets(root: FileSystemDirectoryHandle, project: string) {
    const notePath = notePathOf(project);
    const text = await readFile(root, notePath);
    if (text === null) return null;
    const note = parseNote(text);
    const found = await Promise.all(note.files.map((name) => openFile(root, `${note.folder}/${name}`)));
    const files = await readRobotFiles(found.map((file, index) => {
        if (!file) throw new Error(`${note.folder}/${note.files[index]} is missing.`);
        return file;
    }));
    files.name = note.name;
    const known: Record<string, string> = { [notePath]: jsonEssence(text), [modelKey(notePath)]: await idOf(files) };
    const contents = contentsOf(files);
    for (const file of found) {
        const bytes = contents[file!.name];
        if (bytes) known[keyOf(notePath, `${note.folder}/${file!.name}`)] = `${await hashOfFile(file!.name, bytes)} ${file!.size} ${file!.lastModified}`;
    }
    return { robot: { files, parts: readParts(note.parts) } satisfies PackedRobot, known: known as KnownFiles };
}

// Whether the robot in the folder is not the one that the project last read or wrote here.
export async function isRobotNew(root: FileSystemDirectoryHandle, project: string, known: KnownFiles) {
    const notePath = notePathOf(project);
    const text = await readFile(root, notePath);
    if (text === null) return knownRobot(project, known) !== undefined;
    if (jsonEssence(text) !== known[notePath]) return true;
    const { folder, files } = parseNote(text);
    for (const name of files) {
        const last = known[keyOf(notePath, `${folder}/${name}`)];
        if (hashIn(await stateOf(root, `${folder}/${name}`, last)) !== hashIn(last)) return true;
    }
    return false;
}
