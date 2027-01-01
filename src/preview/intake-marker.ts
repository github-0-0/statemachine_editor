// Shows in the field simulation where the intake takes pieces. Loaded together with scene.ts.
import * as THREE from "../../vendor/three/three.module.js";
import { REACH, type IntakePlace } from "../simulation/intake.ts";

export interface ShownIntake extends IntakePlace {
    readonly part: string | null; // the part of the robot model that it is on
}

const COLOR = 0xff7a00;

// The box in which the middle of a piece has to be.
function boxOf({ position, outward, across, width }: IntakePlace) {
    const [out, along] = [outward, across].map(({ x, y, z }) => new THREE.Vector3(x, y, z));
    const box = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(REACH.outward, 2 * REACH.sideways, width)),
        new THREE.LineBasicMaterial({ color: COLOR }));
    box.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(out, along.clone().cross(out), along));
    box.position.copy(position as THREE.Vector3).addScaledVector(out, REACH.outward / 2);
    return box;
}

export function createIntakeMarker(robot: THREE.Group) {
    const marker = new THREE.Group();
    marker.matrixAutoUpdate = false;
    robot.add(marker);
    let box: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial> | null = null;
    let shownKey = "";

    return {
        show(intake: ShownIntake | null) {
            const key = JSON.stringify(intake);
            if (key === shownKey) return;
            shownKey = key;
            box?.geometry.dispose();
            box?.material.dispose();
            marker.clear();
            box = intake && boxOf(intake);
            if (box) marker.add(box);
        },
        move(motion: THREE.Matrix4) {
            marker.matrix.copy(motion);
            marker.matrixWorldNeedsUpdate = true;
        },
    };
}
