// Reads and writes files in a folder that the user opened, by their path. Works with any folder that has the methods below,
// so it can be tested without a browser.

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
export async function listFiles(root: FileSystemDirectoryHandle, path: string) {
    const names: string[] = [];
    try {
        for await (const [name, { kind }] of await folderAt(root, path.split("/"), false)) if (kind === "file") names.push(name);
    } catch (error) {
        if (!isMissing(error)) throw error;
    }
    return names;
}

// The same JSON, whatever its line breaks and spaces are.
export function jsonEssence(text: string) {
    try {
        return JSON.stringify(JSON.parse(text));
    } catch {
        return text;
    }
}
