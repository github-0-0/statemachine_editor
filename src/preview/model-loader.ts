// Reads the .glb files of a robot model and moves its parts. Works without WebGL.
import {
    Box3, Group, LoadingManager, MathUtils, Matrix4, Quaternion, Vector3,
    type InstancedMesh, type Mesh, type MeshStandardMaterial, type Object3D, type SkinnedMesh, type Texture,
} from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/GLTFLoader.js";
import type { Motion, Unchecked, Vector } from "../core/types.ts";
import { readJson } from "../core/validate.ts";
import { findContinuousElevators } from "./continuous.ts";
import { findLinkages } from "./linkages.ts";
import type { FilesByName } from "./robot-files.ts";
import { BODY, partFile, type Placement, type RobotFolder } from "./robot-folder.ts";
import type { ColoredMesh, Disposable3D, Linkage, Loop, Part, Robot, RobotJoint, Section } from "./types.ts";

export type FolderRobot = Robot & Required<Pick<Robot, "nodes" | "middles">>;

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const HEADER_SIZE = 20; // the file header and the first chunk's
const COMPRESSED = ["KHR_draco_mesh_compression", "EXT_meshopt_compression", "KHR_meshopt_compression", "KHR_texture_basisu"];
// There are no surroundings to reflect, so fully metal parts would look black.
const MAX_METALNESS = 0.3;

const asList = (value: unknown): Unchecked[] => (Array.isArray(value) ? value : []);

function check(ok: unknown, problem: string) {
    if (!ok) throw new Error(problem);
}

function readContents(glb: ArrayBuffer) {
    const view = new DataView(glb);
    const word = (index: number) => view.getUint32(index * 4, true);
    check(glb.byteLength >= HEADER_SIZE && word(0) === GLB_MAGIC && word(4) === JSON_CHUNK, "It is not a .glb file.");
    check(word(1) === 2, "It is not a glTF 2.0 file.");
    check(word(2) <= glb.byteLength && HEADER_SIZE + word(3) <= glb.byteLength, "The file is incomplete.");
    return readJson(new TextDecoder().decode(new Uint8Array(glb, HEADER_SIZE, word(3)))) ?? {};
}

// Loading must never fetch anything, so everything has to be inside the file.
function checkSelfContained({ buffers, images, extensionsUsed, extensionsRequired }: Unchecked) {
    for (const [index, buffer] of asList(buffers).entries()) {
        check(isInside(buffer?.uri) || (index === 0 && buffer?.uri === undefined), "It needs other files. Export it as one .glb with everything inside.");
    }
    for (const image of asList(images)) {
        check(image?.uri === undefined || isInside(image.uri), "It needs other files. Export it as one .glb with everything inside.");
    }
    const compressed = [...asList(extensionsUsed), ...asList(extensionsRequired)].find((name) => COMPRESSED.includes(name));
    check(!compressed, `It is compressed (${compressed}). Export it without compression.`);
}

const isInside = (uri: unknown) => typeof uri === "string" && /^data:/i.test(uri);

// Indexes of the nodes in the scene that is displayed.
function displayedNodes({ nodes, scenes, scene = 0 }: Unchecked) {
    check(asList(scenes)[scene], "It has no scene to show.");
    const found = new Set<number>();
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
function findNode({ nodes }: Unchecked, displayed: readonly number[], { name, node }: RobotJoint) {
    const matches = displayed.filter((index) => asList(nodes)[index]?.name === node);
    check(matches.length > 0, `Joint "${name}": it has no part named "${node}".`);
    check(matches.length === 1, `Joint "${name}": it has ${matches.length} parts named "${node}".`);
    return matches[0];
}

function parse(glb: ArrayBuffer) {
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

function collectResources(root: Object3D) {
    const resources = new Set<Disposable3D>();
    root.traverse((object) => {
        const { geometry, material, skeleton, isInstancedMesh } = object as Partial<SkinnedMesh & InstancedMesh>;
        for (const item of [geometry, material as MeshStandardMaterial | undefined, skeleton]) if (item) resources.add(item);
        if (isInstancedMesh) resources.add(object as InstancedMesh);
        for (const value of Object.values(material ?? {})) if (value?.isTexture) resources.add(value);
    });
    return resources;
}

async function readGlb(glb: ArrayBuffer) {
    const contents = readContents(glb);
    checkSelfContained(contents);
    return { contents, displayed: displayedNodes(contents) };
}

// Reads one .glb for the joints from parseRobotModel, or throws. The joints name parts in it.
export async function loadRobot(glb: ArrayBuffer, joints: readonly RobotJoint[]) {
    const { contents, displayed } = await readGlb(glb);
    const indexes = joints.map((joint) => findNode(contents, displayed, joint));
    const { scene: root, parser } = await parse(glb);
    const nodes: Object3D[] = await Promise.all(indexes.map((index) => parser.getDependency("node", index)));
    return createRobot(root, joints, nodes);
}

// What rotations and positions in robot coordinates do, one after the other.
function matrixOf({ turns, position }: Placement) {
    const rotation = new Quaternion();
    for (const { axis, degrees } of turns) {
        rotation.premultiply(new Quaternion().setFromAxisAngle(new Vector3(Number(axis === "x"), Number(axis === "y"), Number(axis === "z")), MathUtils.degToRad(degrees)));
    }
    return new Matrix4().compose(new Vector3(...position), rotation, new Vector3(1, 1, 1));
}

// Reads the .glb files of a robot folder, by name, with what parseRobotFolder says about them, or throws. Each moving
// part has a file of its own, and all of them are drawn where they are in the CAD. arrangeParts() can change the joints.
export async function loadRobotFolder(files: FilesByName, { body, joints, loops = [] }: Pick<RobotFolder, "body" | "joints"> & Partial<Pick<RobotFolder, "loops">>): Promise<FolderRobot> {
    const names = [BODY, ...joints.map((_, index) => partFile(index))];
    const [fixed, ...nodes] = await Promise.all(names.map(async (name) => {
        try {
            check(files[name], "The file is missing.");
            await readGlb(files[name]);
            return (await parse(files[name])).scene;
        } catch (error) {
            throw new Error(`${name}: ${(error as Error).message}`);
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
    return Object.assign(createRobot(root, attachNodes(root, joints, nodes, middles), nodes, loops), { nodes, middles });
}

// Attaches the parts of a robot folder to each other as the joints say, with every part at rest.
function attachNodes(root: Object3D, joints: readonly RobotJoint[], nodes: readonly Object3D[], middles: readonly Vector[]) {
    const byName = new Map(joints.map(({ name }, index) => [name, nodes[index]]));
    for (const node of nodes) root.attach(node);
    for (const [index, { parent }] of joints.entries()) if (parent) byName.get(parent)!.attach(nodes[index]);
    // Without a known pivot, a part turns about its middle, which is right for rollers and wheels.
    return joints.map((joint, index) => ({ ...joint, pivot: joint.pivot ?? middles[index] }));
}

// Changes which part of a robot folder sits on which. `joints` has the same parts, in the same order.
export function arrangeParts(robot: FolderRobot, joints: readonly RobotJoint[]) {
    const { parent } = robot.root;
    robot.root.removeFromParent(); // it can stand anywhere on the field, but its parts are measured from its own origin
    for (const part of robot.parts.values()) placePart(part, 0);
    robot.root.updateMatrixWorld();
    setParts(robot, attachNodes(robot.root, joints, robot.nodes, robot.middles), robot.nodes);
    parent?.add(robot.root);
}

function middleOf(node: Object3D): Vector {
    const box = new Box3().setFromObject(node);
    return box.isEmpty() ? [0, 0, 0] : box.getCenter(new Vector3()).toArray();
}

// `nodes` are what the joints move, in the same order.
function createRobot(root: Group, joints: readonly RobotJoint[], nodes: readonly Object3D[], loops: readonly Loop[] = []) {
    const meshes: ColoredMesh[] = [];
    root.traverse((object) => {
        const mesh = object as Mesh;
        const material = mesh.material as MeshStandardMaterial | undefined; // the loader gives each mesh one
        if (!material) return;
        if (material.metalness > MAX_METALNESS) material.metalness = MAX_METALNESS;
        meshes.push({ mesh, material });
    });
    const robot = { root, meshes, resources: collectResources(root), loops, version: 0 } as unknown as Robot; // setParts() adds the rest
    setParts(robot, joints, nodes);
    return robot;
}

function setParts(robot: Robot, joints: readonly RobotJoint[], nodes: readonly Object3D[]) {
    robot.root.updateMatrixWorld(true);
    const parts = new Map<string, Part>(joints.map((joint, index) => {
        const node = nodes[index];
        const fromParent = node.parent!.matrixWorld.clone().invert();
        return [joint.name, { node, joint, fromParent, rest: node.matrixWorld.clone(), leader: null, ratio: 1, followers: [], linkage: null }];
    }));
    for (const { node } of parts.values()) node.matrixAutoUpdate = false;
    robot.linkages = connectParts(parts, robot.loops);
    Object.assign(robot, { joints: [...parts.values()].map(({ joint }) => joint), parts });
    robot.box = measure(robot);
    robot.sections = findSections(robot);
    robot.version += 1;
}

// Finds what moves together, and tells the parts.
function connectParts(parts: ReadonlyMap<string, Part>, loops: readonly Loop[]): Linkage[] {
    for (const part of parts.values()) {
        const { isStage, parent, follows } = part.joint;
        if (!isStage && !follows) continue;
        part.leader = parts.get(isStage ? parent! : follows!.name)!;
        part.ratio = isStage ? 1 : follows!.ratio;
        part.leader.followers.push(part);
    }
    const linkages = findLinkages(parts, loops, (name, values) => displacementOf(name, values, parts));
    joinParts(linkages);
    const elevators = findContinuousElevators(parts); // of the parts that are in no linkage
    joinParts(elevators);
    return [...linkages, ...elevators];
}

// The joints as they are once the model is loaded, with what they are linked with, but without its files.
export function connectJoints(joints: readonly RobotJoint[], loops: readonly Loop[]): RobotJoint[] {
    const parts = new Map(joints.map((joint): [string, Part] =>
        [joint.name, { node: new Group(), joint, fromParent: new Matrix4(), rest: new Matrix4(), leader: null, ratio: 1, followers: [], linkage: null }]));
    // Without its file, the middle of a part is not known. Where that matters, the export says so.
    for (const part of parts.values()) if (!part.joint.pivot) part.joint = { ...part.joint, pivot: [0, 0, 0] };
    connectParts(parts, loops);
    return joints.map(({ name, pivot }) => ({ ...parts.get(name)!.joint, pivot }));
}

// Tells the parts what they move with.
function joinParts(linkages: readonly Linkage[]) {
    for (const linkage of linkages) {
        for (const [name, part] of linkage.parts) {
            part.linkage = linkage;
            const linkedWith = [...linkage.parts.keys()].filter((other) => other !== name);
            part.joint = { ...part.joint, limits: linkage.limitsOf(name), linkedWith, lifts: linkage.liftedBy?.(name) };
        }
    }
}

// A stage uses the joint of the part that it slides out with, which can be a stage too.
const jointFor = (part: Part): RobotJoint => (part.joint.isStage ? jointFor(part.leader!) : part.joint);

// Where a part is when the joints are at `values`. Only parts without a leader have one there.
const valueOf = (part: Part, values: ReadonlyMap<string, number>): number =>
    (part.leader ? valueOf(part.leader, values) * part.ratio : values.get(part.joint.name) ?? 0);

// How far a part of a robot folder is from its rest position, or the frame if there is no name.
function displacementOf(name: string | null, values: ReadonlyMap<string, number>, parts: ReadonlyMap<string, Part>): Matrix4 {
    const part = parts.get(name!);
    if (!part) return new Matrix4();
    return movePart(new Matrix4(), part, valueOf(part, values)).premultiply(displacementOf(part.joint.parent ?? null, values, parts));
}

// Adds where the other parts of the linkages are.
function withLinkages(linkages: Robot["linkages"], values: ReadonlyMap<string, number>) {
    const all = new Map(values);
    for (const { parts, pose } of linkages) {
        const driver = [...parts.keys()].find((name) => values.has(name));
        if (driver) for (const [name, value] of pose(driver, values.get(driver)!)) all.set(name, value);
    }
    return all;
}

// The space the model takes up now. Box3 alone would miss that a joint attached to a moved part moved too.
export function boxOf(root: Object3D) {
    root.updateMatrixWorld();
    return new Box3().setFromObject(root);
}

// The space the model takes up at rest and at its joints' limits, so moving parts stay in view.
function measure({ root, parts }: Robot) {
    const rest = boxOf(root);
    const farthest = rest.isEmpty() ? 0 : rest.getSize(new Vector3()).length();
    const box = rest.clone();
    for (const end of [0, 1] as const) {
        for (const part of parts.values()) {
            if (part.leader) continue; // placed with its leader
            const { motion: kind, limits } = part.joint;
            const value = limits?.[end] ?? 0;
            // Some limits are open, or only a very large number. Do not zoom out that far.
            if (kind === "linear") placePart(part, Math.max(-farthest, Math.min(farthest, value)));
            else placePart(part, Number.isFinite(value) ? value : 0);
        }
        box.union(boxOf(root));
    }
    for (const part of parts.values()) placePart(part, 0);
    root.updateMatrixWorld();
    return box;
}

// What each joint moves by itself, and what never moves.
function findSections({ root, parts }: Robot): Section[] {
    const createSection = (part: Part | null): Section => ({ part, outer: null, box: new Box3(), corners: [] });
    const byNode = new Map([...parts.values()].map((part) => [part.node, createSection(part)]));
    const fixed = createSection(null);
    const own = new Box3();
    const visit = (object: Object3D, outer: Section) => {
        const section = byNode.get(object) ?? outer;
        if (section !== outer) section.outer = outer;
        // measure() has already worked these boxes out, as Box3.setFromObject does.
        const { boundingBox, geometry } = object as Partial<SkinnedMesh>;
        const box = boundingBox ?? geometry?.boundingBox;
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
export function posedCorners({ sections, linkages }: Robot, driven: ReadonlyMap<string, number>) {
    const values = withLinkages(linkages, driven);
    const moved = ({ part, outer }: Section): Matrix4 => {
        if (!part) return new Matrix4();
        const own = movePart(new Matrix4(), part, valueOf(part, values));
        return own.premultiply(moved(outer!));
    };
    return sections.flatMap((section) => {
        const matrix = moved(section);
        return section.corners.map((corner) => corner.clone().applyMatrix4(matrix));
    });
}

// How far a part is from its rest position while the joints are at `values`, or the frame if the model has no such part.
export function motionOf({ parts, linkages }: Robot, name: string | null, values: ReadonlyMap<string, number>): Matrix4 {
    return displacementOf(name, withLinkages(linkages, values), parts);
}

const motion = new Matrix4();
const vector = new Vector3();

// Only sliding is passed on to the stages. They turn with their parent anyway.
function movePart(matrix: Matrix4, part: Part, value: number) {
    const joint = jointFor(part);
    return part.joint.isStage && joint.motion !== "linear" ? matrix.identity() : moveJoint(matrix, joint, value);
}

// Sets a matrix to what a joint does at a value, in the model's coordinates.
function moveJoint(matrix: Matrix4, joint: RobotJoint, value: number) {
    if (!joint.motion) return matrix.identity(); // there is no joint in the CAD, and nobody chose how it moves
    vector.fromArray(joint.axis!);
    if (joint.motion === "linear") return matrix.makeTranslation(vector.multiplyScalar(value));
    matrix.makeRotationAxis(vector, value);
    const [x, y, z] = joint.pivot!;
    vector.set(x, y, z).applyMatrix4(matrix);
    return matrix.setPosition(x - vector.x, y - vector.y, z - vector.z);
}

// Sets how a part moves that has no joint in the CAD.
export function setMotion(part: Part, chosen: { motion: Motion; axis: Vector }) {
    part.joint = { ...part.joint, ...chosen };
}

// Moves a part to a joint value in meters or radians. Zero is the part as exported.
// The axis and pivot are in the model's coordinates with every joint at rest, so the motion goes
// between the part's and its parent's rest positions. Attached parts then come along by themselves, and followers move too.
function placeAlone(part: Part, value: number) {
    const { node, fromParent, rest, followers } = part;
    node.matrix.multiplyMatrices(fromParent, movePart(motion, part, value)).multiply(rest);
    node.matrixWorldNeedsUpdate = true;
    for (const follower of followers) placeAlone(follower, value * follower.ratio);
}

// The same, together with the other parts of its linkage. `parts` are those of the robot.
export function placePart(part: Part, value: number) {
    if (!part.linkage) return placeAlone(part, value);
    for (const [name, own] of part.linkage.pose(part.joint.name, value)) placeAlone(part.linkage.parts.get(name)!, own);
}

export function disposeRobot({ resources }: Robot) {
    for (const item of resources) {
        item.dispose();
        const texture = item as Texture;
        if (texture.isTexture) (texture.source.data as Partial<ImageBitmap> | null)?.close?.();
    }
}
