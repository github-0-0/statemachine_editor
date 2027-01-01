// Draws the world of the field simulation: the 2023 field, its cones, cubes and charge stations, and where the robot is.
// Loaded together with scene.ts, and in the same coordinates as the simulation.
import * as THREE from "../../vendor/three/three.module.js";
import type { FieldPose } from "../core/path-drive.ts";
import type { RobotSize } from "../core/robot-paths.ts";
import { PLATFORM, RAMP, STATIONS, stationParts } from "../simulation/charge-station.ts";
import { CONE, CUBE, FIELD_2023, type PieceType, type Placed, type WorldState } from "../simulation/world.ts";
import { loadFieldModel } from "./field-model.ts";

export interface ShownWorld {
    readonly model: string; // the address of the field
    readonly camera: "field" | "robot" | "close"; // what it looks at. "close" is the robot without much around it
    readonly size: RobotSize;
    readonly start: FieldPose; // where the robot is before the simulation starts
}

const COLORS = { floor: 0x8b8f98, cone: 0xf5b301, cube: 0x6d28d9, platform: 0xb9bec7, ramp: 0x9ca3af };
const EDGE = 1; // meters of floor around the field

const solid = (geometry: THREE.BufferGeometry, color: number) =>
    new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05 }));

function pieceOf(type: PieceType) {
    const piece = new THREE.Group();
    if (type === "cube") {
        piece.add(solid(new THREE.BoxGeometry(CUBE.size, CUBE.size, CUBE.size), COLORS.cube));
        return piece;
    }
    const base = solid(new THREE.BoxGeometry(CONE.base, CONE.baseHeight, CONE.base), COLORS.cone);
    base.position.y = (CONE.baseHeight - CONE.height) / 2;
    const body = solid(new THREE.ConeGeometry(CONE.radius, CONE.height - CONE.baseHeight, 24), COLORS.cone);
    body.position.y = CONE.baseHeight / 2;
    piece.add(base, body);
    return piece;
}

// The platform and its two ramps, in the order of stationParts().
function buildStation({ x, z }: { readonly x: number; readonly z: number }) {
    const station = new THREE.Group();
    station.position.set(x, 0, z);
    const slab = (depth: number, thickness: number, color: number, below = 0) => {
        const part = new THREE.Group();
        const mesh = solid(new THREE.BoxGeometry(depth, thickness, PLATFORM.width), color);
        mesh.position.y = -below;
        part.add(mesh);
        return part;
    };
    station.add(slab(PLATFORM.depth, PLATFORM.thickness, COLORS.platform, PLATFORM.thickness / 2),
        slab(RAMP.length, RAMP.thickness, COLORS.ramp), slab(RAMP.length, RAMP.thickness, COLORS.ramp));
    return station;
}

function put(object: THREE.Object3D, { position, rotation }: Placed) {
    object.position.copy(position);
    object.quaternion.copy(rotation);
}

// `robot` is what stands on the field. `draw` asks for a new frame, and `report` tells the user about a problem.
export function createLiveWorld(scene: THREE.Scene, robot: THREE.Group, draw: () => void, report: (problem: string) => void) {
    const group = new THREE.Group();
    group.visible = false;
    scene.add(group);
    let pieces: THREE.Group[] = [];
    let state: WorldState | null = null;

    const floor = solid(new THREE.PlaneGeometry(FIELD_2023.length + 2 * EDGE, FIELD_2023.width + 2 * EDGE), COLORS.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02; // below that of the model
    const stations = STATIONS.map(buildStation);
    group.add(floor, ...stations);

    function tiltStations(tilts: readonly number[]) {
        tilts.forEach((tilt, i) => stationParts(tilt).forEach(({ x, y, angle }, part) => {
            stations[i].children[part].position.set(x, y, 0);
            stations[i].children[part].rotation.z = angle;
        }));
    }
    tiltStations(STATIONS.map(() => 0));

    function update(next: WorldState) {
        state = next;
        if (pieces.length !== next.pieces.length) {
            group.remove(...pieces);
            pieces = next.pieces.map(({ type }) => pieceOf(type));
            group.add(...pieces);
        }
        next.pieces.forEach((piece, i) => put(pieces[i], piece));
        tiltStations(next.stations);
        put(robot, next.robot);
        robot.updateMatrixWorld();
    }

    function show(next: ShownWorld | null) {
        if (!next) {
            if (group.visible) robot.rotation.set(0, 0, 0); // elsewhere the robot only turns about Y
            group.visible = false;
            return;
        }
        if (!group.visible) loadFieldModel(next.model).then((model) => {
            group.add(model);
            draw();
        }).catch((error) => {
            console.warn("3D field:", error);
            report("The 3D field could not be loaded, so only its floor is shown.");
        });
        group.visible = true;
        if (state) return update(state);
        const { x, y, heading } = next.start;
        robot.position.set(x - FIELD_2023.length / 2, 0, FIELD_2023.width / 2 - y);
        robot.rotation.set(0, THREE.MathUtils.degToRad(heading), 0);
    }

    // Goes back to the field before the start.
    function forget() {
        state = null;
        group.remove(...pieces);
        pieces = [];
        tiltStations(STATIONS.map(() => 0));
    }

    return { show, update, forget };
}
