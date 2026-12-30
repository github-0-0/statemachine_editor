// The playing field in the 3D view, and where the robot is on it. Loaded together with scene.ts.
// The view's origin is the middle of the field. X points away from the blue alliance, and Y up.
import * as THREE from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/GLTFLoader.js";
import { fieldWidth, type FieldScale } from "../core/fields.ts";
import type { Drive, FieldPose } from "../core/path-drive.ts";
import type { Place } from "../core/path-file.ts";
import type { RobotSize } from "../core/robot-paths.ts";
import type { FieldPlace } from "./field-place.ts";

export interface ShownField {
    readonly camera: "field" | "robot"; // what it looks at: the whole field, or the robot on it
    readonly scale: FieldScale;
    readonly picture: string | null; // the address of the picture of a user's own field, or null for the 3D field of the season
    readonly place: FieldPlace;
    readonly size: RobotSize;
}

const FIELD_MODEL = new URL("../../vendor/advantagescope/field26.glb", import.meta.url).href;
const PAUSE = 1; // seconds at the start and at the end of a path, before it starts again
const COLORS = { floor: 0x8b8f98, line: 0xd6248a };
const LINE_HEIGHT = 0.04; // meters above the floor
const LINE_RADIUS = 0.025;
const OUTLINE = 0.05; // how wide the line around the robot is
const TOP = 2; // meters. The camera shows the field up to this height

let fieldModel: Promise<THREE.Group> | null = null; // the same one for every view

function loadFieldModel() {
    fieldModel ??= new GLTFLoader().loadAsync(FIELD_MODEL).then(({ scene }) => {
        scene.rotation.y = Math.PI; // its blue alliance is at the other end
        scene.traverse((object) => {
            const { material } = object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
            if (material) material.flatShading = true; // the file has no normals
        });
        return scene;
    });
    return fieldModel;
}

// Frees everything below an object, except the field model, which is used again.
function clear(group: THREE.Group, keep?: THREE.Object3D) {
    if (keep) group.remove(keep);
    group.traverse((object) => {
        const { geometry, material } = object as Partial<THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>>;
        geometry?.dispose();
        material?.map?.dispose();
        material?.dispose();
    });
    group.clear();
}

function flat(width: number, depth: number, material: THREE.Material, height: number) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = height;
    return mesh;
}

// A frame around the robot's bumpers, with a tip at its front.
function outlineOf({ length, width, offsetX, offsetY }: RobotSize) {
    const [x, y] = [length / 2, width / 2];
    const shape = new THREE.Shape([[-x, -y], [x, -y], [x + 0.2, 0], [x, y], [-x, y]].map(([a, b]) => new THREE.Vector2(a, b)));
    const [innerX, innerY] = [x - OUTLINE, y - OUTLINE];
    shape.holes.push(new THREE.Path([[-innerX, -innerY], [-innerX, innerY], [innerX, innerY], [innerX, -innerY]].map(([a, b]) => new THREE.Vector2(a, b))));
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: COLORS.line, side: THREE.DoubleSide }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(offsetX, LINE_HEIGHT, -offsetY);
    return mesh;
}

// `robot` is what stands on the field. `draw` asks for a new frame, and `report` tells the user about a problem.
export function createField(scene: THREE.Scene, robot: THREE.Group, draw: () => void, report: (problem: string) => void) {
    const floor = new THREE.Group();
    const line = new THREE.Group();
    const outline = new THREE.Group();
    robot.add(outline);
    scene.add(floor, line);

    let shown: ShownField | null = null;
    let floorKey = "";
    let sizeKey = "";
    let shownDrive: Drive | null = null;
    let model: THREE.Group | null = null;
    let pose: FieldPose | null = null; // where the robot is now, or null while there is no field
    let seconds = 0; // since the robot started on the path

    // Where a place on the field is in the view.
    const toView = ({ x, y }: Place, { scale } = shown!) => new THREE.Vector3(x - scale.length / 2, 0, fieldWidth(scale) / 2 - y);

    function buildFloor({ scale, picture }: ShownField) {
        clear(floor, model ?? undefined);
        const [length, width] = [scale.length + 2 * scale.margin, fieldWidth(scale) + 2 * scale.margin];
        const ground = flat(length, width, new THREE.MeshStandardMaterial({ color: COLORS.floor }), -0.02); // below that of the model
        floor.add(ground);
        const key = floorKey;
        if (picture) {
            new THREE.TextureLoader().loadAsync(picture).then((map) => {
                if (key !== floorKey) return map.dispose(); // another field is shown by now
                map.colorSpace = THREE.SRGBColorSpace;
                floor.add(flat(length, width, new THREE.MeshBasicMaterial({ map, transparent: true }), 0));
                draw();
            }).catch(() => report("The picture of the field could not be shown in 3D."));
            return;
        }
        loadFieldModel().then((loaded) => {
            model = loaded;
            if (key !== floorKey) return;
            floor.add(loaded);
            draw();
        }).catch((error) => {
            console.warn("3D field:", error);
            fieldModel = null; // so that it is tried again when the field is chosen again
            report("The 3D field could not be loaded, so only its floor is shown.");
        });
    }

    // Faint where something is in front of it, such as a wall.
    function buildLine(places: readonly Place[]) {
        clear(line);
        const points = places.map((place) => toView(place).setY(LINE_HEIGHT));
        const distinct = points.filter((point, i) => !i || point.distanceTo(points[i - 1]) > 1e-4);
        if (distinct.length < 2) return;
        const geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(distinct), distinct.length * 2, LINE_RADIUS, 6);
        const hidden = new THREE.MeshBasicMaterial({ color: COLORS.line, transparent: true, opacity: 0.35, depthTest: false });
        line.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: COLORS.line })), new THREE.Mesh(geometry, hidden));
    }

    function putRobot(next: FieldPose) {
        pose = next;
        robot.position.copy(toView(next));
        robot.rotation.y = THREE.MathUtils.degToRad(next.heading);
        robot.updateMatrixWorld();
    }

    function show(next: ShownField | null) {
        shown = next;
        floor.visible = line.visible = outline.visible = next !== null;
        if (!next) {
            pose = shownDrive = null;
            robot.position.set(0, 0, 0);
            robot.rotation.y = 0;
            return;
        }
        const nextFloor = JSON.stringify([next.scale, next.picture]);
        const isNewFloor = nextFloor !== floorKey;
        if (isNewFloor) {
            floorKey = nextFloor;
            buildFloor(next);
        }
        const nextSize = JSON.stringify(next.size);
        if (nextSize !== sizeKey) {
            clear(outline);
            outline.add(outlineOf(next.size));
            sizeKey = nextSize;
        }
        const { drive } = next.place;
        if (isNewFloor || drive !== shownDrive) buildLine(drive?.line ?? []);
        if (drive !== shownDrive) seconds = 0;
        shownDrive = drive;
        putRobot(pose ?? next.place.pose);
    }

    // Moves the robot on, and returns whether it is still moving. `isStill` is for people who want no animations.
    function step(passed: number, isStill: boolean) {
        if (!shown || !pose) return false;
        const { place: { pose: target, drive } } = shown;
        if (drive) {
            seconds = (seconds + passed) % (drive.seconds + 2 * PAUSE);
            putRobot(drive.at(isStill ? drive.seconds : Math.min(Math.max(seconds - PAUSE, 0), drive.seconds)));
            return !isStill;
        }
        const turn = ((target.heading - pose.heading) % 360 + 540) % 360 - 180; // the shorter way
        const isThere = Math.hypot(target.x - pose.x, target.y - pose.y) < 0.002 && Math.abs(turn) < 0.1;
        if (isThere || isStill) {
            putRobot(target);
            return false;
        }
        const part = 1 - Math.exp(-5 * passed);
        putRobot({ x: pose.x + (target.x - pose.x) * part, y: pose.y + (target.y - pose.y) * part, heading: pose.heading + turn * part });
        return true;
    }

    // The corners of the space that the camera has to show for the whole field.
    function corners() {
        const { scale } = shown!;
        const [x, z] = [scale.length / 2, fieldWidth(scale) / 2];
        return [-x, x].flatMap((a) => [0, TOP].flatMap((b) => [-z, z].map((c) => new THREE.Vector3(a, b, c))));
    }

    return { show, step, corners, pose: () => pose };
}
