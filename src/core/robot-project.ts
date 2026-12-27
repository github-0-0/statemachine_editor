// The files of the editor in the folder of a robot project. Only the project files and the generated Java files are
// ever changed. Works with any folder that has the methods below, so it can be tested without a browser.
import { JAVA_PACKAGE, MECHANISMS_FOLDER, type JavaFile } from "./java/export.ts";
import { GENERATED } from "./java/java-file.ts";

const PROJECTS = "monophonic";
const ENDING = ".mono";
const OLD_ENDING = ".mono.json"; // of files that were exported earlier. They can be opened, but not saved
const JAVA_FOLDER = `src/main/java/${JAVA_PACKAGE.replaceAll(".", "/")}`;
const MARK = ".wpilib/wpilib_preferences.json"; // every WPILib project has it

// What this editor last read or wrote, by path, without what a formatter or git can change.
export type KnownFiles = Readonly<Record<string, string>>;
interface PlannedFile {
    readonly path: string;
    readonly text: string | null; // null to delete the file
    readonly essence: (text: string) => string;
}

// Windows allows the fewest names. A dot at the start would hide the file.
export const fileNameOf = (project: string, ending: string) =>
    `${project.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/^\.+/, "-").replace(/[. ]+$/, "") || "-"}${ending}`;

// The same project, whatever its line breaks and spaces are.
export function projectEssence(text: string) {
    try {
        return JSON.stringify(JSON.parse(text));
    } catch {
        return text;
    }
}
// The robot project formats all Java files when it is built. That moves line breaks, and with them the stars and slashes
// that start a line of a comment.
export const javaEssence = (text: string) => text.replace(/[\s*/]+/g, "");

const isMissing = (error: unknown) => (error as DOMException).name === "NotFoundError";

async function folderAt(root: FileSystemDirectoryHandle, names: readonly string[], create: boolean) {
    let folder = root;
    for (const name of names) folder = await folder.getDirectoryHandle(name, { create });
    return folder;
}

// Null if there is no such file. Any other error is thrown, so that it is not taken for a missing file.
async function readAt<T>(root: FileSystemDirectoryHandle, path: string, read: (file: File) => T | Promise<T>) {
    const names = path.split("/");
    try {
        const folder = await folderAt(root, names.slice(0, -1), false);
        return await read(await (await folder.getFileHandle(names.at(-1)!)).getFile());
    } catch (error) {
        if (isMissing(error)) return null;
        throw error;
    }
}

export const readFile = (root: FileSystemDirectoryHandle, path: string) => readAt(root, path, (file) => file.text());
export const openFile = (root: FileSystemDirectoryHandle, path: string) => readAt(root, path, (file) => file);

// The browser replaces the file only when all of it is written.
export async function writeFile(root: FileSystemDirectoryHandle, path: string, content: string | ArrayBuffer) {
    const names = path.split("/");
    const folder = await folderAt(root, names.slice(0, -1), true);
    const stream = await (await folder.getFileHandle(names.at(-1)!, { create: true })).createWritable();
    try {
        await stream.write(content);
    } catch (error) {
        await stream.abort().catch(() => {});
        throw error;
    }
    await stream.close();
}

export async function deleteFile(root: FileSystemDirectoryHandle, path: string) {
    const names = path.split("/");
    await (await folderAt(root, names.slice(0, -1), false)).removeEntry(names.at(-1)!);
}

// The names of the files in a folder. None if there is no such folder.
async function listFiles(root: FileSystemDirectoryHandle, path: string) {
    const names: string[] = [];
    try {
        for await (const [name, { kind }] of await folderAt(root, path.split("/"), false)) if (kind === "file") names.push(name);
    } catch (error) {
        if (!isMissing(error)) throw error;
    }
    return names;
}

export const isRobotProject = async (root: FileSystemDirectoryHandle) => (await readFile(root, MARK)) !== null;

export async function listProjects(root: FileSystemDirectoryHandle) {
    const names = (await listFiles(root, PROJECTS)).flatMap((name) => {
        const ending = [ENDING, OLD_ENDING].find((end) => name.endsWith(end) && name !== end);
        return ending ? [name.slice(0, -ending.length)] : [];
    });
    return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

export const pathOf = (project: string, ending = ENDING) => `${PROJECTS}/${fileNameOf(project, ending)}`;

// The text of a project as the editor writes it, or null if it is not there.
export async function readProject(root: FileSystemDirectoryHandle, project: string) {
    const text = await readFile(root, pathOf(project)) ?? await readFile(root, pathOf(project, OLD_ENDING));
    return text === null ? null : projectEssence(text);
}

// The generated files next to these that are no longer needed, for example of a deleted subsystem.
async function oldJava(root: FileSystemDirectoryHandle, paths: readonly string[]) {
    const [projectFolder] = paths[0].split(/\/[^/]*$/);
    const old: string[] = [];
    for (const folder of [projectFolder, `${projectFolder}/${MECHANISMS_FOLDER}`]) {
        for (const name of await listFiles(root, folder)) {
            const path = `${folder}/${name}`;
            if (!paths.includes(path) && (await readFile(root, path))?.startsWith(GENERATED)) old.push(path);
        }
    }
    return old;
}

// What saving a project does. Without `java`, because something is missing for it, the old Java files stay.
export async function planFiles(root: FileSystemDirectoryHandle, project: string, json: string, java: readonly JavaFile[] = []): Promise<PlannedFile[]> {
    const lines = `${JSON.stringify(JSON.parse(json), null, 2)}\n`; // so that git shows what changed
    const newJava = java.map(({ path, code }) => ({ path: `${JAVA_FOLDER}/${path}`, text: code, essence: javaEssence }));
    const old = java.length ? await oldJava(root, newJava.map(({ path }) => path)) : [];
    return [
        { path: pathOf(project), text: lines, essence: projectEssence },
        // Deleted first: where capital letters make no difference, a new file can have the name of an old one.
        ...old.map((path) => ({ path, text: null, essence: javaEssence })),
        ...newJava,
    ];
}

// The files that would lose something: they hold neither what the editor knows nor what it is about to write.
export async function changedOutside(root: FileSystemDirectoryHandle, files: readonly PlannedFile[], known: KnownFiles) {
    const changed: string[] = [];
    for (const { path, text, essence } of files) {
        const current = await readFile(root, path);
        if (current !== null && ![known[path], text !== null && essence(text)].includes(essence(current))) changed.push(path);
    }
    return changed;
}

// Returns what is known from now on. A file that already says the same is left as it is, with its formatting.
export async function writeFiles(root: FileSystemDirectoryHandle, files: readonly PlannedFile[], known: KnownFiles): Promise<KnownFiles> {
    const next = { ...known };
    for (const { path, text, essence } of files) {
        if (text === null) {
            await deleteFile(root, path);
            delete next[path];
            continue;
        }
        const current = await readFile(root, path);
        if (current === null || essence(current) !== essence(text)) await writeFile(root, path, text);
        next[path] = essence(text);
    }
    return next;
}
