// A folder on this computer with the methods of a browser's folder that the editor uses. So the editor's own code reads
// and writes the files here too.
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

// The browser has names for its errors, which the editor looks at.
function asBrowserError(error: unknown) {
    const { code, message } = error as NodeJS.ErrnoException;
    return code === "ENOENT" ? new DOMException(message, "NotFoundError") : error;
}
const inBrowserWords = <T>(result: Promise<T>) => result.catch((error: unknown) => { throw asBrowserError(error); });

const isMissing = (path: string) => stat(path).then(() => false, (error: NodeJS.ErrnoException) => error.code === "ENOENT");

// Replaces the file only when all of it is written.
function streamTo(path: string) {
    const unfinished = `${path}.${process.pid}.tmp`;
    return {
        write: (content: string | ArrayBuffer) => writeFile(unfinished, typeof content === "string" ? content : new Uint8Array(content)),
        close: () => rename(unfinished, path),
        abort: () => rm(unfinished, { force: true }),
    };
}

function fileAt(path: string) {
    return {
        async getFile() {
            const [content, { mtimeMs }] = await inBrowserWords(Promise.all([readFile(path), stat(path)]));
            return new File([content], basename(path), { lastModified: Math.round(mtimeMs) });
        },
        createWritable: async () => streamTo(path),
    };
}

function folderAt(path: string): object {
    return {
        name: basename(path),
        async getDirectoryHandle(name: string, { create = false } = {}) {
            const inner = join(path, name);
            if (create) await mkdir(inner, { recursive: true });
            else await inBrowserWords(readdir(inner));
            return folderAt(inner);
        },
        async getFileHandle(name: string, { create = false } = {}) {
            const file = join(path, name);
            if (!create && await isMissing(file)) throw new DOMException(`There is no ${file}`, "NotFoundError");
            return fileAt(file);
        },
        removeEntry: (name: string) => inBrowserWords(rm(join(path, name))),
        async *[Symbol.asyncIterator]() {
            for (const entry of await inBrowserWords(readdir(path, { withFileTypes: true }))) {
                yield [entry.name, { kind: entry.isDirectory() ? "directory" : "file" }];
            }
        },
    };
}

export const openFolder = (path: string) => folderAt(path) as FileSystemDirectoryHandle;
