// Shows in the field simulation where the intake takes pieces. Loaded together with scene.ts.
import * as THREE from "../../vendor/three/three.module.js";
import type { IntakePlace } from "../simulation/intake.ts";

export interface ShownIntake extends IntakePlace {
    readonly part: string | null; // the part of the robot model that it is on
}

const COLOR = 0xff7a00;
const POINT = 0.03; // the radius of the holding point in meters

// The box in which the middle of a piece has to be, and the point where it is held, with a line between them.
function shapesOf({ position, size, hold }: IntakePlace) {
    const box = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x, size.y, size.z)),
        new THREE.LineBasicMaterial({ color: COLOR }));
    box.position.copy(position as THREE.Vector3);
    // The holding point is often inside the robot, so these are drawn over everything.
    const onTop = { color: COLOR, depthTest: false, transparent: true };
    const point = new THREE.Mesh(new THREE.SphereGeometry(POINT, 16, 12), new THREE.MeshBasicMaterial(onTop));
    point.position.copy(hold as THREE.Vector3);
    const way = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints([position, hold] as THREE.Vector3[]), new THREE.LineBasicMaterial(onTop));
    for (const shape of [point, way]) shape.renderOrder = 1;
    return [box, point, way];
}

export function createIntakeMarker(robot: THREE.Group) {
    const marker = new THREE.Group();
    marker.matrixAutoUpdate = false;
    robot.add(marker);
    let shapes: ReturnType<typeof shapesOf> = [];
    let shownKey = "";

    return {
        show(intake: ShownIntake | null) {
            const key = JSON.stringify(intake);
            if (key === shownKey) return;
            shownKey = key;
            for (const { geometry, material } of shapes) {
                geometry.dispose();
                material.dispose();
            }
            marker.clear();
            shapes = intake ? shapesOf(intake) : [];
            if (shapes.length) marker.add(...shapes);
        },
        move(motion: THREE.Matrix4) {
            marker.matrix.copy(motion);
            marker.matrixWorldNeedsUpdate = true;
        },
    };
}
