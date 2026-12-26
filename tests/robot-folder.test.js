// Robot folders of AdvantageScope, such as FRCShaper exports.
import test from "node:test";
import assert from "node:assert/strict";
import { loadRobotFolder, placePart, setMotion } from "../src/preview/model-loader.js";
import { parseRobotFolder } from "../src/preview/robot-folder.js";

const TURNED = [{ axis: "z", degrees: 90 }];
const component = (x = 0, y = 0, z = 0) => ({ zeroedRotations: TURNED, zeroedPosition: [x, y, z] });
const config = (...components) => JSON.stringify({ name: "Bot", rotations: TURNED, position: [0, 0, 0], cameras: [], components });
const NOTES = `# Bot

Text about poses: \`Pose3d(pivot, Rotation3d(axis × angle))\`.

## 0: Carriage <1> (model_0.glb)
- Joint: Slider 1: slides along (0, 0, 2)
- In CAD: Pose3d(0, 0, 0)

## 1: Arm (long) <2> (model_1.glb)
- Moves with: 0: Carriage <1>
- Joint: Revolute (left): turns about (0, -1, 0)
- Pivot: (0.5, 0.25, 1)

## 2: Roller (model_2.glb)
- Moves with: 1: Arm (long) <2>
- Fastened (Fastened 1)
- Something new: 5
`;
const NAMES = ["Carriage <1>", "Arm (long) <2>", "Roller"];

test("the notes say how parts are called and how they move", () => {
    const { name, joints } = parseRobotFolder(config(component(), component(-0.5, -0.25, -1), component()), NOTES);
    assert.equal(name, "Bot");
    assert.deepEqual(joints, [
        { name: NAMES[0], parent: null, motion: "linear", axis: [0, 1, 0], pivot: null, limits: null },
        { name: NAMES[1], parent: NAMES[0], motion: "rotational", axis: [0, 0, 1], pivot: [0.5, 1, -0.25], limits: null },
        { name: NAMES[2], parent: NAMES[1], motion: null, axis: null, pivot: null, limits: null },
    ]);
});

test("a robot folder without usable notes still has its parts", () => {
    const { joints } = parseRobotFolder(config(component(), component(-0.5, 0, -1)));
    assert.deepEqual(joints.map(({ name, motion, pivot }) => [name, motion, pivot]), [["Part 0", null, null], ["Part 1", null, [0.5, 1, 0]]]);

    const odd = "## 0: Same\n- Moves with: 1: Same\n## 1: Same\n- Moves with: 0: Same\n- Joint: A: turns about (0, 0, 0)\n## 7: Gone\n";
    const parsed = parseRobotFolder(config(component(), component()), odd).joints;
    assert.deepEqual(parsed.map(({ name, parent, motion }) => [name, parent, motion]), [["Same", null, null], ["Same (1)", null, null]]);

    for (const bad of ["[]", "{", '{"components": 5}', '{"position": [0, 0]}', '{"rotations": [{ "axis": "w", "degrees": 1 }]}']) {
        assert.throws(() => parseRobotFolder(bad), Error, bad);
    }
});

// A .glb with one node at a place in the CAD, which has Z up and its front at -Y.
function glb(name, translation) {
    let json = JSON.stringify({ asset: { version: "2.0" }, scenes: [{ nodes: [0] }], nodes: [{ name, translation }] });
    json += " ".repeat(-json.length & 3);
    const bytes = new Uint8Array(20 + json.length);
    [0x46546c67, 2, bytes.length, json.length, 0x4e4f534a].forEach((n, index) => new DataView(bytes.buffer).setUint32(index * 4, n, true));
    bytes.set(new TextEncoder().encode(json), 20);
    return bytes.buffer;
}

test("parts are drawn as in the CAD, and move with the part that they are on", async () => {
    // In robot coordinates, the tip of the arm is 0.5 in front of its pivot.
    const files = { "model.glb": glb("Frame", [0, 0, 0]), "model_0.glb": glb("C", [0, -0.5, 1]), "model_1.glb": glb("Tip", [0.25, -1, 1]), "model_2.glb": glb("R", [0.25, -1, 1]) };
    const folder = parseRobotFolder(config(component(), component(-0.5, -0.25, -1), component()), NOTES);
    const robot = await loadRobotFolder(files, folder);
    const isAt = (name, expected) => {
        robot.root.updateMatrixWorld();
        const { elements } = robot.parts.get(name).node.children[0].matrixWorld;
        expected.forEach((n, axis) => assert.ok(Math.abs(elements[12 + axis] - n) < 1e-9, `${name} is at ${elements.slice(12, 15)}, not ${expected}`));
    };
    const [carriage, arm, roller] = NAMES;
    isAt(arm, [1, 1, -0.25]); // forward is X, up is Y, left is -Z
    placePart(robot.parts.get(arm), Math.PI / 2);
    isAt(arm, [0.5, 1.5, -0.25]);
    placePart(robot.parts.get(carriage), 0.2);
    isAt(roller, [0.5, 1.7, -0.25]);

    placePart(robot.parts.get(roller), 1);
    isAt(roller, [0.5, 1.7, -0.25]); // nobody chose how it moves
    setMotion(robot.parts.get(roller), { motion: "linear", axis: [1, 0, 0] });
    placePart(robot.parts.get(arm), 0);
    placePart(robot.parts.get(roller), 1);
    isAt(roller, [2, 1.2, -0.25]);

    await assert.rejects(loadRobotFolder({ ...files, "model_1.glb": undefined }, folder), /model_1\.glb: The file is missing/);
});
