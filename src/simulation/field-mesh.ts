// The triangles of a field that vendor/advantagescope/shrink-field.mjs wrote. Three.js is not needed for that, so this
// also works in a worker and in Node.
export interface FieldMesh {
    readonly vertices: Float32Array;
    readonly indices: Uint32Array;
}

const HEADER = 20; // bytes before the JSON, and 8 more before the numbers
const LARGEST = 32767; // of the 16-bit numbers

// In the coordinates of the 3D view: X points away from the blue alliance, and Y up.
export function readFieldMesh(glb: ArrayBuffer): FieldMesh {
    const jsonLength = new DataView(glb).getUint32(12, true);
    const { nodes, meshes, accessors, bufferViews } = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, HEADER, jsonLength)));
    const start = HEADER + jsonLength + 8;
    const vertices: number[] = [];
    const indices: number[] = [];
    for (const { mesh, scale: [reach] } of nodes) {
        for (const { attributes, indices: indexId } of meshes[mesh].primitives) {
            const first = vertices.length / 3;
            const points = accessors[attributes.POSITION];
            const { byteOffset = 0, byteStride = 6 } = bufferViews[points.bufferView];
            const numbers = new DataView(glb, start + byteOffset + (points.byteOffset ?? 0));
            for (let i = 0; i < points.count; i++) {
                const [x, y, z] = [0, 2, 4].map((offset) => (numbers.getInt16(i * byteStride + offset, true) / LARGEST) * reach);
                vertices.push(-x, y, -z); // its blue alliance is at the other end
            }
            const corners = accessors[indexId];
            const Numbers = corners.componentType === 5125 ? Uint32Array : Uint16Array;
            const offset = start + (bufferViews[corners.bufferView].byteOffset ?? 0) + (corners.byteOffset ?? 0);
            for (const index of new Numbers(glb.slice(offset, offset + corners.count * Numbers.BYTES_PER_ELEMENT))) indices.push(first + index);
        }
    }
    return { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) };
}
