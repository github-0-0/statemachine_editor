// The .glb files for AdvantageScope, which cannot join shapes that store their positions in different ways.
import test from "node:test";
import assert from "node:assert/strict";
import { GLTFLoader } from "../vendor/three/GLTFLoader.js";
import { plainGlb } from "../src/preview/plain-glb.ts";
import { planRobot } from "../src/preview/robot-assets.ts";

const FLOAT = 5126;
const pad = (bytes, filler) => Buffer.concat([bytes, Buffer.alloc(-bytes.length & 3, filler)]);
function glbOf(json, binary) {
    const text = pad(Buffer.from(JSON.stringify(json)), " ");
    const words = (...values) => Buffer.from(new Uint32Array(values).buffer);
    const all = Buffer.concat([words(0x46546c67, 2, 28 + text.length + binary.length, text.length, 0x4e4f534a), text, words(binary.length, 0x004e4942), binary]);
    return new Uint8Array(all).buffer;
}

// Two triangles: one has its positions and normals mixed together, and the other has them apart, as in an export of FRCShaper.
const numbers = (start) => Array.from({ length: 9 }, (_, index) => start + index);
function mixedGlb() {
    const mixed = [0, 3, 6].flatMap((at) => [...numbers(1).slice(at, at + 3), ...numbers(20).slice(at, at + 3)]);
    const binary = Buffer.from(new Float32Array([...mixed, ...numbers(40), ...numbers(60)]).buffer);
    const accessor = (bufferView, byteOffset) => ({ bufferView, byteOffset, componentType: FLOAT, count: 3, type: "VEC3", min: [0, 0, 0], max: [99, 99, 99] });
    return glbOf({
        asset: { version: "2.0" }, scenes: [{ nodes: [0, 1] }], nodes: [{ mesh: 0 }, { mesh: 1 }],
        meshes: [[0, 1], [2, 3]].map(([POSITION, NORMAL]) => ({ primitives: [{ attributes: { POSITION, NORMAL } }] })),
        accessors: [accessor(0, 0), accessor(0, 12), accessor(1, 0), accessor(2, 0)],
        bufferViews: [{ buffer: 0, byteLength: 72, byteStride: 24, target: 34962 }, { buffer: 0, byteOffset: 72, byteLength: 36 }, { buffer: 0, byteOffset: 108, byteLength: 36 }],
        buffers: [{ byteLength: 144 }],
    }, binary);
}

async function attributesOf(glb) {
    const { scene } = await new GLTFLoader().parseAsync(glb, "");
    const found = [];
    scene.traverse(({ geometry }) => { if (geometry) found.push(geometry.attributes.position, geometry.attributes.normal); });
    return found;
}
const valuesOf = (attribute) => Array.from({ length: attribute.count }, (_, i) => [attribute.getX(i), attribute.getY(i), attribute.getZ(i)]).flat();

test("positions and normals are written apart, and stay the same", async () => {
    const glb = mixedGlb();
    const before = await attributesOf(glb);
    assert.ok(before.some((attribute) => attribute.isInterleavedBufferAttribute), "the example is not mixed");
    const plain = plainGlb(glb);
    const after = await attributesOf(plain);
    assert.ok(after.every((attribute) => !attribute.isInterleavedBufferAttribute && attribute.gpuType === after[0].gpuType));
    assert.deepEqual(after.map(valuesOf), [numbers(1), numbers(20), numbers(40), numbers(60)]);
    assert.equal(plain.byteLength % 4, 0);
    assert.equal(plainGlb(plain), plain, "a file that is fine already is not written again");
});

test("a file that cannot be read stays as it is", () => {
    for (const bytes of [new ArrayBuffer(0), new Uint8Array([1, 2, 3]).buffer, mixedGlb().slice(0, 40)]) assert.equal(plainGlb(bytes), bytes);
});

test("the assets folder gets the plain files, and the project keeps its own", async () => {
    const glb = mixedGlb();
    const files = { name: "Bot", files: { "config.json": new TextEncoder().encode("{}").buffer, "model.glb": glb } };
    const root = { getDirectoryHandle: async () => { throw new DOMException("There is no such entry.", "NotFoundError"); } };
    const plan = await planRobot(root, "bot", { files, parts: {} });
    assert.equal(plan.files.find(({ path }) => path.endsWith("/model.glb")).bytes, plainGlb(glb));
    assert.equal(files.files["model.glb"], glb);
});
