// Makes a small copy of a 3D field of AdvantageScope. Not a part of the editor, so its packages are not in package.json:
//   npm install @gltf-transform/core @gltf-transform/extensions meshoptimizer
//   node shrink-field.mjs model.glb field26.glb
// Everything after that is a part to leave out: how its name starts, as a regular expression.
//   node shrink-field.mjs model.glb field23.glb "Traffic Cone" "Cube v3" "Charging Station"
// With --turn, the blue alliance comes to the other end, for a model that does not have it at positive X:
//   node shrink-field.mjs model.glb field25.glb --turn "CORAL \(GE-25500\)" "ALGAE" "algae"
import { Document, NodeIO } from "@gltf-transform/core";
import { KHRMeshQuantization } from "@gltf-transform/extensions";
import { MeshoptSimplifier } from "meshoptimizer";

const SMALLEST_PART = 0.15; // meters, from corner to corner
const LARGEST_ERROR = 0.008; // meters
const SAME_PLACE = 0.0005; // meters. Points closer than this become one, so that the simplifier sees closed surfaces
const REACH = 12; // meters from the middle of the field to the farthest point, which 16-bit numbers have to hold
const LARGEST_NUMBER = 32767;

const isTurned = process.argv.includes("--turn");
const [input, output, ...leftOut] = process.argv.slice(2).filter((argument) => argument !== "--turn");
const leftOutNames = leftOut.map((start) => new RegExp(`^(?:${start})`));
const io = new NodeIO().registerExtensions([KHRMeshQuantization]);

// The points of a mesh where they are on the field.
function placedPoints(position, matrix) {
    const signs = isTurned ? [-1, 1, -1] : [1, 1, 1];
    const points = [];
    for (let i = 0; i < position.getCount(); i++) {
        const [x, y, z] = position.getElement(i, []);
        points.push(signs.map((sign, row) => sign * (matrix[row] * x + matrix[4 + row] * y + matrix[8 + row] * z + matrix[12 + row])));
    }
    return points;
}

function sizeOf(points) {
    const lengths = [0, 1, 2].map((axis) => {
        const values = points.map((point) => point[axis]);
        return values.reduce((a, b) => Math.max(a, b)) - values.reduce((a, b) => Math.min(a, b));
    });
    return Math.hypot(...lengths);
}

// Joins points at the same place, and leaves out triangles that have no area then.
function weld(points, indices) {
    const known = new Map();
    const places = [];
    const next = points.map((point) => {
        const key = point.map((value) => Math.round(value / SAME_PLACE)).join();
        if (!known.has(key)) known.set(key, places.push(point) - 1);
        return known.get(key);
    });
    const triangles = [];
    for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [next[indices[i]], next[indices[i + 1]], next[indices[i + 2]]];
        if (a !== b && b !== c && a !== c) triangles.push(a, b, c);
    }
    return { places, triangles };
}

function simplify({ places, triangles }) {
    const [indices] = MeshoptSimplifier.simplify(
        Uint32Array.from(triangles), Float32Array.from(places.flat()), 3, 0, LARGEST_ERROR, ["ErrorAbsolute", "Prune"]);
    return indices;
}

const isLeftOut = (node) => node !== null && (leftOutNames.some((name) => name.test(node.getName())) || isLeftOut(node.getParentNode()));

/* ---- Reading. All parts of one material become one mesh ---- */
await MeshoptSimplifier.ready;
MeshoptSimplifier.useExperimentalFeatures = true; // "Prune"
const source = (await io.read(input)).getRoot();
const byMaterial = new Map();
(source.getDefaultScene() ?? source.listScenes()[0]).traverse((node) => {
    if (isLeftOut(node)) return;
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
        const points = placedPoints(primitive.getAttribute("POSITION"), node.getWorldMatrix());
        if (sizeOf(points) < SMALLEST_PART) continue;
        const welded = weld(points, primitive.getIndices()?.getArray() ?? points.map((_, i) => i));
        if (!welded.triangles.length) continue;
        const material = primitive.getMaterial();
        if (!byMaterial.has(material)) byMaterial.set(material, { points: [], indices: [] });
        const joined = byMaterial.get(material);
        const used = new Map();
        for (const index of simplify(welded)) {
            if (!used.has(index)) used.set(index, joined.points.push(welded.places[index]) - 1);
            joined.indices.push(used.get(index));
        }
    }
});

/* ---- Writing. Without normals, because the editor draws flat surfaces ---- */
const result = new Document();
result.createExtension(KHRMeshQuantization).setRequired(true);
const buffer = result.createBuffer();
const scene = result.createScene("Field");
for (const [material, { points, indices }] of byMaterial) {
    if (!indices.length) continue;
    const name = material.getName();
    const numbers = Int16Array.from(points.flat(), (value) => Math.round((value / REACH) * LARGEST_NUMBER));
    const position = result.createAccessor().setType("VEC3").setNormalized(true).setArray(numbers).setBuffer(buffer);
    const Indices = points.length > 65535 ? Uint32Array : Uint16Array;
    const triangles = result.createAccessor().setType("SCALAR").setArray(Indices.from(indices)).setBuffer(buffer);
    const color = result.createMaterial(name).setBaseColorFactor(material.getBaseColorFactor()).setAlphaMode(material.getAlphaMode())
        .setRoughnessFactor(0.7).setMetallicFactor(0).setDoubleSided(true);
    const primitive = result.createPrimitive().setAttribute("POSITION", position).setIndices(triangles).setMaterial(color);
    scene.addChild(result.createNode(name).setScale([REACH, REACH, REACH]).setMesh(result.createMesh(name).addPrimitive(primitive)));
}
await io.write(output, result);
