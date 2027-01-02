// Draws the world of the field simulation: the field of the game, its pieces and moving parts, and where the robot is.
// Loaded together with scene.ts, and in the same coordinates as the simulation.
import * as THREE from "../../vendor/three/three.module.js";
import type { FieldPose } from "../core/path-drive.ts";
import type { RobotSize } from "../core/robot-paths.ts";
import type { FieldTag, Game } from "../games/game.ts";
import { TAG_SIZE } from "../simulation/cameras.ts";
import type { ShownCamera } from "../simulation/worker.ts";
import type { WorldState } from "../simulation/world.ts";
import { loadFieldModel } from "./field-model.ts";
import type { Moment } from "./playback.ts";
import { groupOf, meshOf, put } from "./solid-mesh.ts";

export interface ShownWorld {
    readonly game: Game;
    // What it looks at. "close" is the robot without much around it, and "driver" is the field as the alliance sees it.
    readonly camera: "field" | "robot" | "close" | "driver";
    readonly alliance: "blue" | "red";
    readonly size: RobotSize;
    readonly start: FieldPose; // where the robot is before the simulation starts
}

const FLOOR = 0x8b8f98;
const COLLIDERS = 0x00b8d4;
const TAG = { paper: 0xffffff, ink: 0x111111, edge: 0.03, thickness: 0.004, above: 0.012 }; // meters. It is a little above what it is on
const SIGHT = 0x22c55e;
const EDGE = 1; // meters of floor around the field

function buildFloor({ field: { length, width } }: Game) {
    const floor = meshOf({ shape: "box", size: { x: length + 2 * EDGE, y: 0.02, z: width + 2 * EDGE }, color: FLOOR });
    floor.position.y = -0.03; // below that of the model
    return floor;
}

// An AprilTag, without its pattern.
function buildTag(tag: FieldTag) {
    const plate = (size: number, x: number, color: number) => ({ shape: "box" as const, size: { x: TAG.thickness, y: size, z: size }, at: { x, y: 0, z: 0 }, color });
    const group = groupOf([plate(TAG_SIZE + 2 * TAG.edge, TAG.above, TAG.paper), plate(TAG_SIZE, TAG.above + TAG.thickness / 2, TAG.ink)]);
    put(group, tag);
    return group;
}

// Releases what the graphics card keeps for these.
function dispose(object: THREE.Object3D) {
    object.traverse((part) => {
        const { geometry, material } = part as Partial<THREE.Mesh<THREE.BufferGeometry, THREE.Material>>;
        geometry?.dispose();
        material?.dispose();
    });
}

// `robot` is what stands on the field. `draw` asks for a new frame, and `report` tells the user about a problem.
export function createLiveWorld(scene: THREE.Scene, robot: THREE.Group, draw: () => void, report: (problem: string) => void) {
    const group = new THREE.Group();
    group.visible = false;
    scene.add(group);
    let game: Game | null = null; // whose field is shown
    let ownParts = new THREE.Group(); // what is made here for that game, and not loaded
    let moving: THREE.Group[] = []; // one for each of `game.moving`
    const pieces = new Map<number, THREE.Group>(); // by the number that the world gave them
    let moment: Moment | null = null; // of the simulation, or null before it starts

    function showGame(next: Game) {
        game = next;
        moment = null;
        for (const [id, piece] of pieces) removePiece(id, piece);
        group.clear();
        dispose(ownParts);
        ownParts = new THREE.Group();
        moving = next.moving.map(({ looks }) => {
            const part = new THREE.Group();
            part.add(...looks.map((look) => groupOf([look])));
            return part;
        });
        ownParts.add(buildFloor(next), groupOf(next.field.looks), ...next.field.tags.map(buildTag), ...moving);
        group.add(ownParts, colliders, sights);
        showStart(next);
        showModel(next);
    }

    // Before the simulation starts, everything is where the game puts it.
    function showStart({ staged, moving: kinds }: Game) {
        placePieces(staged.map((piece, i) => ({ id: -1 - i, ...piece })));
        placeMoving(kinds.map(({ rest }) => rest));
    }

    function showModel(next: Game) {
        if (!next.field.model) return;
        loadFieldModel(next.field.model).then((loaded) => {
            if (game !== next) return;
            group.add(loaded);
            draw();
        }).catch((error) => {
            console.warn("3D field:", error);
            report("The 3D field could not be loaded, so only its floor is shown.");
        });
    }

    function placePieces(next: WorldState["pieces"]) {
        const ids = new Set(next.map(({ id }) => id));
        for (const [id, piece] of pieces) if (!ids.has(id)) removePiece(id, piece);
        for (const { id, kind, ...place } of next) {
            if (!pieces.has(id)) addPiece(id, kind);
            put(pieces.get(id)!, place);
        }
    }
    function addPiece(id: number, kind: string) {
        const piece = groupOf(game!.kinds[kind].looks);
        pieces.set(id, piece);
        group.add(piece);
    }
    function removePiece(id: number, piece: THREE.Group) {
        group.remove(piece);
        dispose(piece);
        pieces.delete(id);
    }

    const placeMoving = (places: WorldState["moving"]) =>
        places.forEach((ofOne, i) => ofOne.forEach((place, part) => put(moving[i].children[part], place)));

    // The edges of what the physics engine knows, over everything else.
    const colliders = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: COLLIDERS, depthTest: false, transparent: true, opacity: 0.7 }));
    colliders.frustumCulled = false;
    colliders.renderOrder = 1;
    function showEdges(edges: Float32Array | null) {
        colliders.visible = edges !== null;
        if (!edges) return;
        colliders.geometry.dispose();
        colliders.geometry = new THREE.BufferGeometry();
        colliders.geometry.setAttribute("position", new THREE.BufferAttribute(edges, 3));
    }

    // A line from each camera to each AprilTag in its picture, also through what is in front of it for the viewer.
    const sights = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: SIGHT, depthTest: false, transparent: true }));
    sights.frustumCulled = false;
    sights.renderOrder = 1;
    function showSights(cameras: readonly ShownCamera[]) {
        const places = new Map(game!.field.tags.map(({ id, position }) => [id, position]));
        const ends = cameras.flatMap(({ position, seen }) => (seen ?? []).flatMap((id) => [position, places.get(id) ?? position]));
        sights.geometry.dispose();
        sights.geometry = new THREE.BufferGeometry().setFromPoints(ends.map(({ x, y, z }) => new THREE.Vector3(x, y, z)));
    }

    function update(next: Moment) {
        const { state, edges, cameras } = next;
        // These stay the same between two states, and are made anew each time.
        if (edges !== moment?.edges) showEdges(edges);
        if (cameras !== moment?.cameras) showSights(cameras);
        moment = next;
        placePieces(state.pieces);
        placeMoving(state.moving);
        put(robot, state.robot);
        robot.updateMatrixWorld();
    }

    function show(next: ShownWorld | null) {
        if (!next) {
            if (group.visible) robot.rotation.set(0, 0, 0); // elsewhere the robot only turns about Y
            group.visible = false;
            return;
        }
        if (game !== next.game) showGame(next.game);
        group.visible = true;
        if (moment) return update(moment);
        const { x, y, heading } = next.start;
        robot.position.set(x - next.game.field.length / 2, 0, next.game.field.width / 2 - y);
        robot.rotation.set(0, THREE.MathUtils.degToRad(heading), 0);
    }

    // Goes back to the field before the start.
    function forget() {
        moment = null;
        showEdges(null);
        if (!game) return;
        showSights([]);
        showStart(game);
    }

    return { show, update, forget };
}
