// The mates.json of a robot folder: directions, limits and relations from the CAD.
import test from "node:test";
import assert from "node:assert/strict";
import { attachParts } from "../src/preview/attachments.ts";
import { loadRobotFolder, placePart, posedCorners } from "../src/preview/model-loader.ts";
import { parseMates } from "../src/preview/mates.ts";
import { poseOf, statePoses } from "../src/preview/pose.ts";
import { parseRobotFolder } from "../src/preview/robot-folder.ts";

const HALF = Math.SQRT1_2;
const AHEAD = [0, HALF, 0, HALF]; // turns Z to X
const LEFT = [-HALF, 0, 0, HALF]; // turns Z to Y
const NONE = [0, 0, 0, 1];
const frame = (position, quaternion = NONE) => ({ position, quaternion });
const files = (count) => Array.from({ length: count }, (_, index) => `model_${index}.glb`);
const close = (actual, expected) => actual.forEach((n, index) => assert.ok(Math.abs(n - expected[index]) < 1e-9, `${actual} is not ${expected}`));

// A mate that is at its zero in the exported pose. Every body is at the origin.
const mate = (id, bodies, kind, at, limits = null) =>
    ({ id, name: id, type: "any", bodies, frameInRobot: at, frameInBodies: [at, at], degreesOfFreedom: [{ kind, axis: "z", limits }] });
const body = (index, parent, parentMate) =>
    ({ id: `b${index}`, file: `model_${index}.glb`, name: `Part ${"ABCDEF"[index]}`, parent, parentMate, poseInRobot: frame([0, 0, 0]) });
const FRAME = { id: "f", file: "model.glb", name: "Frame", parent: null, parentMate: null, poseInRobot: frame([0, 0, 0]) };
const contents = (bodies, mates, relations = []) =>
    ({ formatVersion: 1, robot: "Bot", units: { length: "meter", angle: "radian" }, bodies: [FRAME, ...bodies], mates, relations });
const parse = (value, count) => parseMates(JSON.stringify(value), files(count));
const relation = (mates, ratio, type = "linear") => ({ name: `R ${mates}`, type, mates, ratio });

// An arm that carries a telescope, which has three stages and a wrist, as in a real export.
const telescope = (ratios = [1, 1]) => contents(
    [body(0, "f", "pivot"), body(1, "b0", "s1"), body(2, "b1", "s2"), body(3, "b2", "s3"), body(4, "b3", "wrist")],
    [
        mate("s1", ["b0", "b1"], "translation", frame([0, 0, 1]), [0, 0.5]),
        mate("s2", ["b1", "b2"], "translation", frame([0, 0, 1]), [0, null]),
        mate("s3", ["b2", "b3"], "translation", frame([0, 0, 1]), [0, 0.6]),
        mate("pivot", ["f", "b0"], "rotation", frame([0, 0, 1], LEFT)),
        mate("wrist", ["b3", "b4"], "rotation", frame([0, 0, 2], LEFT)),
    ],
    // The relations are not in order, and one names its mates the other way round.
    [relation(["s3", "s2"], 1 / ratios[1]), relation(["s1", "s2"], ratios[0])],
);

test("mates say how parts move, in the direction of their frames", () => {
    const { parts, gaps } = parse(telescope(), 5);
    assert.deepEqual(gaps, []);
    assert.deepEqual(parts.map(({ name, parent, motion }) => [name, parent, motion]), [
        ["Part A", null, "rotational"], ["Part B", 0, "linear"], ["Part C", 1, "linear"], ["Part D", 2, "linear"], ["Part E", 3, "rotational"]]);
    close(parts[0].axis, [0, 1, 0]);
    close(parts[0].pivot, [0, 0, 1]);
    close(parts[1].axis, [0, 0, 1]);

    // A slide at 30 degrees, which is along no axis.
    const angle = Math.PI / 6;
    const slanted = parse(contents([body(0, "f", "s")], [mate("s", ["f", "b0"], "translation", frame([0, 0, 0], [0, Math.sin(angle), 0, Math.cos(angle)]))]), 1);
    close(slanted.parts[0].axis, [Math.sin(2 * angle), 0, Math.cos(2 * angle)]);
});

test("a mate that names the part first moves it the other way", () => {
    const [part] = parse(contents([body(0, "f", "s")], [mate("s", ["b0", "f"], "translation", frame([0, 0, 0], AHEAD), [0, 1])]), 1).parts;
    close(part.axis, [-1, 0, 0]);
    close(part.limits, [0, 1]);
});

test("limits are measured from the exported pose", () => {
    const slide = mate("s", ["f", "b0"], "translation", frame([0, 0, 0.2]), [0, 1]);
    slide.frameInBodies = [frame([0, 0, 0]), frame([0, 0, 0.2])]; // exported 0.2 m out
    close(parse(contents([body(0, "f", "s")], [slide]), 1).parts[0].limits, [-0.2, 0.8]);

    const turned = (degrees) => [0, 0, Math.sin(degrees * Math.PI / 360), Math.cos(degrees * Math.PI / 360)];
    const hinge = (limits, degrees) => {
        const result = mate("h", ["f", "b0"], "rotation", frame([0, 0, 0]), limits);
        result.frameInBodies = [frame([0, 0, 0]), frame([0, 0, 0], turned(degrees))];
        return parse(contents([body(0, "f", "h")], [result]), 1).parts[0].limits;
    };
    close(hinge([0, Math.PI], 90), [-Math.PI / 2, Math.PI / 2]);
    close(hinge([Math.PI, 1.5 * Math.PI], 225), [-Math.PI / 4, Math.PI / 4]); // more than half a turn
});

test("stages follow the one closest to the frame, in proportion", () => {
    const { parts } = parse(telescope([2, 0.5]), 5);
    assert.deepEqual(parts.map(({ follows }) => follows), [null, null, { part: 1, ratio: 2 }, { part: 1, ratio: 1 }, null]);
    assert.deepEqual(parts[1].limits, [0, 0.5]);
    // The third stage ends first: it moves 3 m for each meter of the first one.
    close(parse(telescope([2, 1.5]), 5).parts[1].limits, [0, 0.2]);
});

test("what the preview cannot show is named", () => {
    const linkage = contents([body(0, "f", "crank"), body(1, "b0", "rod")], [
        mate("crank", ["f", "b0"], "rotation", frame([0, 0, 0], LEFT)), mate("rod", ["b0", "b1"], "rotation", frame([1, 0, 0], LEFT)),
        mate("loop", ["b1", "f"], "rotation", frame([2, 0, 0], LEFT)),
    ], [relation(["crank", "rod"], 2, "gear")]);
    const { gaps, parts } = parse(linkage, 2);
    assert.equal(gaps.length, 2);
    assert.match(gaps[0], /"loop" closes a linkage/);
    assert.match(gaps[1], /relation "R crank,rod" is not supported/);
    assert.deepEqual(parts.map(({ follows }) => follows), [null, null]);
});

test("a part that is fastened, or free in several ways, has no joint", () => {
    const mates = [mate("a", ["f", "b0"], "rotation", frame([0, 0, 0])), mate("b", ["f", "b1"], "rotation", frame([0, 0, 1]))];
    mates[0].degreesOfFreedom = [];
    mates[1].degreesOfFreedom.push({ kind: "translation", axis: "z", limits: null });
    const { parts } = parse(contents([body(0, "f", "a"), body(1, "f", "b"), body(2, null, null)], mates), 3);
    assert.deepEqual(parts.map(({ motion, pivot }) => [motion, pivot]), [[null, [0, 0, 0]], [null, [0, 0, 1]], [null, null]]);
});

test("a damaged file is refused with its reason", () => {
    const good = telescope();
    const cases = [
        [{ ...good, formatVersion: 2 }, /newer version/], [{ ...good, formatVersion: undefined }, /unknown format version/],
        [{ ...good, units: { length: "inch", angle: "radian" } }, /units/], [{ ...good, mates: null }, /mates must be a list/],
        [{ ...good, mates: [] }, /mate of body "Part A" is missing/], [{ ...good, bodies: good.bodies.slice(0, 3) }, /two bodies|no body for/],
        [{ ...good, bodies: [{ ...FRAME, poseInRobot: {} }] }, /position and a quaternion/], [[], /list of mates/],
    ];
    for (const [value, message] of cases) assert.throws(() => parse(value, 5), message);
    assert.throws(() => parseMates("{", []), Error);
});

const COMPONENT = { zeroedRotations: [], zeroedPosition: [0, 0, 0] };
const config = (count) => JSON.stringify({ name: "Bot", rotations: [], position: [0, 0, 0], components: Array(count).fill(COMPONENT) });
const folderOf = (value, count) => parseRobotFolder(config(count), "", JSON.stringify(value));

// A .glb with one node and nothing to draw.
function glb() {
    let json = JSON.stringify({ asset: { version: "2.0" }, scenes: [{ nodes: [0] }], nodes: [{ name: "Node" }] });
    json += " ".repeat(-json.length & 3);
    const bytes = new Uint8Array(20 + json.length);
    [0x46546c67, 2, bytes.length, json.length, 0x4e4f534a].forEach((n, index) => new DataView(bytes.buffer).setUint32(index * 4, n, true));
    bytes.set(new TextEncoder().encode(json), 20);
    return bytes.buffer;
}
const load = (joints) => loadRobotFolder(
    Object.fromEntries(["model.glb", ...files(joints.length)].map((name) => [name, glb()])), { body: { turns: [], position: [0, 0, 0] }, joints });
// In the view's coordinates, which have Y up.
const positionsOf = (robot) => {
    robot.root.updateMatrixWorld();
    return [...robot.parts.values()].map(({ node }) => node.matrixWorld.elements.slice(12, 15).map((n) => Math.round(n * 1000) / 1000 + 0));
};

test("one joint moves all stages of a telescope, each by its own distance", async () => {
    const { joints } = folderOf(telescope([2, 0.5]), 5);
    const robot = await load(attachParts(joints, {}));
    placePart(robot.parts.get("Part B"), 0.1);
    assert.deepEqual(positionsOf(robot).map(([, y]) => y), [0, 0.1, 0.3, 0.4, 0.4]);
    placePart(robot.parts.get("Part A"), Math.PI / 2); // about (0, 1, 0) in the view: the telescope points to the front
    const [, first, second, third] = positionsOf(robot);
    assert.deepEqual([first, second, third].map(([x]) => x), [-0.9, -0.7, -0.6]);
    assert.deepEqual(posedCorners(robot, new Map([["Part B", 0.1]])), []); // nothing to draw here
});

test("a subsystem is linked to the leading stage", () => {
    const model = { joints: attachParts(folderOf(telescope(), 5).joints, {}) };
    const subsystem = (id, jointName) => ({ id, name: id, kind: "subsystem", unitBasis: "m", visualization: { jointName } });
    const [leader, follower] = statePoses([subsystem("a", "Part B"), subsystem("b", "Part C")], {}, model);
    assert.equal(leader.joint, "Part B");
    assert.equal(follower.joint, null);
    assert.equal(follower.pose.text, 'Part "Part C" slides together with Part B');
    const substate = (setpoint) => ({ source: "template", templateId: "talonfx.position_voltage", params: { setpoint } });
    const pose = poseOf(subsystem("a", "Part B"), substate(0.9), undefined, model);
    assert.deepEqual([pose.value, pose.limited], [0.5, true]);
});

test("stages still follow, or stop following, when the user changes what a part sits on", async () => {
    const { joints } = folderOf(telescope(), 5);
    const followsAfter = (changes) => attachParts(joints, changes).map(({ follows, isStage }) => [follows?.name ?? null, isStage]);
    // The first stage's joint moves the arm now, so the arm leads.
    assert.deepEqual(followsAfter({ "Part A": { parent: "Part B" } }).map(([name]) => name), [null, null, "Part A", "Part A", null]);
    // The second stage's joint moves the first one, so nothing leads any more.
    assert.deepEqual(followsAfter({ "Part B": { parent: "Part C" } }).map(([name]) => name), [null, null, null, null, null]);
    // A leading part cannot be a stage of another one, and a stage follows only the part that it is on.
    assert.deepEqual(followsAfter({ "Part B": { parent: "Part D", isStage: true } })[1], [null, false]);
    assert.deepEqual(followsAfter({ "Part C": { parent: "Part B", isStage: true } })[2], [null, true]);

    // Nothing can wait for itself, whatever one part is put on.
    for (const { name } of joints) for (const { name: parent } of joints) for (const isStage of [false, true]) {
        if (name === parent) continue;
        const robot = await load(attachParts(joints, { [name]: { parent, isStage } }));
        for (const part of robot.parts.values()) placePart(part, 0.1);
        assert.ok(positionsOf(robot).flat().every(Number.isFinite));
    }
});
