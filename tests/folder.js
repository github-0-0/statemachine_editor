const missing = () => { throw new DOMException("There is no such entry.", "NotFoundError"); };

// A folder in memory with the methods of a browser's folder. `files` maps paths to texts.
export function folderOf(files, prefix = "") {
    const inside = () => Object.keys(files).filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length));
    return {
        async getDirectoryHandle(name, { create = false } = {}) {
            if (!create && !inside().some((path) => path.startsWith(`${name}/`))) missing();
            return folderOf(files, `${prefix}${name}/`);
        },
        async getFileHandle(name, { create = false } = {}) {
            const path = prefix + name;
            if (!Object.hasOwn(files, path)) create ? files[path] = "" : missing();
            let written = "";
            return {
                getFile: async () => ({ text: async () => files[path] }),
                createWritable: async () => ({ write: async (text) => { written = text; }, close: async () => { files[path] = written; }, abort: async () => {} }),
            };
        },
        async removeEntry(name) {
            if (!Object.hasOwn(files, prefix + name)) missing();
            delete files[prefix + name];
        },
        async *[Symbol.asyncIterator]() {
            const kinds = new Map(inside().map((path) => [path.split("/")[0], { kind: path.includes("/") ? "directory" : "file" }]));
            yield* kinds;
        },
    };
}
