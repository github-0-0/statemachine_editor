// Rewrites a .glb so that AdvantageScope can show it. Exports can keep some positions and normals mixed together
// (interleaved) and others apart. AdvantageScope joins all shapes of a file into one, which fails for such a mix, and
// then it shows nothing. So this writes each of them apart. The shapes stay the same. Pure.
import type { Unchecked } from "../core/types.ts";

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BINARY_CHUNK = 0x004e4942;
const HEADER = 12;
const CHUNK_HEADER = 8;
const COMPONENT_BYTES: Readonly<Record<number, number>> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COMPONENTS: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

const aligned = (size: number) => Math.ceil(size / 4) * 4; // glTF wants multiples of 4

// Null if it is no .glb with one binary part, which then stays as it is.
function readChunks(glb: ArrayBuffer): { readonly json: Unchecked; readonly binary: Uint8Array } | null {
    const view = new DataView(glb);
    const word = (at: number) => view.getUint32(at, true);
    if (glb.byteLength < HEADER + CHUNK_HEADER || word(0) !== GLB_MAGIC || word(HEADER + 4) !== JSON_CHUNK) return null;
    const jsonStart = HEADER + CHUNK_HEADER;
    const next = jsonStart + word(HEADER);
    if (next + CHUNK_HEADER > glb.byteLength || word(next + 4) !== BINARY_CHUNK) return null;
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, jsonStart, word(HEADER))));
    return { json, binary: new Uint8Array(glb, next + CHUNK_HEADER, word(next)) };
}

function writeGlb(json: Unchecked, parts: readonly Uint8Array[], binarySize: number): ArrayBuffer {
    const text = new TextEncoder().encode(JSON.stringify(json));
    const jsonSize = aligned(text.length);
    const bytes = new Uint8Array(HEADER + CHUNK_HEADER + jsonSize + CHUNK_HEADER + binarySize);
    const view = new DataView(bytes.buffer);
    const binaryStart = HEADER + CHUNK_HEADER + jsonSize;
    [GLB_MAGIC, 2, bytes.length, jsonSize, JSON_CHUNK].forEach((word, index) => view.setUint32(index * 4, word, true));
    bytes.fill(0x20, HEADER + CHUNK_HEADER, binaryStart); // the JSON ends with spaces
    bytes.set(text, HEADER + CHUNK_HEADER);
    [binarySize, BINARY_CHUNK].forEach((word, index) => view.setUint32(binaryStart + index * 4, word, true));
    let at = binaryStart + CHUNK_HEADER;
    for (const part of parts) {
        bytes.set(part, at);
        at += aligned(part.length);
    }
    return bytes.buffer;
}

function separate(glb: ArrayBuffer): ArrayBuffer {
    const chunks = readChunks(glb);
    if (!chunks) return glb;
    const { json, binary } = chunks;
    const { accessors = [], bufferViews = [] } = json;
    const sizeOf = ({ componentType, type }: Unchecked) => COMPONENT_BYTES[componentType] * COMPONENTS[type];
    // The same rule as in Three.js, which AdvantageScope uses.
    const isMixed = (accessor: Unchecked) => {
        const { buffer, byteStride } = bufferViews[accessor.bufferView] ?? {};
        return buffer === 0 && Boolean(byteStride) && sizeOf(accessor) > 0 && byteStride !== sizeOf(accessor);
    };
    const mixed = accessors.filter(isMixed);
    if (!mixed.length) return glb;

    const contents = new Map<number, Uint8Array>(); // of each view in the binary part, by its number
    bufferViews.forEach(({ buffer, byteOffset = 0, byteLength }: Unchecked, index: number) => {
        if (buffer === 0) contents.set(index, binary.subarray(byteOffset, byteOffset + byteLength));
    });
    const old = new Map(contents);
    const stillUsed = new Set(accessors.filter((accessor: Unchecked) => !isMixed(accessor)).map(({ bufferView }: Unchecked) => bufferView));
    const replaced = new Set<number>();
    const views = [...bufferViews];
    for (const accessor of mixed) {
        const { bufferView, byteOffset = 0, count } = accessor;
        const [source, size, { byteStride, target }] = [old.get(bufferView)!, sizeOf(accessor), bufferViews[bufferView]];
        const own = new Uint8Array(size * count);
        for (let item = 0; item < count; item++) own.set(source.subarray(byteOffset + item * byteStride, byteOffset + item * byteStride + size), item * size);
        // The first one takes the place of the old view, so no other number changes.
        const isFirst = !replaced.has(bufferView) && !stillUsed.has(bufferView);
        const index = isFirst ? bufferView : views.length;
        replaced.add(bufferView);
        views[index] = { buffer: 0, byteLength: own.length, ...(target && { target }) };
        contents.set(index, own);
        accessor.bufferView = index;
        delete accessor.byteOffset;
    }
    let size = 0;
    const parts = [...contents].map(([index, part]) => {
        views[index] = { ...views[index], byteOffset: size };
        size += aligned(part.length);
        return part;
    });
    const buffers = json.buffers.map((buffer: Unchecked, index: number) => (index ? buffer : { ...buffer, byteLength: size }));
    return writeGlb({ ...json, buffers, bufferViews: views }, parts, size);
}

const known = new WeakMap<ArrayBuffer, ArrayBuffer>(); // each save asks again, and the files are big

export function plainGlb(glb: ArrayBuffer): ArrayBuffer {
    let plain = known.get(glb);
    if (!plain) {
        try {
            plain = separate(glb);
        } catch (error) {
            console.warn("Robot model for AdvantageScope:", error);
            plain = glb;
        }
        known.set(glb, plain);
    }
    return plain;
}
