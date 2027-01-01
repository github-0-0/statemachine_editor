// Draws the world of the field simulation: the field of the game, its pieces and moving parts, and where the robot is.
// Loaded together with scene.ts, and in the same coordinates as the simulation.
import * as THREE from "../../vendor/three/three.module.js";
import type { FieldPose } from "../core/path-drive.ts";
import type { RobotSize } from "../core/robot-paths.ts";
import type { Game } from "../games/game.ts";
import type { WorldState } from "../simulation/world.ts";
import { loadFieldModel } from "./field-model.ts";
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
const EDGE = 1; // meters of floor around the field

function buildFloor({ field: { length, width } }: Game) {
    const floor = meshOf({ shape: "box", size: { x: length + 2 * EDGE, y: 0.02, z: width + 2 * EDGE }, color: FLOOR });
    floor.position.y = -0.03; // below that of the model
    return floor;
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
    let state: WorldState | null = null;

    function showGame(next: Game) {
        game = next;
        state = null;
        for (const [id, piece] of pieces) removePiece(id, piece);
        group.clear();
        dispose(ownParts);
        ownParts = new THREE.Group();
        moving = next.moving.map(({ looks }) => {
            const part = new THREE.Group();
            part.add(...looks.map((look) => groupOf([look])));
            return part;
        });
        ownParts.add(buildFloor(next), groupOf(next.field.looks), ...moving);
        group.add(ownParts, colliders);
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

    function update(next: WorldState, edges: Float32Array | null = null) {
        showEdges(edges);
        state = next;
        placePieces(next.pieces);
        placeMoving(next.moving);
        put(robot, next.robot);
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
        if (state) return update(state);
        const { x, y, heading } = next.start;
        robot.position.set(x - next.game.field.length / 2, 0, next.game.field.width / 2 - y);
        robot.rotation.set(0, THREE.MathUtils.degToRad(heading), 0);
    }

    // Goes back to the field before the start.
    function forget() {
        state = null;
        showEdges(null);
        if (game) showStart(game);
    }

    return { show, update, forget };
}
