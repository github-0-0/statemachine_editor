// The 3D view. Loaded only when a preview is first shown, because Three.js is large.
import * as THREE from "../../vendor/three/three.module.js";
import { OrbitControls } from "../../vendor/three/OrbitControls.js";
import { placePart } from "./model-loader.js";

const SPACING = 1.5;       // meters between subsystems on the placeholder robot
const BASE_HEIGHT = 0.3;
const LABEL_HEIGHT = 0.17;
const MIN_LABEL_PIXELS = 15;
const NEAR = 0.05;
const FAR = 200;
const MAX_SPIN = 9;        // radians per second; faster would look still or reversed
const AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const COLORS = { base: 0x4b5563, frame: 0x9ca3af, moving: 0xec320d, dim: 0x8b8f98 };

export function createScene(canvas) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, NEAR, FAR);
    const controls = new OrbitControls(camera, canvas);
    const stillness = matchMedia("(prefers-reduced-motion: reduce)");
    controls.enablePan = false;
    controls.addEventListener("change", () => start());

    scene.add(new THREE.HemisphereLight(0xffffff, 0x555566, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(3, 6, 5);
    scene.add(sun);

    let model = new THREE.Group();
    let joints = new Map(); // subsystem ID to { moving and axis, or part, motion, value, target, speed }
    let tinted = []; // copies of the robot model's materials
    let labels = [];
    let modelKey = "";
    let cameraKey = "";
    let frame = null;
    let last = 0;

    const mesh = (geometry, color, parent, position = [0, 0, 0]) => {
        const result = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15 }));
        result.position.set(...position);
        parent.add(result);
        return result;
    };

    function label(text, parent, y) {
        const picture = document.createElement("canvas");
        const context = picture.getContext("2d");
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
    function buildJoint({ id, name, shape, pose }, station, color) {
        const axis = AXES[pose.axis];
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
        return { id, moving, axis, motion: pose.motion, value: null, target: 0, speed: 0 };
    }

    // Shows which parts a joint moves, or gives every part its own material back.
    // Parts can share a material, so only copies are changed.
    function tint({ meshes }, focus) {
        for (const { mesh: object, material } of meshes) object.material = material;
        for (const material of tinted) material.dispose();
        tinted = [];
        if (!focus) return;
        const owners = new Map([...joints.values()].map((joint) => [joint.part.node, joint]));
        const copies = new Map([[true, new Map()], [false, new Map()]]);
        for (const { mesh: object, material } of meshes) {
            let part = object;
            while (part && !owners.has(part)) part = part.parent;
            const isFocused = owners.get(part) === focus;
            const made = copies.get(isFocused);
            if (!made.has(material)) {
                const copy = material.clone();
                Object.assign(copy, { map: null, emissiveMap: null, vertexColors: false });
                copy.color?.setHex(isFocused ? COLORS.moving : COLORS.dim);
                copy.emissive?.setHex(0);
                made.set(material, copy);
                tinted.push(copy);
            }
            object.material = made.get(material);
        }
    }

    function buildRobot(robot, list, focusId) {
        scene.add(robot.root);
        for (const part of robot.parts.values()) placePart(part, 0);
        for (const { id, joint, pose } of list) {
            if (joint) joints.set(id, { part: robot.parts.get(joint), motion: pose.motion, value: null, target: 0, speed: 0 });
        }
        tint(robot, joints.get(focusId));
    }

    function buildPlaceholder(list, focusId) {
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

    function build({ list, focusId, robot }, oldRobot) {
        if (oldRobot && oldRobot !== robot) {
            tint(oldRobot, null);
            scene.remove(oldRobot.root);
        }
        model.traverse((object) => {
            object.geometry?.dispose();
            object.material?.map?.dispose();
            object.material?.dispose();
        });
        scene.remove(model);
        model = new THREE.Group();
        scene.add(model);
        const previous = joints;
        joints = new Map();
        labels = [];
        if (robot) buildRobot(robot, list, focusId);
        else buildPlaceholder(list, focusId);
        for (const [id, joint] of joints) {
            const old = previous.get(id);
            if (old?.motion === joint.motion) joint.value = old.value;
        }
    }

    // Fits any model in view, from a few centimeters to many meters.
    function aimAtRobot({ box }) {
        const { center, radius } = box.getBoundingSphere(new THREE.Sphere());
        const isEmpty = !(radius > 0 && radius < Infinity);
        const size = isEmpty ? 1 : radius;
        const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect);
        const distance = size / Math.sin(Math.atan(half));
        setDepth(size / 100, size * 1000, size / 10, size * 50);
        if (isEmpty) center.set(0, 0, 0);
        look(center, distance);
    }

    function setDepth(near, far, minDistance, maxDistance) {
        Object.assign(camera, { near, far });
        camera.updateProjectionMatrix();
        Object.assign(controls, { minDistance, maxDistance });
    }

    function look(target, distance) {
        controls.target.copy(target);
        camera.position.copy(target).add(new THREE.Vector3(0.32, 0.2, 1).normalize().multiplyScalar(distance));
        controls.update();
    }

    function aim({ list, focusId, robot }) {
        if (robot) return aimAtRobot(robot);
        const focus = joints.get(focusId);
        const width = focus ? SPACING * 1.3 : Math.max(1, list.length) * SPACING + 0.4;
        const height = 3;
        const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        const distance = Math.max(height / 2 / half, width / 2 / half / camera.aspect) + 0.6;
        setDepth(NEAR, FAR, 0, Infinity);
        look(new THREE.Vector3(focus?.x ?? 0, 1.15, 0), distance);
    }

    // Keeps names readable in a small view, on alternating rows if the whole robot is shown.
    function sizeLabels() {
        const visible = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.distanceTo(controls.target);
        const height = Math.max(LABEL_HEIGHT, (MIN_LABEL_PIXELS * visible) / canvas.clientHeight);
        labels.forEach(({ sprite, y, ratio }, index) => {
            sprite.scale.set(height * ratio, height, 1);
            sprite.position.y = y - (!shown.focusId && height > LABEL_HEIGHT && index % 2 ? height * 1.15 : 0);
        });
    }

    function place(joint) {
        if (joint.part) placePart(joint.part, joint.value);
        else if (joint.motion === "linear") joint.moving.position.copy(joint.axis).multiplyScalar(joint.value);
        else joint.moving.quaternion.setFromAxisAngle(joint.axis, joint.value);
    }

    function tick(now) {
        frame = null;
        if (!canvas.isConnected || !canvas.clientWidth) return;
        const seconds = Math.min(0.05, (now - last) / 1000);
        last = now;
        let busy = false;
        for (const joint of joints.values()) {
            if (joint.speed && !stillness.matches) {
                joint.value += Math.max(-MAX_SPIN, Math.min(MAX_SPIN, joint.speed)) * seconds;
                busy = true;
            } else if (joint.value !== joint.target) {
                const gap = joint.target - joint.value;
                const arrived = stillness.matches || Math.abs(gap) < 0.0005;
                joint.value = arrived ? joint.target : joint.value + gap * (1 - Math.exp(-9 * seconds));
                busy ||= !arrived;
            }
            place(joint);
        }
        sizeLabels();
        renderer.render(scene, camera);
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
        const changed = Math.abs(camera.aspect - width / height) > 0.01;
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        if (changed) cameraKey = "";
        start();
    }

    let shown = { list: [], focusId: null, robot: null };
    new ResizeObserver(() => {
        resize();
        show(shown.list, shown.focusId, controls.enableZoom, shown.robot);
    }).observe(canvas);

    // `robot` is what loadRobot returns, or null for the placeholder.
    function show(list, focusId, zoom, robot) {
        const oldRobot = shown.robot;
        shown = { list, focusId, robot };
        controls.enableZoom = zoom; // elsewhere the wheel scrolls the page
        const nextModel = JSON.stringify([focusId, list.map(({ id, name, shape, joint, pose }) => [id, name, shape, joint, pose.motion, pose.axis])]);
        if (robot !== oldRobot || nextModel !== modelKey) build(shown, oldRobot);
        modelKey = nextModel;
        if (robot !== oldRobot) cameraKey = "";
        const nextCamera = JSON.stringify([focusId, robot ? zoom : list.map((item) => item.id)]);
        if (nextCamera !== cameraKey && canvas.clientWidth) {
            aim(shown);
            cameraKey = nextCamera;
        }
        for (const { id, pose } of list) {
            const joint = joints.get(id);
            if (!joint) continue; // not linked to a part
            joint.target = pose.value;
            joint.speed = pose.speed;
            // Leave a wheel at a small angle, so stopping does not unwind every turn.
            if (!pose.speed && pose.motion === "rotational" && Math.abs(joint.value) > 4 * Math.PI) joint.value %= 2 * Math.PI;
            joint.value ??= pose.value;
        }
        start();
    }

    return { show, resize, values: () => Object.fromEntries([...joints].map(([id, joint]) => [id, joint.value])) };
}
