// Unpacks a .zip with what the browser has built in, and packs one. Pure: also works in Node.
const END = 0x06054b50;
const END_SIZE = 22;
const ENTRY = 0x02014b50;
const ENTRY_SIZE = 46;
const LOCAL = 0x04034b50;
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

/* ---- Packing ---- */
const VERSION = 20; // what a program must be able to do to unpack it: folders
const UTF8_NAMES = 0x0800;
const FIRST_DAY = 0x0021; // 1980-01-01, so that the same files always give the same .zip

// What each value of a byte does to the checksum. Without this table, a robot model would take seconds.
const CHECKSUMS = Uint32Array.from({ length: 256 }, (_, byte) => {
    let crc = byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    return crc;
});

function checksum(bytes: Uint8Array) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ CHECKSUMS[(crc ^ byte) & 0xff];
    return ~crc >>> 0;
}

// One part of a .zip: numbers of 2 or 4 bytes, the lowest byte first.
function record(size: number, fields: readonly (readonly [bytes: 2 | 4, value: number])[]) {
    const view = new DataView(new ArrayBuffer(size));
    let at = 0;
    for (const [bytes, value] of fields) {
        if (bytes === 2) view.setUint16(at, value, true);
        else view.setUint32(at, value, true);
        at += bytes;
    }
    return new Uint8Array(view.buffer);
}

export interface SmallerFile {
    readonly path: string;
    readonly deflated: Uint8Array<ArrayBuffer>;
    readonly size: number; // of the contents, and so is `checksum`
    readonly checksum: number;
}

// Makes a big file smaller for packZip().
export async function deflate(path: string, contents: ArrayBuffer): Promise<SmallerFile> {
    const stream = new Blob([contents]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const deflated = new Uint8Array(await new Response(stream).arrayBuffer());
    return { path, deflated, size: contents.byteLength, checksum: checksum(new Uint8Array(contents)) };
}

// Text files are packed without making them smaller, which every program can read.
export function packZip(files: readonly (SmallerFile | { readonly path: string; readonly text: string })[]) {
    const contents: Uint8Array<ArrayBuffer>[] = [];
    const entries: Uint8Array<ArrayBuffer>[] = [];
    const sizeOf = (parts: readonly Uint8Array[]) => parts.reduce((sum, { length }) => sum + length, 0);
    for (const file of files) {
        const name = new TextEncoder().encode(file.path);
        const isSmaller = "deflated" in file;
        const bytes = isSmaller ? file.deflated : new TextEncoder().encode(file.text);
        const [sum, size] = isSmaller ? [file.checksum, file.size] : [checksum(bytes), bytes.length];
        // Both the file itself and the list at the end have these.
        const about = [[2, VERSION], [2, UTF8_NAMES], [2, isSmaller ? 8 : 0], [2, 0], [2, FIRST_DAY], [4, sum],
            [4, bytes.length], [4, size], [2, name.length], [2, 0]] as const;
        const start = sizeOf(contents);
        contents.push(record(LOCAL_SIZE, [[4, LOCAL], ...about]), name, bytes);
        entries.push(record(ENTRY_SIZE, [[4, ENTRY], [2, VERSION], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, start]]), name);
    }
    const count = files.length;
    const end = record(END_SIZE, [[4, END], [2, 0], [2, 0], [2, count], [2, count], [4, sizeOf(entries)], [4, sizeOf(contents)], [2, 0]]);
    return new Blob([...contents, ...entries, end]);
}
