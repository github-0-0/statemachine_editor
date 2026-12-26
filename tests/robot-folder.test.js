// Robot folders of AdvantageScope, such as FRCShaper exports.
import test from "node:test";
import assert from "node:assert/strict";
import { attachParts, possibleParents } from "../src/preview/attachments.ts";
import { arrangeParts, loadRobotFolder, placePart, posedCorners, setMotion } from "../src/preview/model-loader.ts";
import { parseRobotFolder } from "../src/preview/robot-folder.ts";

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
        { name: NAMES[0], parent: null, motion: "linear", axis: [0, 1, 0], pivot: null, limits: null, follows: null },
        { name: NAMES[1], parent: NAMES[0], motion: "rotational", axis: [0, 0, 1], pivot: [0.5, 1, -0.25], limits: null, follows: null },
        { name: NAMES[2], parent: NAMES[1], motion: null, axis: null, pivot: null, limits: null, follows: null },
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

// Seen in a real export of a telescope: the last stage hung on the end effector, which was fastened to the frame.
const joint = (name, parent, motion = null, axis = null, pivot = null) => ({ name, parent, motion, axis, pivot, limits: null });
const TELESCOPE = [
    joint("Claw", null), joint("Arm", null, "rotational", [0, 0, 1], [0, 0, 0]),
    joint("Stage 1", "Arm", "linear", [1, 0, 0], [0, 0, 0]), joint("Stage 2", "Claw", "rotational", [0, 0, 1], [3, 0, 0]),
];
const FIXED = { Claw: { parent: "Stage 2" }, "Stage 2": { parent: "Stage 1", isStage: true } };

test("the user can change what a part sits on", () => {
    const shown = (joints) => joints.map(({ name, parent, motion, axis, pivot, isStage }) => [name, parent, motion, axis?.join(), pivot?.join(), isStage]);
    const [claw, arm, first, second] = shown(attachParts(TELESCOPE, FIXED));
    assert.deepEqual(claw, ["Claw", "Stage 2", "rotational", "0,0,-1", "3,0,0", false], "the joint does not move the claw now");
    assert.deepEqual(second, ["Stage 2", "Stage 1", null, undefined, undefined, true]);
    assert.deepEqual([arm, first], shown(attachParts(TELESCOPE, {})).slice(1, 3));

    // One change is enough to turn the joint round, and then the last stage is loose.
    assert.deepEqual(shown(attachParts(TELESCOPE, { Claw: { parent: "Stage 2" } }))[3], ["Stage 2", null, null, undefined, undefined, false]);
    assert.deepEqual(attachParts(TELESCOPE, { Claw: { parent: "Gone" }, Gone: { parent: null } }), attachParts(TELESCOPE, {}));
    const circle = attachParts(TELESCOPE, { Arm: { parent: "Stage 2" }, "Stage 2": { parent: "Stage 1", isStage: true } });
    assert.deepEqual(circle.map(({ parent, isStage }) => [parent, isStage]), [[null, false], [null, false], [null, false], [null, false]]);

    assert.deepEqual(possibleParents(TELESCOPE, {}, "Claw"), ["Arm", "Stage 1", "Stage 2"]);
    assert.deepEqual(possibleParents(TELESCOPE, FIXED, "Arm"), ["Stage 1"]);
});

test("a changed robot moves in one piece, with its stages", async () => {
    const files = Object.fromEntries([["model.glb", [0, 0, 0]], ["model_0.glb", [3, 0, 1]], ["model_1.glb", [0, 0, 0]], ["model_2.glb", [1, 0, 0]], ["model_3.glb", [2, 0, 0]]]
        .map(([file, at]) => [file, glb("Node", at)]));
    const robot = await loadRobotFolder(files, { body: { turns: [], position: [0, 0, 0] }, joints: attachParts(TELESCOPE, {}) });
    const place = (name, value) => placePart(robot.parts.get(name), value);
    const positions = () => {
        robot.root.updateMatrixWorld();
        return [...robot.parts.values()].map(({ node }) => node.children[0].matrixWorld.elements.slice(12, 14).map((n) => Math.round(n * 1000) / 1000 + 0));
    };
    const atRest = [[3, 1], [0, 0], [1, 0], [2, 0]];
    assert.deepEqual(positions(), atRest);
    place("Stage 1", 0.5);
    assert.deepEqual(positions(), [[3, 1], [0, 0], [1.5, 0], [2, 0]]);

    arrangeParts(robot, attachParts(TELESCOPE, FIXED));
    assert.deepEqual(positions(), atRest, "changing what a part sits on moved it");
    place("Stage 1", 0.5);
    assert.deepEqual(positions(), [[4, 1], [0, 0], [1.5, 0], [3, 0]]);
    place("Claw", Math.PI / 2);
    assert.deepEqual(positions(), [[5, 0], [0, 0], [1.5, 0], [3, 0]]);
    place("Arm", Math.PI / 2);
    assert.deepEqual(positions(), [[0, 5], [0, 0], [0, 1.5], [0, 3]]);
    assert.equal(posedCorners(robot, new Map([["Stage 1", 0.5]])).length, 0); // these files have nothing to draw

    arrangeParts(robot, attachParts(TELESCOPE, {}));
    assert.deepEqual(positions(), atRest);
});
