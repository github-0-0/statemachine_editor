// Unpacks a .zip with what the browser has built in. Pure: also works in Node.
const END = 0x06054b50;
const END_SIZE = 22;
const ENTRY = 0x02014b50;
const ENTRY_SIZE = 46;
const LOCAL_SIZE = 30;
const LONGEST_COMMENT = 0xffff;
const ENCRYPTED = 1;
const METHODS: Readonly<Record<number, CompressionFormat | null>> = { 0: null, 8: "deflate-raw" };

export interface PackedFile {
    readonly path: string;
    readonly read: () => Promise<ArrayBuffer>;
}

function check(ok: boolean, problem: string) {
    if (!ok) throw new Error(problem);
}

// The list of contents is at the end of the file, before an optional comment.
function findEnd(view: DataView) {
    const first = Math.max(0, view.byteLength - END_SIZE - LONGEST_COMMENT);
    for (let at = view.byteLength - END_SIZE; at >= first; at--) if (view.getUint32(at, true) === END) return at;
    throw new Error("It is not a .zip file, or it is incomplete.");
}

async function unpack(bytes: Uint8Array<ArrayBuffer>, method: number) {
    const format = METHODS[method];
    if (!format) return bytes.slice().buffer;
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
    return new Response(stream).arrayBuffer();
}

// Returns the files, without the folders.
export function listZip(zip: ArrayBuffer) {
    const view = new DataView(zip);
    const end = findEnd(view);
    const count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    const entries: PackedFile[] = [];
    for (let n = 0; n < count; n++) {
        check(at + ENTRY_SIZE <= end && view.getUint32(at, true) === ENTRY, "The .zip is damaged.");
        const short = (offset: number) => view.getUint16(at + offset, true);
        const long = (offset: number) => view.getUint32(at + offset, true);
        const [flags, method, size, nameLength] = [short(8), short(10), long(20), short(28)];
        const local = long(42);
        const path = new TextDecoder().decode(new Uint8Array(zip, at + ENTRY_SIZE, nameLength));
        at += ENTRY_SIZE + nameLength + short(30) + short(32);
        if (path.endsWith("/")) continue;
        entries.push({
            path,
            async read() {
                check(!(flags & ENCRYPTED), "The .zip has a password.");
                check(Object.hasOwn(METHODS, method), "The .zip is packed in a way that browsers cannot read. Unpack it and choose the files.");
                // The name and extra data can have another length here than in the list.
                const start = local + LOCAL_SIZE + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
                check(start + size <= zip.byteLength, "The .zip is incomplete.");
                return unpack(new Uint8Array(zip, start, size), method);
            },
        });
    }
    return entries;
}
