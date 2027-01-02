// Draws the shapes that a game describes. Loaded together with scene.ts.
import * as THREE from "../../vendor/three/three.module.js";
import type { Vector } from "@dimforge/rapier3d-compat";
import type { Look, Placed } from "../games/game.ts";

const ROUND = 24; // sides of a circle
const ROUNDED = 12; // parts of each edge of a rounded box

// A box whose corners are moved onto its rounded edges.
function roundedBox({ x, y, z }: Vector, rounding: number) {
    const geometry = new THREE.BoxGeometry(x, y, z, ROUNDED, ROUNDED, ROUNDED);
    const corners = geometry.getAttribute("position");
    const inner = new THREE.Vector3(x, y, z).divideScalar(2).subScalar(rounding);
    const point = new THREE.Vector3();
    for (let i = 0; i < corners.count; i++) {
        point.fromBufferAttribute(corners, i);
        const middle = point.clone().clamp(inner.clone().negate(), inner);
        point.sub(middle).setLength(rounding).add(middle);
        corners.setXYZ(i, point.x, point.y, point.z);
    }
    geometry.computeVertexNormals();
    return geometry;
}

function geometryOf(look: Look): THREE.BufferGeometry {
    switch (look.shape) {
        case "box": {
            const { size: { x, y, z }, rounding } = look;
            return rounding ? roundedBox(look.size, rounding) : new THREE.BoxGeometry(x, y, z);
        }
        case "cylinder": return new THREE.CylinderGeometry(look.radius, look.radius, look.height, ROUND);
        case "ball": return new THREE.SphereGeometry(look.radius, ROUND, ROUND / 2);
        case "lathe": return new THREE.LatheGeometry(look.line.map(([radius, height]) => new THREE.Vector2(radius, height)), ROUND);
    }
}

export function meshOf(look: Look) {
    const material = new THREE.MeshStandardMaterial({ color: look.color, roughness: 0.6, metalness: 0.05, side: look.shape === "lathe" ? THREE.DoubleSide : THREE.FrontSide });
    const mesh = new THREE.Mesh(geometryOf(look), material);
    if (look.at) mesh.position.copy(look.at);
    if (look.turn) mesh.quaternion.copy(look.turn);
    return mesh;
}

export function groupOf(looks: readonly Look[]) {
    const group = new THREE.Group();
    if (looks.length) group.add(...looks.map(meshOf));
    return group;
}

export function put(object: THREE.Object3D, { position, rotation }: Placed) {
    object.position.copy(position);
    object.quaternion.copy(rotation);
}
