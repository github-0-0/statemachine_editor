// Reads the .glb files of a robot model and moves its parts. Works without WebGL.
import { Box3, Group, LoadingManager, MathUtils, Matrix4, Quaternion, Vector3 } from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/GLTFLoader.js";
import { readJson } from "../core/validate.ts";
import { BODY, partFile } from "./robot-folder.ts";

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const HEADER_SIZE = 20; // the file header and the first chunk's
const COMPRESSED = ["KHR_draco_mesh_compression", "EXT_meshopt_compression", "KHR_meshopt_compression", "KHR_texture_basisu"];
// There are no surroundings to reflect, so fully metal parts would look black.
const MAX_METALNESS = 0.3;

const asList = (value) => (Array.isArray(value) ? value : []);

function check(ok, problem) {
    if (!ok) throw new Error(problem);
}

function readContents(glb) {
    const view = new DataView(glb);
    const word = (index) => view.getUint32(index * 4, true);
    check(glb.byteLength >= HEADER_SIZE && word(0) === GLB_MAGIC && word(4) === JSON_CHUNK, "It is not a .glb file.");
    check(word(1) === 2, "It is not a glTF 2.0 file.");
    check(word(2) <= glb.byteLength && HEADER_SIZE + word(3) <= glb.byteLength, "The file is incomplete.");
    return readJson(new TextDecoder().decode(new Uint8Array(glb, HEADER_SIZE, word(3)))) ?? {};
}

// Loading must never fetch anything, so everything has to be inside the file.
function checkSelfContained({ buffers, images, extensionsUsed, extensionsRequired }) {
    for (const [index, buffer] of asList(buffers).entries()) {
        check(isInside(buffer?.uri) || (index === 0 && buffer?.uri === undefined), "It needs other files. Export it as one .glb with everything inside.");
    }
    for (const image of asList(images)) {
        check(image?.uri === undefined || isInside(image.uri), "It needs other files. Export it as one .glb with everything inside.");
    }
    const compressed = [...asList(extensionsUsed), ...asList(extensionsRequired)].find((name) => COMPRESSED.includes(name));
    check(!compressed, `It is compressed (${compressed}). Export it without compression.`);
}

const isInside = (uri) => typeof uri === "string" && /^data:/i.test(uri);

// Indexes of the nodes in the scene that is displayed.
function displayedNodes({ nodes, scenes, scene = 0 }) {
    check(asList(scenes)[scene], "It has no scene to show.");
    const found = new Set();
    const waiting = [...asList(scenes[scene].nodes)];
    while (waiting.length) {
        const index = waiting.pop();
        if (found.has(index)) continue;
        found.add(index);
        waiting.push(...asList(asList(nodes)[index]?.children));
    }
    return [...found];
}

// The loader changes names, so parts are found by the names in the file.
function findNode({ nodes }, displayed, { name, node }) {
    const matches = displayed.filter((index) => asList(nodes)[index]?.name === node);
    check(matches.length > 0, `Joint "${name}": it has no part named "${node}".`);
    check(matches.length === 1, `Joint "${name}": it has ${matches.length} parts named "${node}".`);
    return matches[0];
}

function parse(glb) {
    const manager = new LoadingManager();
    manager.setURLModifier((url) => {
        check(/^(data|blob):/i.test(url), "It needs other files.");
        return url;
    });
    const loader = new GLTFLoader(manager);
    // Only the displayed scene is read. The loader would copy parts that several scenes share.
    loader.register(({ json }) => {
        json.scenes = [json.scenes[json.scene ?? 0]];
        json.scene = 0;
        json.animations = [];
        // The editor has its own light. A part can hang on a light, so only the light is dropped, not its node.
        for (const node of asList(json.nodes)) delete node?.extensions?.KHR_lights_punctual;
        return { name: "displayed-scene-only" };
    });
    return loader.parseAsync(glb, "").catch((error) => {
        throw new Error(`Its contents are damaged or not supported (${error.message}).`);
    });
}

function collectResources(root) {
    const resources = new Set();
    root.traverse((object) => {
        const { geometry, material, skeleton } = object;
        for (const item of [geometry, material, skeleton, object.isInstancedMesh && object]) if (item) resources.add(item);
        for (const value of Object.values(material ?? {})) if (value?.isTexture) resources.add(value);
    });
    return resources;
}

async function readGlb(glb) {
    const contents = readContents(glb);
    checkSelfContained(contents);
    return { contents, displayed: displayedNodes(contents) };
}

// Reads one .glb (an ArrayBuffer) for the joints from parseRobotModel, or throws. The joints name parts in it.
export async function loadRobot(glb, joints) {
    const { contents, displayed } = await readGlb(glb);
    const indexes = joints.map((joint) => findNode(contents, displayed, joint));
    const { scene: root, parser } = await parse(glb);
    const nodes = await Promise.all(indexes.map((index) => parser.getDependency("node", index)));
    return createRobot(root, joints, nodes);
}

// What rotations and positions in robot coordinates do, one after the other.
function matrixOf({ turns, position }) {
    const rotation = new Quaternion();
    for (const { axis, degrees } of turns) {
        rotation.premultiply(new Quaternion().setFromAxisAngle(new Vector3(Number(axis === "x"), Number(axis === "y"), Number(axis === "z")), MathUtils.degToRad(degrees)));
    }
    return new Matrix4().compose(new Vector3(...position), rotation, new Vector3(1, 1, 1));
}

// Reads the .glb files of a robot folder, by name, with what parseRobotFolder says about them, or throws. Each moving
// part has a file of its own, and all of them are drawn where they are in the CAD. arrangeParts() can change the joints.
export async function loadRobotFolder(files, { body, joints }) {
    const names = [BODY, ...joints.map((_, index) => partFile(index))];
    const [fixed, ...nodes] = await Promise.all(names.map(async (name) => {
        try {
            check(files[name], "The file is missing.");
            await readGlb(files[name]);
            return (await parse(files[name])).scene;
        } catch (error) {
            throw new Error(`${name}: ${error.message}`);
        }
    }));

    const root = new Group();
    root.rotation.x = -Math.PI / 2; // from Z up to Y up, as toView() does
    for (const node of [fixed, ...nodes]) {
        node.applyMatrix4(matrixOf(body));
        root.add(node);
    }
    root.updateMatrixWorld(true);
    const middles = nodes.map(middleOf);
    return Object.assign(createRobot(root, attachNodes(root, joints, nodes, middles), nodes), { nodes, middles });
}

// Attaches the parts of a robot folder to each other as the joints say, with every part at rest.
function attachNodes(root, joints, nodes, middles) {
    const byName = new Map(joints.map(({ name }, index) => [name, nodes[index]]));
    for (const node of nodes) root.attach(node);
    for (const [index, { parent }] of joints.entries()) if (parent) byName.get(parent).attach(nodes[index]);
    // Without a known pivot, a part turns about its middle, which is right for rollers and wheels.
    return joints.map((joint, index) => ({ ...joint, pivot: joint.pivot ?? middles[index] }));
}

// Changes which part of a robot folder sits on which. `joints` has the same parts, in the same order.
export function arrangeParts(robot, joints) {
    for (const part of robot.parts.values()) placePart(part, 0);
    robot.root.updateMatrixWorld();
    setParts(robot, attachNodes(robot.root, joints, robot.nodes, robot.middles), robot.nodes);
}

function middleOf(node) {
    const box = new Box3().setFromObject(node);
    return box.isEmpty() ? [0, 0, 0] : box.getCenter(new Vector3()).toArray();
}

// `nodes` are what the joints move, in the same order. In what this returns, `parts` maps joint names to what placePart
// needs, `meshes` keeps each mesh's own material, `box` is the space the model needs, including its joints' travel,
// `sections` is for posedCorners, and `version` grows when the joints change.
function createRobot(root, joints, nodes) {
    const meshes = [];
    root.traverse((object) => {
        const { material } = object;
        if (!material) return;
        if (material.metalness > MAX_METALNESS) material.metalness = MAX_METALNESS;
        meshes.push({ mesh: object, material });
    });
    const robot = { root, meshes, resources: collectResources(root), version: 0 };
    setParts(robot, joints, nodes);
    return robot;
}

function setParts(robot, joints, nodes) {
    robot.root.updateMatrixWorld(true);
    const parts = new Map(joints.map((joint, index) => {
        const node = nodes[index];
        const fromParent = node.parent.matrixWorld.clone().invert();
        return [joint.name, { node, joint, fromParent, rest: node.matrixWorld.clone(), leader: null, stages: [] }];
    }));
    for (const part of parts.values()) {
        part.node.matrixAutoUpdate = false;
        if (!part.joint.isStage) continue;
        part.leader = parts.get(part.joint.parent);
        part.leader.stages.push(part);
    }
    Object.assign(robot, { joints, parts });
    robot.box = measure(robot);
    robot.sections = findSections(robot);
    robot.version += 1;
}

// A stage moves as the part that it slides out with, which can be a stage too.
const leaderOf = (part) => (part.leader ? leaderOf(part.leader) : part);

// The space the model takes up now. Box3 alone would miss that a joint attached to a moved part moved too.
export function boxOf(root) {
    root.updateMatrixWorld();
    return new Box3().setFromObject(root);
}

// The space the model takes up at rest and at its joints' limits, so moving parts stay in view.
function measure({ root, parts }) {
    const rest = boxOf(root);
    const farthest = rest.isEmpty() ? 0 : rest.getSize(new Vector3()).length();
    const box = rest.clone();
    for (const end of [0, 1]) {
        for (const part of parts.values()) {
            const { motion: kind, limits } = part.joint;
            const value = limits?.[end] ?? 0;
            // Some limits are only a very large number. Do not zoom out that far.
            placePart(part, kind === "linear" ? Math.max(-farthest, Math.min(farthest, value)) : value);
        }
        box.union(boxOf(root));
    }
    for (const part of parts.values()) placePart(part, 0);
    root.updateMatrixWorld();
    return box;
}

// What each joint moves by itself, and what never moves: the corners of a box around it, with every joint
// at rest. `outer` is the joint it is attached to.
function findSections({ root, parts }) {
    const byNode = new Map([...parts.values()].map((part) => [part.node, { part, outer: null, box: new Box3() }]));
    const fixed = { part: null, outer: null, box: new Box3() };
    const own = new Box3();
    const visit = (object, outer) => {
        const section = byNode.get(object) ?? outer;
        if (section !== outer) section.outer = outer;
        // measure() has already worked these boxes out, as Box3.setFromObject does.
        const box = object.boundingBox ?? object.geometry?.boundingBox;
        if (box) section.box.union(own.copy(box).applyMatrix4(object.matrixWorld));
        for (const child of object.children) visit(child, section);
    };
    visit(root, fixed);
    return [fixed, ...byNode.values()].map((section) => {
        const { min, max } = section.box;
        section.corners = section.box.isEmpty() ? []
            : [min.x, max.x].flatMap((x) => [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new Vector3(x, y, z))));
        return section;
    });
}

// Points around the model with its joints at `values` (joint name to value), without moving it. With
// thousands of parts this is far faster than boxOf, which looks at each of them.
export function posedCorners({ sections }, values) {
    const moved = ({ part, outer }) => {
        if (!part) return new Matrix4();
        const own = movePart(new Matrix4(), part, values.get(leaderOf(part).joint.name) ?? 0);
        return own.premultiply(moved(outer));
    };
    return sections.flatMap((section) => {
        const matrix = moved(section);
        return section.corners.map((corner) => corner.clone().applyMatrix4(matrix));
    });
}

const motion = new Matrix4();
const vector = new Vector3();

// Only sliding is passed on to the stages. They turn with their parent anyway.
function movePart(matrix, part, value) {
    const { joint } = leaderOf(part);
    return part.leader && joint.motion !== "linear" ? matrix.identity() : moveJoint(matrix, joint, value);
}

// Sets a matrix to what a joint does at a value, in the model's coordinates.
function moveJoint(matrix, joint, value) {
    if (!joint.motion) return matrix.identity(); // there is no joint in the CAD, and nobody chose how it moves
    vector.fromArray(joint.axis);
    if (joint.motion === "linear") return matrix.makeTranslation(vector.multiplyScalar(value));
    matrix.makeRotationAxis(vector, value);
    const [x, y, z] = joint.pivot;
    vector.set(x, y, z).applyMatrix4(matrix);
    return matrix.setPosition(x - vector.x, y - vector.y, z - vector.z);
}

// Sets how a part moves that has no joint in the CAD. `axis` is a vector.
export function setMotion(part, chosen) {
    part.joint = { ...part.joint, ...chosen };
}

// Moves a part to a joint value in meters or radians. Zero is the part as exported.
// The axis and pivot are in the model's coordinates with every joint at rest, so the motion goes
// between the part's and its parent's rest positions. Attached parts then follow by themselves. Stages also slide.
export function placePart(part, value) {
    const { node, fromParent, rest, stages } = part;
    node.matrix.multiplyMatrices(fromParent, movePart(motion, part, value)).multiply(rest);
    node.matrixWorldNeedsUpdate = true;
    for (const stage of stages) placePart(stage, value);
}

export function disposeRobot({ resources }) {
    for (const item of resources) {
        item.dispose();
        if (item.isTexture) item.source.data?.close?.(); // frees an ImageBitmap
    }
}
