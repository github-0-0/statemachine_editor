// A robot folder for the project of java-project.js: an elevator with two stages, and an arm on it. A bracket that never
// moves is the first part, and a claw that is fixed to the arm has no joint.
import { parseRobotFolder } from "../src/preview/robot-folder.ts";

export const LINKS = { elevator: "Carriage", arm: "Arm" };

const LEFT = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]; // turns Z to Y
const NONE = [0, 0, 0, 1];
const PLACES = { Bracket: [0.3, 0, 0.1], Stage: [0.1, 0, 0.2], Carriage: [0.1, 0, 0.25], Claw: [0.7, 0.1, 0.8], Arm: [0.2, 0, 0.8] };

// A .glb with one node and nothing to draw.
function glb() {
    let json = JSON.stringify({ asset: { version: "2.0" }, scenes: [{ nodes: [0] }], nodes: [{ name: "Node" }] });
    json += " ".repeat(-json.length & 3);
    const bytes = new Uint8Array(20 + json.length);
    [0x46546c67, 2, bytes.length, json.length, 0x4e4f534a].forEach((n, index) => new DataView(bytes.buffer).setUint32(index * 4, n, true));
    bytes.set(new TextEncoder().encode(json), 20);
    return bytes.buffer;
}

// `claw` is its place in the order of the parts.
export function javaRobot({ claw = 3, isContinuous = false, turned = false } = {}) {
    const names = ["Bracket", "Stage", "Carriage", "Arm"].toSpliced(claw, 0, "Claw");
    const id = (name) => (name === "Frame" ? "frame" : `model_${names.indexOf(name)}`);
    const body = (name, parent, mate = null) => ({
        id: id(name), file: name === "Frame" ? "model.glb" : `${id(name)}.glb`, name, parent: parent && id(parent), parentMate: mate,
        poseInRobot: { position: PLACES[name] ?? [0, 0, 0], quaternion: NONE },
    });
    const mate = (name, bodies, kind, position, quaternion, limits = null) => {
        const inBody = (other) => ({ position: position.map((n, axis) => n - (PLACES[other]?.[axis] ?? 0)), quaternion });
        return { id: name, name, type: kind, bodies: bodies.map(id), frameInRobot: { position, quaternion }, frameInBodies: bodies.map(inBody),
            degreesOfFreedom: kind ? [{ kind, axis: "z", limits }] : [] };
    };
    const mates = {
        formatVersion: 1, robot: "Example", units: { length: "meter", angle: "radian" },
        bodies: [body("Frame", null), ...names.map((name) => body(name, ...{
            Bracket: ["Frame", "bolts"], Stage: ["Frame", "slide 1"], Carriage: ["Stage", "slide 2"], Arm: ["Carriage", "pivot"], Claw: ["Arm", "glue"],
        }[name]))],
        mates: [
            mate("bolts", ["Frame", "Bracket"], "", PLACES.Bracket, NONE),
            mate("slide 1", ["Frame", "Stage"], "translation", PLACES.Stage, NONE, [-1, 1]),
            mate("slide 2", ["Stage", "Carriage"], "translation", PLACES.Carriage, NONE, [-1, 1]),
            mate("pivot", ["Carriage", "Arm"], "rotation", PLACES.Arm, LEFT),
            mate("glue", ["Arm", "Claw"], "", PLACES.Claw, NONE),
        ],
        relations: isContinuous ? [] : [{ name: "Cascade", type: "linear", mates: ["slide 1", "slide 2"], ratio: 1 }],
    };
    const turns = [{ axis: "x", degrees: 90 }];
    const config = {
        name: "Example", rotations: turns, position: [0, 0, 0.05],
        components: names.map((name) => ({
            zeroedRotations: turned && name === "Stage" ? [] : turns, zeroedPosition: PLACES[name].map((n, axis) => [0, 0, 0.05][axis] - n),
        })),
    };
    const [configText, matesText] = [config, mates].map((value) => JSON.stringify(value));
    const encode = (text) => new TextEncoder().encode(text).buffer;
    return {
        files: { name: "Example", files: { "config.json": encode(configText), "mates.json": encode(matesText) } }, parts: {},
        folder: parseRobotFolder(configText, "", matesText), glb,
    };
}
