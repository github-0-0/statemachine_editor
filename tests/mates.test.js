// The mates.json of a robot folder: directions, limits and relations from the CAD.
import test from "node:test";
import assert from "node:assert/strict";
import { attachParts } from "../src/preview/attachments.ts";
import { loadRobotFolder, placePart, posedCorners } from "../src/preview/model-loader.ts";
import { parseMates } from "../src/preview/mates.ts";
import { measureConstants } from "../src/preview/part-masses.ts";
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
    const bodies = [body(0, "f", "crank"), body(1, "b0", "rod")];
    const mates = [
        mate("crank", ["f", "b0"], "rotation", frame([0, 0, 0], LEFT)), mate("rod", ["b0", "b1"], "rotation", frame([1, 0, 0], LEFT)),
        mate("loop", ["b1", "f"], "rotation", frame([2, 0, 0], LEFT)),
    ];
    const geared = parse(contents(bodies, mates, [relation(["crank", "rod"], 2, "gear")]), 2);
    assert.equal(geared.gaps.length, 1);
    assert.match(geared.gaps[0], /relation "R crank,rod" is not supported/);
    assert.deepEqual(geared.parts.map(({ follows }) => follows), [null, null]);
    assert.deepEqual(geared.loops.map(({ parts }) => parts), [[1, null]]);

    mates[1].degreesOfFreedom.push({ kind: "translation", axis: "z", limits: null });
    const loose = parse(contents(bodies, mates), 2);
    assert.match(loose.gaps[0], /"loop" closes a linkage with a mate that moves in several ways/);
    assert.deepEqual(loose.loops, []);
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
const load = (joints, loops) => loadRobotFolder(
    Object.fromEntries(["model.glb", ...files(joints.length)].map((name) => [name, glb()])), { body: { turns: [], position: [0, 0, 0] }, joints, loops });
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

test("a subsystem can be linked to any stage, by the whole distance of that stage", async () => {
    const { joints } = folderOf(telescope([2, 0.5]), 5); // for each meter of Part B, Part C slides 2 m and Part D 1 m
    const robot = await load(attachParts(joints, {}));
    const subsystem = (id, jointName) => ({ id, name: id, kind: "subsystem", unitBasis: "m", visualization: { jointName },
        substates: [{ id: "up", name: "UP", source: "template", templateId: "talonfx.position_voltage", params: { setpoint: 0.6 } }] });
    for (const [name, index, value] of [["Part B", 1, 0.5], ["Part C", 2, 0.2], ["Part D", 3, 0.15]]) {
        const [{ joint, part, pose }] = statePoses([subsystem("LIFT", name)], { LIFT: "up" }, robot);
        assert.deepEqual([joint, part], ["Part B", name]);
        near([pose.value], [value], name);
        assert.equal(pose.limited, name === "Part B"); // the first stage ends at 0.5 m
        placePart(robot.parts.get(joint), pose.value);
        near([positionsOf(robot)[index][1]], [Math.min(0.6, name === "Part B" ? 0.5 : 1)], `${name} is up`);
    }

    const far = poseOf(subsystem("LIFT", "Part C"), subsystem("LIFT", "Part C").substates[0], 9, robot);
    near([far.value], [0.5], "the limit of the first stage");
    assert.equal(far.limited, true);

    const [, second] = statePoses([subsystem("a", "Part B"), subsystem("b", "Part C")], {}, robot);
    assert.equal(second.pose.text, 'Part "Part C" moves with Part B, which is already used by a');
});

test("a stage that the user chose can be linked too", () => {
    const slide = (name, parent, isStage) => ({ name, parent, isStage, motion: isStage ? null : "linear", axis: isStage ? null : [0, 1, 0], pivot: [0, 0, 0], limits: null });
    const model = { joints: [slide("First", null, false), slide("Second", "First", true), slide("Third", "Second", true)] };
    const subsystem = { id: "a", name: "a", unitBasis: "m", visualization: { jointName: "Third", offset: 0.9 } };
    const [{ joint, pose }] = statePoses([subsystem], {}, model);
    assert.equal(joint, "First");
    near([pose.value], [0.3], "each stage slides a third");

    const unknown = { joints: [{ ...model.joints[0], motion: null, axis: null }, model.joints[1]] };
    assert.match(statePoses([{ ...subsystem, visualization: { jointName: "Second" } }], {}, unknown)[0].pose.text, /slides out with First/);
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

// A 4-bar in the plane that is seen from the left, by its pivots [x, z]. Part A turns about `a` and holds the coupler,
// part C, at `b`. Part B turns about `d` and holds the other end of the coupler at `c`.
function fourBar([a, b, c, d], limits = {}) {
    const hinge = (id, bodies, [x, z]) => mate(id, bodies, "rotation", frame([x, 0, z], LEFT), limits[id] ?? null);
    return contents([body(0, "f", "a"), body(1, "f", "d"), body(2, "b0", "b")],
        [hinge("a", ["f", "b0"], a), hinge("b", ["b0", "b2"], b), hinge("c", ["b1", "b2"], c), hinge("d", ["f", "b1"], d)]);
}
const loadFolder = (value, count) => {
    const { joints, loops } = folderOf(value, count);
    return load(attachParts(joints, {}), loops);
};
// Where a part carries a point of the CAD, given as [x, z].
function carried(robot, name, [x, z]) {
    robot.root.updateMatrixWorld();
    const { elements } = robot.parts.get(name).node.matrixWorld;
    // The parts are turned from Z up to Y up, so the columns are those of the CAD.
    return [0, 1].map((row) => elements[row] * x + elements[8 + row] * z + elements[12 + row]);
}
const near = (actual, expected, message, tolerance = 1e-6) =>
    actual.forEach((n, index) => assert.ok(Math.abs(n - expected[index]) < tolerance, `${message}: ${actual} is not ${expected}`));

test("a 4-bar moves as one, whichever part drives it", async () => {
    const pivots = [[0, 0], [0.1, 0.4], [0.6, 0.5], [0.5, 0]];
    const robot = await loadFolder(fourBar(pivots), 3);
    assert.deepEqual(robot.joints.map(({ linkedWith }) => linkedWith.length), [2, 2, 2]);
    assert.equal(robot.joints[0].limits, null); // the shortest link can turn all the way
    for (const { name, limits: ends } of robot.joints) {
        const limits = ends ?? [-6, 6];
        assert.ok(limits[1] - limits[0] > 1, `${name} moves only in ${limits}`);
        for (const share of [0, 0.2, 0.5, 0.8, 1]) {
            placePart(robot.parts.get(name), limits[0] + share * (limits[1] - limits[0]));
            const place = `${name} at ${share}`;
            near(carried(robot, "Part A", pivots[0]), pivots[0], `${place}, first pivot`);
            near(carried(robot, "Part C", pivots[1]), carried(robot, "Part A", pivots[1]), `${place}, second pivot`);
            near(carried(robot, "Part C", pivots[2]), carried(robot, "Part B", pivots[2]), `${place}, third pivot`, 2e-4);
            near(carried(robot, "Part B", pivots[3]), pivots[3], `${place}, last pivot`);
        }
        placePart(robot.parts.get(name), 0);
        near(positionsOf(robot).flat(), Array(9).fill(0), "at rest");
    }
});

test("the links of a parallel 4-bar turn alike, and its coupler stays level", async () => {
    const robot = await loadFolder(fourBar([[0, 0], [0, 0.4], [0.5, 0.4], [0.5, 0]], { d: [0, 1] }), 3);
    const [a, b, c] = robot.joints;
    near(a.limits, [0, 1], "the limit of the other link", 1e-3);
    near(b.limits, [0, 1], "its own limit", 1e-3);
    near(c.limits, [-1, 0], "the coupler turns back", 1e-3);
    const pose = robot.linkages[0].pose("Part B", 0.7);
    near([pose.get("Part A"), pose.get("Part C")], [0.7, -0.7], "the other parts");
});

test("a crank turns all the way, and pushes a slide", async () => {
    // A crank of 0.1 m and a rod of 0.3 m move a slide along X.
    const flat = (id, bodies, x) => mate(id, bodies, "rotation", frame([x, 0, 0], LEFT));
    const robot = await loadFolder(contents([body(0, "f", "crank"), body(1, "b0", "rod"), body(2, "f", "slide")], [
        flat("crank", ["f", "b0"], 0), flat("rod", ["b0", "b1"], 0.1), mate("slide", ["f", "b2"], "translation", frame([0.4, 0, 0], AHEAD)), flat("pin", ["b1", "b2"], 0.4),
    ]), 3);
    const [crank, , slide] = robot.joints;
    assert.equal(crank.limits, null);
    near(slide.limits, [-0.2, 0], "the slide's travel", 1e-3);
    for (const angle of [0.5, 2, Math.PI, 4, 6, 8, 100, -1, -50]) {
        const expected = 0.1 * Math.cos(angle) + Math.sqrt(0.09 - (0.1 * Math.sin(angle)) ** 2) - 0.4;
        near([robot.linkages[0].pose("Part A", angle).get("Part C")], [expected], `the slide with the crank at ${angle}`);
    }
});

test("a second hinge on the same axis changes nothing", async () => {
    const hinge = (id) => mate(id, ["f", "b0"], "rotation", frame([0, 0, 1], LEFT), [-1, 2]);
    const robot = await loadFolder(contents([body(0, "f", "left")], [hinge("left"), hinge("right")]), 1);
    assert.deepEqual(robot.joints[0].linkedWith, []);
    near(robot.joints[0].limits, [-1, 2], "the limits");
});

test("one subsystem moves a linkage, and others are told so", async () => {
    const robot = await loadFolder(fourBar([[0, 0], [0.1, 0.4], [0.6, 0.5], [0.5, 0]]), 3);
    const subsystem = (id, jointName) => ({ id, name: id, kind: "subsystem", unitBasis: "deg", visualization: { jointName } });
    const [first, second, third] = statePoses([subsystem("x", "Part B"), subsystem("y", "Part C"), subsystem("z", "Part B")], {}, robot);
    assert.deepEqual([first.joint, second.joint, third.joint], ["Part B", null, null]);
    assert.equal(second.pose.text, 'Part "Part C" moves with Part B, which is already used by x');
    assert.equal(third.pose.text, 'Part "Part B" is already used by x');
});

// Stages on an arm, each on the one before, with these limits.
const stack = (limits, relations = []) => contents(
    [body(0, "f", "arm"), ...limits.map((_, index) => body(index + 1, `b${index}`, `s${index}`))],
    [mate("arm", ["f", "b0"], "rotation", frame([0, 0, 0], LEFT)), ...limits.map((ends, index) => mate(`s${index}`, [`b${index}`, `b${index + 1}`], "translation", frame([0, 0, 1]), ends))],
    relations,
);
const heights = (robot) => positionsOf(robot).slice(1).map(([, y]) => y);
const LIFT = (jointName) => ({ id: "LIFT", name: "LIFT", kind: "subsystem", unitBasis: "m", visualization: { jointName },
    substates: [{ id: "up", name: "UP", source: "template", templateId: "talonfx.position_voltage", params: { setpoint: 0.9 } }] });

test("the last stage of a continuous elevator slides first, and then lifts the others", async () => {
    const robot = await loadFolder(stack([[0, 0.3], [0, 0.4], [0, 0.5]]), 4);
    const last = robot.parts.get("Part D");
    assert.deepEqual(last.joint.lifts, ["Part C", "Part B"]);
    near(last.joint.limits, [0, 1.2], "the whole travel");
    for (const [height, expected] of [[0, [0, 0, 0]], [0.5, [0, 0, 0.5]], [0.7, [0, 0.2, 0.7]], [1, [0.1, 0.5, 1]], [1.2, [0.3, 0.7, 1.2]]]) {
        placePart(last, height);
        near(heights(robot), expected, `at ${height}`);
    }
    placePart(robot.parts.get("Part C"), 0.5); // the stage above it stays down
    near(heights(robot), [0.1, 0.5, 0.5], "the middle stage");

    const [{ joint, pose }] = statePoses([LIFT("Part D")], { LIFT: "up" }, robot);
    assert.deepEqual([joint, pose.value, pose.limited], ["Part D", 0.9, false]);
    const [, other] = statePoses([LIFT("Part D"), { ...LIFT("Part B"), id: "x" }], {}, robot);
    assert.match(other.pose.text, /moves with Part D, which is already used by LIFT/);
    assert.equal(posedCorners(robot, new Map([["Part D", 1]])).length, 0); // nothing to draw here
});

test("the stages sit as low as they can, however they were exported", async () => {
    // Exported with the first stage 0.1 m up. The last one counts downward.
    const value = stack([[0, 0.3], [-0.5, 0]]);
    const [, first, second] = value.mates;
    first.frameInBodies = [frame([0, 0, 0.9]), frame([0, 0, 1])];
    const down = frame([0, 0, 1], [1, 0, 0, 0]);
    Object.assign(second, { frameInRobot: down, frameInBodies: [down, down] });
    const robot = await loadFolder(value, 3);
    const last = robot.parts.get("Part C");
    near(last.joint.limits, [-0.7, 0.1], "the travel, downward");
    for (const [height, expected] of [[-0.1, [-0.1, -0.1]], [0, [-0.1, 0]], [0.4, [-0.1, 0.4]], [0.6, [0.1, 0.6]]]) {
        placePart(last, -height);
        near(heights(robot), expected, `at ${height}`);
    }
});

test("only free stages on one line with a hardstop are a continuous elevator", async () => {
    const lifts = async (value) => (await loadFolder(value, 3)).joints.map((joint) => joint.lifts?.length ?? 0);
    assert.deepEqual(await lifts(stack([[0, 0.3], [0, 0.5]])), [0, 0, 1]);
    assert.deepEqual(await lifts(stack([[0, 0.3], [0, null]])), [0, 0, 0], "it never gets to an end");
    assert.deepEqual(await lifts(stack([[0, 0.3], [0, 0.5]], [relation(["s0", "s1"], 1)])), [0, 0, 0], "a relation moves them");
    const crossed = stack([[0, 0.3], [0, 0.5]]);
    crossed.mates[2] = mate("s1", ["b1", "b2"], "translation", frame([0, 0, 1], AHEAD), [0, 0.5]);
    assert.deepEqual(await lifts(crossed), [0, 0, 0], "it slides in another direction");
});

/* ---- Masses ---- */
const POUND = 0.45359237; // kg
const INCH = 0.0254; // m
const weigh = (pounds, center, inertia = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]) =>
    ({ inertial: { mass: pounds * POUND, centerOfMassInRobot: center, inertia }, partsWithoutMass: [] });

// The joints of a robot whose bodies have these masses, in order.
function weighed(value, masses) {
    const bodies = value.bodies.map((other, index) => (index ? { ...other, ...masses[index - 1] } : other));
    const config = JSON.stringify({ name: "Bot", components: masses.map(() => ({})) });
    return parseRobotFolder(config, "", JSON.stringify({ ...value, bodies, units: { ...value.units, mass: "kilogram" } })).joints;
}
const measured = (mechanism, jointName, joints, visualization = {}) =>
    measureConstants({ name: "SUB", simulation: { mechanism, params: {} }, visualization: { jointName, ...visualization } }, joints);

test("an arm weighs what sits on it too, about its own pivot", () => {
    // The pivot is at a height of 1 m and turns about Y.
    const arm = contents([body(0, "f", "pivot"), body(1, "b0", "wrist")],
        [mate("pivot", ["f", "b0"], "rotation", frame([0, 0, 1], LEFT)), mate("wrist", ["b0", "b1"], "rotation", frame([0.5, 0, 1], LEFT))]);
    const about = 12 * POUND * INCH ** 2;
    const joints = weighed(arm, [weigh(3, [10 * INCH, 5, 1], [[7, 0, 0], [0, about, 0], [0, 0, 9]]), weigh(1, [0, 0, 1 + 20 * INCH])]);
    const { params, unweighed } = measured("arm", "Part A", joints);
    assert.deepEqual(unweighed, []);
    // The centers are 10 in ahead of the pivot and 20 in above it.
    assert.deepEqual(params, { cogDistance: Number(Math.hypot(7.5, 5).toPrecision(4)), momentOfInertia: 3 * 100 + 12 + 400 });
    assert.deepEqual(Object.keys(measured("roller", "Part B", joints).params), ["momentOfInertia"]);
    assert.match(measured("elevator", "Part A", joints).problem, /Part A turns, which does not fit/);
});

test("the inertia of a slanted axis uses the whole matrix", () => {
    const slanted = [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)]; // turns X by 45 degrees toward Y
    const pivot = { ...mate("pivot", ["f", "b0"], "rotation", frame([0, 0, 0], slanted)), degreesOfFreedom: [{ kind: "rotation", axis: "x", limits: null }] };
    const unit = POUND * INCH ** 2;
    const joints = weighed(contents([body(0, "f", "pivot")], [pivot]), [weigh(1, [0, 0, 0], [[4 * unit, -unit, 0], [-unit, 4 * unit, 0], [0, 0, 6 * unit]])]);
    assert.equal(measured("roller", "Part A", joints).params.momentOfInertia, 3);
});

test("a stage of an elevator counts by how far it moves", () => {
    const joints = weighed(telescope(), [weigh(50, [0, 0, 1]), weigh(6, [0, 0, 1]), weigh(6, [0, 0, 1]), weigh(6, [0, 0, 1]), weigh(3, [0, 0, 2])]);
    // The wrist sits on the last stage. The arm that carries all of them does not slide.
    assert.deepEqual(measured("elevator", "Part D", joints).params, { carriageMass: 2 + 4 + 6 + 3 });
    assert.deepEqual(measured("elevator", "Part B", joints).params, { carriageMass: 3 * (2 + 4 + 6 + 3) });
});

test("a roller without a joint turns about its own middle", () => {
    const joints = weighed(contents([body(0, null, null)], []), [weigh(2, [3, 0, 0], [[5 * POUND * INCH ** 2, 0, 0], [0, 1, 0], [0, 0, 1]])]);
    const chosen = { motion: "rotational", axis: "x" };
    assert.deepEqual(measured("roller", "Part A", joints, chosen).params, { momentOfInertia: 5 });
    assert.match(measured("arm", "Part A", joints, chosen).problem, /does not say where Part A turns/);
});

test("says what is missing to weigh a subsystem", () => {
    const slide = contents([body(0, "f", "s")], [mate("s", ["f", "b0"], "translation", frame([0, 0, 0]))]);
    const elevator = (mass, part = "Part A") => measured("elevator", part, weighed(slide, [mass]));
    assert.match(elevator({}).problem, /no masses.*0\.5\.0/);
    assert.match(elevator({ inertial: null, partsWithoutMass: ["Bolt"] }).problem, /material in Onshape/);
    assert.match(elevator(weigh(1, [0, 0, 0]), "Part Z").problem, /Choose the part/);
    assert.deepEqual(elevator({ ...weigh(1, [0, 0, 0]), partsWithoutMass: ["Bolt"] }), { params: { carriageMass: 1 }, unweighed: ["Bolt"] });
    assert.throws(() => elevator(weigh(-1, [0, 0, 0])), /mass of body "Part A"/);
});
