// Shows in the field simulation which rollers take in pieces, and which way they turn. Loaded together with scene.ts.
import * as THREE from "../../vendor/three/three.module.js";
import type { RollerDescription } from "../simulation/robot-description.ts";

const COLOR = 0xff7a00;
const ARROWS = 3; // around each roller
const ARROW = { radius: 0.012, height: 0.035 }; // meters
const Y = new THREE.Vector3(0, 1, 0);

// A roller stands along Y here. The arrows point the way its surface moves when it pulls a piece in.
function shapesOf({ radius, width }: RollerDescription, direction: number) {
    const onTop = { color: COLOR, depthTest: false, transparent: true }; // rollers are often inside the robot
    const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CylinderGeometry(radius, radius, width, 12)), new THREE.LineBasicMaterial({ ...onTop, opacity: 0.6 }));
    const arrows = Array.from({ length: ARROWS }, (_, i) => {
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(ARROW.radius, ARROW.height, 8), new THREE.MeshBasicMaterial(onTop));
        const outward = new THREE.Vector3(1, 0, 0).applyAxisAngle(Y, (i * 2 * Math.PI) / ARROWS);
        arrow.position.copy(outward).multiplyScalar(radius + ARROW.radius);
        arrow.quaternion.setFromUnitVectors(Y, Y.clone().multiplyScalar(direction).cross(outward));
        return arrow;
    });
    const shapes = [outline, ...arrows];
    for (const shape of shapes) shape.renderOrder = 1;
    return shapes;
}

export function createIntakeMarker(robot: THREE.Group) {
    let shownKey = "";
    let parts = new Map<string | null, THREE.Group>(); // the rollers on each part

    function clear() {
        for (const part of parts.values()) {
            robot.remove(part);
            part.traverse((object) => {
                const { geometry, material } = object as Partial<THREE.Mesh<THREE.BufferGeometry, THREE.Material>>;
                geometry?.dispose();
                material?.dispose();
            });
        }
        parts = new Map();
    }
    function groupOn(part: string | null) {
        if (!parts.has(part)) {
            const group = new THREE.Group();
            group.matrixAutoUpdate = false;
            parts.set(part, group);
            robot.add(group);
        }
        return parts.get(part)!;
    }

    return {
        // `inward` is the sign of the voltage that pulls a piece in.
        show(rollers: readonly RollerDescription[], inward: 1 | -1) {
            const key = JSON.stringify([rollers, inward]);
            if (key === shownKey) return;
            shownKey = key;
            clear();
            for (const roller of rollers) {
                const shown = new THREE.Group();
                shown.add(...shapesOf(roller, roller.spin * inward));
                shown.position.copy(roller.position);
                shown.quaternion.setFromUnitVectors(Y, new THREE.Vector3().copy(roller.axis));
                groupOn(roller.part).add(shown);
            }
        },
        // `motionOf` says how far a part is from its rest.
        move(motionOf: (part: string | null) => THREE.Matrix4) {
            for (const [part, group] of parts) {
                group.matrix.copy(motionOf(part));
                group.matrixWorldNeedsUpdate = true;
            }
        },
    };
}
