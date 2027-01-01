// Loads the 3D models of the playing fields, each only once. Loaded together with scene.ts.
import * as THREE from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/GLTFLoader.js";

const models = new Map<string, Promise<THREE.Group>>(); // by address

export function loadFieldModel(address: string) {
    if (!models.has(address)) models.set(address, load(address));
    return models.get(address)!;
}

async function load(address: string) {
    try {
        const { scene } = await new GLTFLoader().loadAsync(address);
        scene.rotation.y = Math.PI; // its blue alliance is at the other end
        scene.traverse((object) => {
            const { material } = object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
            if (material) material.flatShading = true; // the file has no normals
        });
        return scene;
    } catch (error) {
        models.delete(address); // so that it is tried again when the field is shown again
        throw error;
    }
}
