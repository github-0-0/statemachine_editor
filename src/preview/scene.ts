// The 3D view. Loaded only when a preview is first shown, because Three.js is large.
import * as THREE from "../../vendor/three/three.module.js";
import { OrbitControls } from "../../vendor/three/OrbitControls.js";
import type { RobotSize } from "../core/robot-paths.ts";
import type { AxisName, Motion, Vector } from "../core/types.ts";
import type { IntakeDescription, PartMotion } from "../simulation/robot-description.ts";
import { cornersOf, createField, type ShownField } from "./field.ts";
import { createIntakeMarker } from "./intake-marker.ts";
import { createLiveWorld, type ShownWorld } from "./live-world.ts";
import { motionOf, placePart, posedCorners, setMotion } from "./model-loader.ts";
import { cornersAtRest, describeParts, meshesOf, motionData, partOf, type Carried, type Driver } from "./physical-robot.ts";
import { createPlayback, type Moment } from "./playback.ts";
import { MAX_SPIN } from "./pose.ts";
import { roundPartOf, type RoundPart } from "./round-part.ts";
import type { Part, Robot, ShownJoint } from "./types.ts";

// What moves for one subsystem.
interface MovingJoint {
    readonly motion: Motion;
    value: number | null; // where it is, or null before its first pose
    target: number; // where it goes
    speed: number;
    // Of a robot model:
    readonly part?: Part;
    readonly colored?: Part; // the one that the subsystem is linked to
    // Of the placeholder:
    readonly moving?: THREE.Object3D;
    readonly axis?: THREE.Vector3;
    x?: number;
}
interface Label {
    readonly sprite: THREE.Sprite;
    readonly y: number;
    readonly ratio: number;
}
// What the view shows. `focusId` is a subsystem, or the name of a part.
interface Shown {
    readonly list: readonly ShownJoint[];
    readonly focusId: string | null;
    readonly robot: Robot | null; // null for the placeholder
    readonly isWide: boolean; // shows all of the placeholder, also if one subsystem is in focus
    readonly field: ShownField | null; // null shows only the robot
    readonly world: ShownWorld | null; // the field simulation, instead of `field`
    readonly intake: IntakeDescription | null;
}
// A roller that the user clicked, as the robot is at rest.
export interface PickedRoller extends RoundPart {
    readonly part: string | null; // null for the frame
}
export type PreviewScene = ReturnType<typeof createScene>;

const SPACING = 1.5;       // meters between subsystems on the placeholder robot
const BASE_HEIGHT = 0.3;
const LABEL_HEIGHT = 0.17;
const MIN_LABEL_PIXELS = 15;
const NEAR = 0.05;
const FAR = 200;
const VIEW_DIRECTION = new THREE.Vector3(0.32, 0.2, 1); // from the model to the camera
const FIELD_DIRECTION = new THREE.Vector3(0, 0.8, 1); // the blue alliance is on the left, as on the Paths tab
const ROBOT_ON_FIELD_DIRECTION = new THREE.Vector3(0.32, 0.6, 1);
const SURROUNDINGS = 2.2;  // how much farther away the camera is from a robot on the field, to show what is around it
const DRIVER = { height: 1.75, behind: 0.7, ahead: 5 }; // meters: the eyes, and what they look at
const FARTHEST = 100;      // meters from which the whole field is certainly in view
const REFIT_MARGIN = 1.1;
const SPARE = 0.01;        // how much narrower the view may get before the camera moves back
const MAX_GAP = 1e6;       // meters or radians; a joint jumps over more, which would take minutes or overflow
const SAME_SIZE = 0.001;   // meters
const FOCUS_LAYER = 1;     // has only the lights and the colored part
const AXES: Record<AxisName, THREE.Vector3> = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const COLORS = { base: 0x4b5563, frame: 0x9ca3af, moving: 0xec320d, dim: 0x8b8f98 };

// Only the placeholder's axes and those that a user chose have names. The others are vectors.
const namedAxis = (axis: AxisName | Vector) => AXES[axis as AxisName] as THREE.Vector3 | undefined;

// `report` tells the user about a problem.
export function createScene(canvas: HTMLCanvasElement, report: (problem: string) => void) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, NEAR, FAR);
    const controls = new OrbitControls(camera, canvas);
    const stillness = matchMedia("(prefers-reduced-motion: reduce)");
    controls.addEventListener("change", () => start());
    const aimedAt = new THREE.Vector3(); // what the camera looks at if the user did not move the view
    const panned = new Map<string, THREE.Vector3>(); // how far the user moved each kind of view from there
    let isChangedByUser = false; // whether the user turned, moved or zoomed this view
    controls.addEventListener("end", () => {
        isChangedByUser = true;
        panned.set(kindOfView(), controls.target.clone().sub(aimedAt));
    });
    canvas.addEventListener("dblclick", () => {
        panned.delete(kindOfView());
        cameraKey = "";
        show({ ...shown, zoom: controls.enableZoom });
    });

    const sky = new THREE.HemisphereLight(0xffffff, 0x555566, 2.2);
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(3, 6, 5);
    for (const light of [sky, sun]) {
        light.layers.enable(FOCUS_LAYER);
        scene.add(light);
    }

    const standing = new THREE.Group(); // holds the robot or the placeholder, and puts it on the field
    scene.add(standing);
    const field = createField(scene, standing, () => start(), report);
    const marker = createIntakeMarker(standing);
    const live = createLiveWorld(scene, standing, () => start(), report);
    const playback = createPlayback();

    let model = new THREE.Group();
    let joints = new Map<string, MovingJoint>(); // by the subsystem's ID
    let hasFocus = false; // whether a part of the robot model is colored
    let tinted: THREE.Material[] = []; // copies of the robot model's materials
    let labels: Label[] = [];
    let modelKey = "";
    let cameraKey = "";
    let aimed = { aspect: 0, widest: 1 }; // the view's shape when the camera was aimed; above `widest`, only its height matters
    let poseKey = "";
    let widened: THREE.Box3 | null = null; // the box in view when a pose does not fit the usual view
    let frame: number | null = null;
    let last = 0;

    const mesh = (geometry: THREE.BufferGeometry, color: number, parent: THREE.Object3D, position: Vector = [0, 0, 0]) => {
        const result = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15 }));
        result.position.set(...position);
        parent.add(result);
        return result;
    };

    function label(text: string, parent: THREE.Object3D, y: number) {
        const picture = document.createElement("canvas");
        const context = picture.getContext("2d")!;
        const font = "600 44px Montserrat, sans-serif";
        context.font = font;
        picture.width = Math.ceil(context.measureText(text).width) + 40;
        picture.height = 72;
        context.font = font;
        context.fillStyle = "rgba(17, 24, 39, 0.78)";
        context.beginPath();
        context.roundRect(0, 0, picture.width, picture.height, 30);
        context.fill();
        context.fillStyle = "#fff";
        context.textBaseline = "middle";
        context.fillText(text, 20, 38);
        const map = new THREE.CanvasTexture(picture);
        map.colorSpace = THREE.SRGBColorSpace;
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false }));
        sprite.position.y = y;
        parent.add(sprite);
        labels.push({ sprite, y, ratio: picture.width / picture.height });
    }

    // Placeholder parts, used when no robot model is loaded.
    function buildJoint({ name, shape, pose }: ShownJoint, station: THREE.Object3D, color: number): MovingJoint {
        const axis = namedAxis(pose.axis)!;
        const mount = new THREE.Group();
        const moving = new THREE.Group();
        station.add(mount);
        mount.add(moving);
        if (shape === "slide") {
            const upright = pose.axis === "y";
            mount.position.y = BASE_HEIGHT + (upright ? 0.12 : 0.35);
            const rail = mesh(new THREE.BoxGeometry(0.08, 2.4, 0.08), COLORS.frame, mount);
            rail.quaternion.setFromUnitVectors(AXES.y, axis);
            rail.position.copy(axis).multiplyScalar(upright ? 1.08 : 0.75);
            mesh(new THREE.BoxGeometry(0.46, 0.18, 0.34), color, moving);
        } else {
            mount.position.y = BASE_HEIGHT + 0.75;
            mesh(new THREE.BoxGeometry(0.12, 0.75, 0.12), COLORS.frame, station, [0, BASE_HEIGHT + 0.375, -0.16]);
            const hub = shape === "wheel" ? 0.34 : 0.1;
            const wheel = mesh(new THREE.CylinderGeometry(hub, hub, 0.18, 40), color, moving);
            wheel.quaternion.setFromUnitVectors(AXES.y, axis);
            // The arm, or a stripe that makes the wheel's turning visible.
            const along = pose.axis === "x" ? AXES.z : AXES.x;
            const length = shape === "wheel" ? hub * 1.9 : 0.7;
            const size = shape === "wheel" ? 0.05 : 0.11;
            const bar = mesh(new THREE.BoxGeometry(length, size, shape === "wheel" ? 0.2 : size), shape === "wheel" ? 0xffffff : color, moving);
            bar.quaternion.setFromUnitVectors(AXES.x, along);
            if (shape === "arm") bar.position.copy(along).multiplyScalar(length / 2);
        }
        label(name, station, BASE_HEIGHT - 0.42);
        return { moving, axis, motion: pose.motion, value: null, target: 0, speed: 0 };
    }

    // Shows which parts a joint moves, or gives every part its own material back.
    // Parts can share a material, so only copies are changed.
    // `focus` is a part, and `parts` are the ones that are not colored just because they are attached to it.
    function tint({ meshes }: Robot, focus: Part | null | undefined, parts: readonly (Part | undefined)[] = []) {
        hasFocus = Boolean(focus);
        for (const { mesh: object, material } of meshes) {
            object.material = material;
            object.layers.disable(FOCUS_LAYER);
        }
        for (const material of tinted) material.dispose();
        tinted = [];
        if (!focus) return;
        const owners = new Map<THREE.Object3D | null, Part>(parts.filter((part) => part !== undefined).map((part) => [part.node, part]));
        const copies = { focused: new Map<THREE.Material, THREE.Material>(), others: new Map<THREE.Material, THREE.Material>() };
        for (const { mesh: object, material } of meshes) {
            let part: THREE.Object3D | null = object;
            while (part && !owners.has(part)) part = part.parent;
            const isFocused = owners.get(part) === focus;
            if (isFocused) object.layers.enable(FOCUS_LAYER);
            const made = isFocused ? copies.focused : copies.others;
            if (!made.has(material)) {
                const copy = material.clone() as Partial<THREE.MeshStandardMaterial> & THREE.Material;
                Object.assign(copy, { map: null, emissiveMap: null, vertexColors: false });
                copy.color?.setHex(isFocused ? COLORS.moving : COLORS.dim);
                copy.emissive?.setHex(0);
                made.set(material, copy);
                tinted.push(copy);
            }
            object.material = made.get(material)!;
        }
    }

    function buildRobot(robot: Robot, list: readonly ShownJoint[], focusId: string | null) {
        standing.add(robot.root);
        for (const part of robot.parts.values()) placePart(part, 0);
        for (const { id, joint, part: linkedTo, pose } of list) {
            if (!joint) continue;
            const part = robot.parts.get(joint)!;
            setMotion(part, { motion: pose.motion, axis: namedAxis(pose.axis)?.toArray() ?? pose.axis as Vector });
            joints.set(id, { part, colored: robot.parts.get(linkedTo ?? joint)!, motion: pose.motion, value: null, target: 0, speed: 0 });
        }
        const linked = joints.get(focusId!)?.colored;
        tint(robot, linked ?? robot.parts.get(focusId!), linked ? [...joints.values()].map(({ colored }) => colored) : [...robot.parts.values()]);
    }

    function buildPlaceholder(list: readonly ShownJoint[], focusId: string | null) {
        const width = Math.max(1, list.length) * SPACING;
        mesh(new THREE.BoxGeometry(width, 0.16, 0.9), COLORS.base, model, [0, BASE_HEIGHT - 0.08, 0]);
        list.forEach((item, index) => {
            const station = new THREE.Group();
            station.position.x = (index - (list.length - 1) / 2) * SPACING;
            model.add(station);
            const joint = buildJoint(item, station, focusId && focusId !== item.id ? COLORS.dim : COLORS.moving);
            joint.x = station.position.x;
            joints.set(item.id, joint);
        });
    }

    // On the field, the placeholder would be larger than a robot, so a box with bumpers stands for it.
    function buildBox({ length, width, offsetX, offsetY }: RobotSize) {
        const middle = [offsetX, -offsetY] as const;
        mesh(new THREE.BoxGeometry(length, 0.13, width), COLORS.moving, model, [middle[0], 0.12, middle[1]]);
        mesh(new THREE.BoxGeometry(length * 0.8, 0.3, width * 0.8), COLORS.frame, model, [middle[0], 0.25, middle[1]]);
    }

    function build({ list, focusId, robot, field: shownField, world }: Shown, oldRobot: Robot | null) {
        if (oldRobot && oldRobot !== robot) {
            tint(oldRobot, null);
            standing.remove(oldRobot.root);
        }
        model.traverse((object) => {
            const { geometry, material } = object as Partial<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>;
            geometry?.dispose();
            material?.map?.dispose();
            material?.dispose();
        });
        standing.remove(model);
        model = new THREE.Group();
        standing.add(model);
        const previous = joints;
        joints = new Map();
        labels = [];
        if (robot) buildRobot(robot, list, focusId);
        else if (world ?? shownField) buildBox((world ?? shownField)!.size);
        else buildPlaceholder(list, focusId);
        for (const [id, joint] of joints) {
            const old = previous.get(id);
            if (old?.motion === joint.motion) Object.assign(joint, { value: old.value, speed: old.speed });
        }
    }

    // Joints can carry parts out of the usual view, which shows a sphere around the model's box. Returns
    // the box to show instead, or null while the usual view is enough. Refitting loses the user's zoom, so
    // parts that are only just outside may stay there if they can be seen, and `current` is kept while it serves.
    function reach(robot: Robot, targets: ReadonlyMap<string, number>, direction: THREE.Vector3, current: THREE.Box3 | null) {
        const corners = posedCorners(robot, targets);
        const shows = (box: THREE.Box3) => {
            const { center, size, distance } = framing(box);
            const farthest = Math.max(...corners.map((corner) => corner.distanceTo(center)));
            if (farthest <= size * 1.0001 || !(farthest < Infinity)) return true;
            return farthest <= size * REFIT_MARGIN && isVisible(corners, center, distance, direction);
        };
        if (shows(robot.box)) return null;
        const needed = new THREE.Box3().setFromPoints(corners).union(robot.box);
        if (current && shows(current) && framing(current).size <= framing(needed).size * REFIT_MARGIN) return current;
        return needed;
    }

    // Whether points are in view for a camera at that distance and direction from `center`.
    function isVisible(points: readonly THREE.Vector3[], center: THREE.Vector3, distance: number, direction: THREE.Vector3) {
        const viewer = new THREE.PerspectiveCamera(camera.fov, camera.aspect, distance / 100, distance * 100);
        viewer.position.copy(direction).setLength(distance).add(center);
        viewer.lookAt(center);
        viewer.updateMatrixWorld();
        return points.every((point) => {
            const { x, y } = point.clone().project(viewer);
            return Math.abs(x) <= 1 && Math.abs(y) <= 1;
        });
    }

    // The sphere around a box, and how far away the camera has to be to show all of it.
    function framing(box: THREE.Box3) {
        const { center, radius } = box.getBoundingSphere(new THREE.Sphere());
        const isEmpty = !(radius > 0 && radius < Infinity);
        if (isEmpty) center.set(0, 0, 0);
        const size = isEmpty ? 1 : radius;
        const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect);
        return { center, size, distance: size / Math.sin(Math.atan(half)) };
    }

    // Fits any model in view, from a few centimeters to many meters.
    function aimAtRobot(box: THREE.Box3, direction: THREE.Vector3) {
        const { center, size, distance } = framing(box);
        aimed = { aspect: camera.aspect, widest: 1 };
        setDepth(size / 100, size * 1000, size / 10, size * 50);
        look(center, distance * (1 + SPARE), direction);
    }

    function setDepth(near: number, far: number, minDistance: number, maxDistance: number) {
        Object.assign(camera, { near, far });
        camera.updateProjectionMatrix();
        Object.assign(controls, { minDistance, maxDistance });
    }

    function look(target: THREE.Vector3, distance: number, direction = VIEW_DIRECTION) {
        aimedAt.copy(target);
        controls.target.copy(target).add(panned.get(kindOfView()) ?? new THREE.Vector3());
        camera.position.copy(controls.target).add(direction.clone().setLength(distance));
        controls.update();
    }

    function aimAtPlaceholder({ list, focusId, isWide }: Shown) {
        const focus = isWide ? undefined : joints.get(focusId!);
        const width = focus ? SPACING * 1.3 : Math.max(1, list.length) * SPACING + 0.4;
        const height = 3;
        const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        const distance = Math.max(height / 2 / half, width / 2 / half / camera.aspect) + 0.6;
        aimed = { aspect: camera.aspect, widest: width / height };
        setDepth(NEAR, FAR, 0, Infinity);
        look(new THREE.Vector3(focus?.x ?? 0, 1.15, 0), distance);
    }

    function aimAtField() {
        const points = shown.world ? cornersOf(shown.world.game.field.length, shown.world.game.field.width) : field.corners();
        const center = new THREE.Vector3();
        let [near, far] = [0, FARTHEST];
        while (far - near > 0.1) {
            const middle = (near + far) / 2;
            if (isVisible(points, center, middle, FIELD_DIRECTION)) far = middle;
            else near = middle;
        }
        aimed = { aspect: camera.aspect, widest: Infinity };
        setDepth(far / 100, far * 10, 1, far * 3);
        look(center, far, FIELD_DIRECTION);
    }

    // From where the drivers of the alliance stand.
    function aimAtFieldFromDriver({ game: { field: { length } }, alliance }: ShownWorld) {
        const side = alliance === "blue" ? -1 : 1;
        const { height, behind, ahead } = DRIVER;
        const eye = new THREE.Vector3(side * (length / 2 + behind), height, 0);
        const target = new THREE.Vector3(side * (length / 2 - ahead), 0, 0);
        aimed = { aspect: camera.aspect, widest: Infinity };
        setDepth(NEAR, FAR, 0.5, FAR / 2);
        look(target, eye.distanceTo(target), eye.sub(target));
    }

    function aimAtRobotOnField({ robot }: Shown) {
        const { size, distance } = framing(robot?.box ?? new THREE.Box3().setFromObject(model));
        // The box has room for all that an elevator can reach, so its middle would be above a robot at rest.
        const atRest = robot ? new THREE.Box3().setFromPoints(posedCorners(robot, new Map())) : new THREE.Box3().setFromObject(model);
        const middle = framing(atRest).center.y;
        aimed = { aspect: camera.aspect, widest: 1 };
        setDepth(size / 20, size * 100, size / 2, size * 30);
        look(standing.position.clone().setY(middle), distance * (cameraOnField() === "close" ? 1 : SURROUNDINGS), ROBOT_ON_FIELD_DIRECTION);
    }

    // Keeps names readable in a small view, on alternating rows if the whole robot is shown.
    function sizeLabels() {
        const visible = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.distanceTo(controls.target);
        const height = Math.max(LABEL_HEIGHT, (MIN_LABEL_PIXELS * visible) / canvas.clientHeight);
        labels.forEach(({ sprite, y, ratio }, index) => {
            sprite.scale.set(height * ratio, height, 1);
            sprite.position.y = y - ((shown.isWide || !shown.focusId) && height > LABEL_HEIGHT && index % 2 ? height * 1.15 : 0);
        });
    }

    function place({ part, motion, moving, axis }: MovingJoint, value: number) {
        if (part) placePart(part, value);
        else if (motion === "linear") moving!.position.copy(axis!).multiplyScalar(value);
        else moving!.quaternion.setFromAxisAngle(axis!, value);
    }

    // Draws the colored part once more, over everything, because it can be inside the robot.
    function drawFocus() {
        renderer.autoClear = false;
        renderer.clearDepth();
        camera.layers.set(FOCUS_LAYER);
        renderer.render(scene, camera);
        camera.layers.set(0);
        renderer.autoClear = true;
    }

    const cameraOnField = () => (shown.world ?? shown.field)?.camera;
    const kindOfView = () => cameraOnField() ?? (shown.robot ? "model" : "shapes");

    // Moves the camera as far as the robot moved, if it looks at it.
    function followRobot(from: THREE.Vector3) {
        if (!["robot", "close"].includes(cameraOnField()!)) return;
        const moved = standing.position.clone().sub(from);
        camera.position.add(moved);
        controls.target.add(moved);
        aimedAt.add(moved);
    }

    /* ---- The field simulation ---- */
    // Draws this soon, at the pace of the simulation.
    function showWorld(moment: Moment) {
        if (!shown.world) return;
        playback.add(moment, performance.now() / 1000);
        start();
    }

    // Returns whether there is more to draw.
    function playWorld(now: number) {
        const moment = shown.world && playback.at(now);
        if (!moment) return false;
        live.update(moment);
        for (const [id, value] of moment.positions) {
            const joint = joints.get(id);
            if (joint) Object.assign(joint, { value, target: value, speed: 0 });
        }
        return !playback.isOver(now);
    }

    function forgetWorld() {
        playback.clear();
        live.forget();
    }

    // How far a part of the robot is from its rest. `positions` says where subsystems are, by ID. The others are where the
    // view shows them.
    function matrixOf(part: string | null, positions: ReadonlyMap<string, number> = new Map()) {
        if (!shown.robot) return new THREE.Matrix4();
        const values = [...joints].map(([id, joint]) => [joint.part!.joint.name, positions.get(id) ?? joint.value ?? 0] as const);
        return motionOf(shown.robot, part, new Map(values));
    }

    /* ---- The robot for the physics engine ---- */
    // `placesOf` says where the subsystems are, by ID, while the mechanisms of the simulation are somewhere.
    function physicalRobot(size: RobotSize, drivers: readonly Driver[], placesOf: (mechanisms: Readonly<Record<string, number>>) => ReadonlyMap<string, number>) {
        const { robot } = shown;
        if (!robot) return null;
        const parts = describeParts(robot, drivers, (part, mechanisms) => matrixOf(part, placesOf(mechanisms)).clone());
        return { ...parts, meshes: meshesOf(robot, size, restOf) };
    }

    // The way of what is drawn on a part to where it is on the robot at rest.
    function restOf(part: string | null) {
        standing.updateMatrixWorld();
        return standing.matrixWorld.clone().multiply(matrixOf(part)).invert();
    }

    // How far each of these parts is from its rest on the one that carries it.
    const motionsOf = (carried: readonly Carried[], positions: ReadonlyMap<string, number>): Record<string, PartMotion> =>
        Object.fromEntries(carried.map(({ part, base }) => [part, motionData(matrixOf(base, positions).clone().invert().multiply(matrixOf(part, positions)))]));

    // The roller at this place of the window, with those on the same part that have the same shape, such as the other one of
    // a pair. Empty if what is there is not round, and null if the robot is not there.
    function pickRollers(x: number, y: number): PickedRoller[] | null {
        const { robot } = shown;
        if (!robot) return null;
        const { left, top, width, height } = canvas.getBoundingClientRect();
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(((x - left) / width) * 2 - 1, 1 - ((y - top) / height) * 2), camera);
        const meshes = robot.meshes.map(({ mesh: object }) => object);
        const hit = ray.intersectObjects(meshes, false)[0]?.object as THREE.Mesh | undefined;
        if (!hit) return null;
        const part = partOf(robot, hit);
        const roundAt = (object: THREE.Mesh) => roundPartOf(cornersAtRest(object, restOf(part)));
        const clicked = roundAt(hit);
        if (!clicked) return [];
        const countOf = ({ geometry }: THREE.Mesh) => geometry.getAttribute("position").count;
        const twins = meshes.filter((object) => object !== hit && countOf(object) === countOf(hit) && partOf(robot, object) === part).map(roundAt)
            .filter((other) => other !== null && isSameShape(other, clicked)) as RoundPart[];
        return [clicked, ...twins].map((round) => ({ ...round, part }));
    }
    const isSameShape = (a: RoundPart, b: RoundPart) => Math.abs(a.radius - b.radius) < SAME_SIZE && Math.abs(a.width - b.width) < SAME_SIZE;

    function tick(now: number) {
        frame = null;
        if (!canvas.isConnected || !canvas.clientWidth) return;
        const seconds = Math.min(0.05, Math.max(0, (now - last) / 1000)); // a frame can be stamped before start()
        last = now;
        const from = standing.position.clone();
        let busy = field.step(seconds, stillness.matches);
        busy = playWorld(now / 1000) || busy;
        followRobot(from);
        for (const joint of joints.values()) {
            const value = joint.value ?? 0;
            if (joint.speed && !stillness.matches) {
                joint.value = value + Math.max(-MAX_SPIN, Math.min(MAX_SPIN, joint.speed)) * seconds;
                busy = true;
            } else if (joint.value !== joint.target) {
                const gap = joint.target - value;
                // Far away, numbers are too coarse to come closer than this.
                const isClose = Math.abs(gap) < Math.max(0.0005, Math.abs(joint.target) * 1e-9);
                const arrived = stillness.matches || isClose || Math.abs(gap) > MAX_GAP;
                joint.value = arrived ? joint.target : value + gap * (1 - Math.exp(-9 * seconds));
                busy ||= !arrived;
            }
            place(joint, joint.value ?? 0);
        }
        marker.move(matrixOf);
        sizeLabels();
        renderer.render(scene, camera);
        if (hasFocus) drawFocus();
        if (busy) frame = requestAnimationFrame(tick);
    }

    function start() {
        if (frame !== null) return;
        last = performance.now();
        frame = requestAnimationFrame(tick);
    }

    function resize() {
        const { clientWidth: width, clientHeight: height } = canvas;
        if (!width || !height) return;
        renderer.setPixelRatio(Math.min(2, devicePixelRatio));
        renderer.setSize(width, height, false);
        const aspect = width / height;
        if (aspect !== camera.aspect) poseKey = ""; // a part just outside the usual view may no longer be seen
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        // Compared with the last aim, not the last size, so many small steps count too.
        if (!isChangedByUser && Math.abs(Math.min(aimed.widest, aspect) / Math.min(aimed.widest, aimed.aspect) - 1) > SPARE) cameraKey = "";
        start();
    }

    // Three.js recovers by itself, but does not draw.
    canvas.addEventListener("webglcontextrestored", () => start());

    let shown: Shown = { list: [], focusId: null, robot: null, isWide: false, field: null, world: null, intake: null };
    new ResizeObserver(() => {
        resize();
        show({ ...shown, zoom: controls.enableZoom });
    }).observe(canvas);

    function show({ zoom, ...next }: Shown & { readonly zoom: boolean }) {
        const oldRobot = shown.robot;
        shown = next;
        const { list, focusId, robot, isWide } = shown;
        if (!shown.world) live.show(null);
        field.show(shown.field);
        if (shown.world) live.show(shown.world);
        marker.show(shown.intake?.rollers ?? [], shown.intake?.inward ?? 1);
        controls.enableZoom = zoom; // elsewhere the wheel scrolls the page
        const nextModel = JSON.stringify([robot?.version, robot ? null : (shown.world ?? shown.field)?.size, focusId, list.map(({ id, name, shape, joint, part, pose }) => [id, name, shape, joint, part, pose.motion, pose.axis])]);
        if (robot !== oldRobot || nextModel !== modelKey) build(shown, oldRobot);
        modelKey = nextModel;
        if (robot !== oldRobot) cameraKey = "";
        const nextCamera = JSON.stringify([zoom, shown.field && [shown.field.camera, shown.field.scale], shown.world && [shown.world.camera, shown.world.camera === "driver" && shown.world.alliance, shown.world.game.id], robot ? null : [focusId, isWide, list.map((item) => item.id)]]);
        for (const { id, pose } of list) {
            const joint = joints.get(id);
            if (!joint) continue; // not linked to a part
            const wasSpinning = joint.speed !== 0;
            joint.target = pose.value;
            joint.speed = pose.speed;
            // Leave a wheel at a small angle, so stopping does not unwind every turn.
            if (wasSpinning && !pose.speed && pose.motion === "rotational" && Math.abs(joint.value ?? 0) > 4 * Math.PI) joint.value! %= 2 * Math.PI;
            joint.value ??= pose.value;
        }
        if (canvas.clientWidth) {
            const isNewView = nextCamera !== cameraKey;
            const targets = new Map(robot && [...joints.values()].map(({ part, target }) => [part!.joint.name, target]));
            const nextPose = JSON.stringify([robot?.version, ...targets]);
            if (shown.world ?? shown.field) {
                if (isNewView && shown.world?.camera === "driver") aimAtFieldFromDriver(shown.world);
                else if (isNewView && cameraOnField() === "field") aimAtField();
                else if (isNewView) aimAtRobotOnField(shown);
            } else if (robot && (isNewView || nextPose !== poseKey)) {
                // The pose alone changes how much is shown, not the direction the user turned to.
                const direction = isNewView ? VIEW_DIRECTION : camera.position.clone().sub(controls.target);
                const box = reach(robot, targets, direction, isNewView ? null : widened);
                if (isNewView || box !== widened) aimAtRobot(box ?? robot.box, direction);
                widened = box;
            } else if (isNewView) aimAtPlaceholder(shown);
            if (isNewView) isChangedByUser = false;
            cameraKey = nextCamera;
            poseKey = nextPose;
        }
        start();
    }

    return { show, showWorld, pickRollers, physicalRobot, motionsOf, forgetWorld, resize, camera, fieldPose: field.pose, values: () => Object.fromEntries([...joints].map(([id, joint]) => [id, joint.value])) };
}
