// The games of the field simulation: the rules of 2023, its human players, the clock, and that another game needs only its
// own folder.
import assert from "node:assert/strict";
import { test } from "node:test";
import { NODES } from "../src/games/2023/field.ts";
import { CHARGED_UP } from "../src/games/2023/index.ts";
import { createReferee } from "../src/games/2023/referee.ts";
import { GAMES, gameOf } from "../src/games/registry.ts";
import { poseFor } from "../src/games/sides.ts";
import { createMatch } from "../src/simulation/match.ts";
import { createWorld } from "../src/simulation/world.ts";
import { add, scaled, turned } from "../src/simulation/vectors.ts";
import { DRIVER, EMPTY, RAPIER, meshOf, run, standing, worldOf } from "./simulated-robot.js";

const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not about ${expected}`);
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };

/* ---- Rules. A scene says where everything is, so these need no physics ---- */
const pieceAt = (node, kind = node.kind, others) => {
    const { x, y, z } = node.place;
    const above = { cone: node.kind === "cone" ? -0.05 : 0.16, cube: 0.12 }[kind]; // a cone on a pole has its tip above the pole
    return { kind, position: { x, y: y + above, z }, rotation: UPRIGHT, speed: 0, isOnRobot: false, ...others };
};
const nodeOf = (row, column, alliance = "blue") => NODES.find((node) => node.alliance === alliance && node.row === row && node.column === column);
const LEVEL = [[{ position: { x: 0, y: 0, z: 0 }, rotation: UPRIGHT }], [{ position: { x: 0, y: 0, z: 0 }, rotation: UPRIGHT }]];
// A robot whose middle is at these view coordinates.
const robotAt = (x, z, y = 0) => ({
    alliance: "blue", position: { x, y, z }, rotation: UPRIGHT,
    corners: [-0.4, 0.4].flatMap((ahead) => [-0.4, 0.4].map((aside) => ({ x: x + ahead, y, z: z + aside }))),
});
const MIDFIELD = robotAt(0, 3);
const scene = (changes) => ({ period: "teleop", isEndgame: false, pieces: [], robot: MIDFIELD, moving: LEVEL, ...changes });
// The points that these scenes give, one after the other.
function scored(...scenes) {
    const referee = createReferee();
    for (const changes of scenes) referee.watch(scene(changes));
    return Object.fromEntries(referee.score("blue").lines);
}

test("each row counts more in autonomous", () => {
    const pieces = [pieceAt(nodeOf("top", 0)), pieceAt(nodeOf("middle", 1)), pieceAt(nodeOf("bottom", 2), "cone")];
    assert.deepEqual(scored({ pieces }), { "Top row": 5, "Middle row": 3, "Bottom row": 2 });
    assert.deepEqual(scored({ period: "auto", pieces }), { "Top row": 6, "Middle row": 4, "Bottom row": 3 });
    // A piece that came in autonomous keeps its points, as long as it stays.
    assert.deepEqual(scored({ period: "auto", pieces: pieces.slice(0, 1) }, { pieces }), { "Top row": 6, "Middle row": 3, "Bottom row": 2 });
    assert.deepEqual(scored({ period: "auto", pieces }, { pieces: [] }), {});
});

test("a piece counts only on the right node, at rest, and without the robot", () => {
    const [pole, shelf, floor] = [nodeOf("top", 0), nodeOf("top", 1), nodeOf("bottom", 0)];
    assert.deepEqual(scored({ pieces: [pieceAt(pole, "cube")] }), {});
    assert.deepEqual(scored({ pieces: [pieceAt(shelf, "cone")] }), {});
    assert.deepEqual(scored({ pieces: [pieceAt(floor, "cube")] }), { "Bottom row": 2 });
    assert.deepEqual(scored({ pieces: [pieceAt(pole, "cone", { speed: 1 })] }), {});
    assert.deepEqual(scored({ pieces: [pieceAt(pole, "cone", { isOnRobot: true })] }), {});
    // It leans beside the pole.
    const { place } = pole;
    assert.deepEqual(scored({ pieces: [pieceAt(pole, "cone", { position: { ...place, z: place.z + 0.12 } })] }), {});
    // The red alliance gets its own points.
    const referee = createReferee();
    referee.watch(scene({ pieces: [pieceAt(nodeOf("top", 0, "red"))] }));
    assert.equal(referee.score("red").total, 5);
    assert.equal(referee.score("blue").total, 0);
});

test("a piece that is shaken on its node keeps its points, and those of autonomous", () => {
    const pieces = [pieceAt(nodeOf("top", 0))];
    assert.deepEqual(scored({ period: "auto", pieces }, { pieces: [{ ...pieces[0], speed: 1 }] }, { pieces }), { "Top row": 6 });
});

test("three in a row are a link, and no piece counts twice", () => {
    const row = (...columns) => ({ pieces: columns.map((column) => pieceAt(nodeOf("top", column))) });
    assert.equal(scored(row(0, 1)).Links, undefined);
    assert.equal(scored(row(3, 4, 5)).Links, 5);
    assert.equal(scored(row(0, 1, 2, 3, 4)).Links, 5);
    assert.equal(scored(row(0, 1, 2, 4, 5, 6)).Links, 10);
});

test("leaving the community counts once, and only in autonomous", () => {
    const inside = robotAt(-6, 1);
    const away = robotAt(-1, 1);
    assert.deepEqual(scored({ period: "auto", robot: inside }, { period: "auto", robot: away }, { robot: inside }), { "Left the community": 3 });
    assert.deepEqual(scored({ robot: inside }, { robot: away }), {});
    assert.deepEqual(scored({ period: "auto", robot: away }), {}, "a robot that started outside did not leave");
    assert.deepEqual(scored({ robot: inside, isEndgame: true }), { Parked: 2 });
    assert.deepEqual(scored({ robot: inside }), {}, "it parks only at the end");
});

test("the charge station counts more when it is level", () => {
    const robot = robotAt(-4.385, 1.265, 0.23);
    const tilt = (angle) => [[{ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: Math.sin(angle / 2), w: Math.cos(angle / 2) } }], LEVEL[1]];
    assert.deepEqual(scored({ robot, isEndgame: true }), { "Charge station, level": 10 });
    assert.deepEqual(scored({ robot, isEndgame: true, moving: tilt(0.2) }), { "Charge station": 6 });
    assert.deepEqual(scored({ period: "auto", robot }, {}), { "Charge station, autonomous": 12 });
});

test("the score stays as it was at the end of the match", () => {
    const pieces = [pieceAt(nodeOf("top", 0))];
    assert.deepEqual(scored({ pieces }, { period: "over", pieces: [] }), { "Top row": 5 });
});

/* ---- The clock ---- */
test("a match goes from autonomous to the end, and enables the robot by itself", () => {
    const match = createMatch(CHARGED_UP.times);
    const station = { isEnabled: false, mode: "teleop", alliance: "red" };
    const at = (seconds) => {
        match.step(seconds);
        const { isEnabled, mode } = match.control(station);
        return [match.state().period, isEnabled, mode, match.state().isEndgame];
    };
    assert.deepEqual(at(100), ["practice", false, "teleop", false]);
    match.start();
    assert.deepEqual(at(1), ["auto", true, "autonomous", false]);
    assert.deepEqual(at(14), ["pause", false, "autonomous", false]);
    assert.deepEqual(at(3), ["teleop", true, "teleop", false]);
    assert.equal(match.state().left, 135);
    assert.deepEqual(at(105), ["teleop", true, "teleop", true]);
    assert.deepEqual(at(30), ["over", false, "teleop", true]);
    match.practice();
    assert.deepEqual(at(1), ["practice", false, "teleop", false]);
});

/* ---- Human players ---- */
test("human players put a piece on a shelf only if it is free, until they have no more", () => {
    const world = worldOf(DRIVER, { x: 8.27, y: 4, heading: 0 }, { game: { ...EMPTY, stock: { cone: 2, cube: 0 } } });
    const shelf = "blue-near";
    world.give(shelf, "cone");
    world.give(shelf, "cone");
    world.give(shelf, "cube");
    const { pieces, stock, ready } = run(world, DRIVER, 0.7);
    assert.equal(pieces.length, 1);
    assert.deepEqual(stock, { cone: 1, cube: 0 });
    assert.ok(!ready.includes(shelf) && ready.includes("blue-far"), ready.join());
    assert.ok(pieces[0].position.x > 7.9 && pieces[0].position.y > 0.946, "it is not on the shelf at the other end of the field");
    world.give("blue-far", "cone");
    assert.deepEqual(run(world, DRIVER, 0.1).ready, ["red-near", "red-far", "red-chute"], "each alliance has its own");
    assert.deepEqual(world.state().pieces.length, 2);
    world.free();
});

test("an empty shelf is filled again by itself, if that is wanted", () => {
    const world = worldOf(DRIVER, { x: 8.27, y: 4, heading: 0 }, { game: EMPTY });
    world.setRefill("cone");
    assert.equal(run(world, DRIVER, 0.5).pieces.length, 2);
    assert.equal(run(world, DRIVER, 0.5).pieces.length, 2);
    world.free();
});

for (const kind of ["cone", "cube"]) test(`a ${kind} slides down the chute onto the field`, () => {
    const world = worldOf(DRIVER, { x: 3, y: 1, heading: 0 }, { game: EMPTY });
    world.give("blue-chute", kind);
    const { position } = run(world, DRIVER, 3).pieces[0];
    assert.ok(position.y < 0.2, `it is ${position.y} m up`);
    assert.ok(position.z > -4.005 && position.x > 4, `it is at ${position.x}, ${position.z}`);
    world.free();
});

test("in the world, a cone on a pole scores, and a match starts from nothing", () => {
    const { place } = nodeOf("middle", 3);
    const cone = { ...standing("cone", place.x, place.z), position: { ...place, y: place.y + 0.1 } };
    const game = { ...EMPTY, staged: [cone] };
    const world = worldOf(DRIVER, { x: 4, y: 7, heading: 0 }, { game });
    assert.equal(run(world, DRIVER, 1.5).score.blue.total, 3);
    near(world.state().pieces[0].position.y, place.y - 0.12, 0.05); // the pole is inside the cone
    world.startMatch({ x: 4, y: 7, heading: 0 });
    const { match, score } = run(world, DRIVER, 1.5);
    assert.equal(match.period, "auto");
    assert.equal(score.blue.total, 4);
    world.free();
});

/* ---- Other games ---- */
test("the red side is mirrored or turned around, as the game says", () => {
    const pose = { x: 2, y: 1, heading: 30 };
    const field = { length: 16, width: 8 };
    assert.deepEqual(poseFor("blue", pose, { ...field, symmetry: "mirrored" }), pose);
    assert.deepEqual(poseFor("red", pose, { ...field, symmetry: "mirrored" }), { x: 14, y: 1, heading: 150 });
    assert.deepEqual(poseFor("red", pose, { ...field, symmetry: "rotated" }), { x: 14, y: 7, heading: 210 });
});

test("every game has what the simulation needs", () => {
    assert.equal(new Set(GAMES.map(({ id }) => id)).size, GAMES.length);
    assert.equal(gameOf("a game that is gone"), CHARGED_UP);
    assert.equal(gameOf(""), CHARGED_UP);
    for (const { kinds, staged, stock, stations, field, moving } of GAMES) {
        for (const kind of [...staged.map((piece) => piece.kind), ...Object.keys(stock), ...stations.flatMap((station) => station.kinds)]) assert.ok(kinds[kind], kind);
        for (const { solids, outlines, looks, held } of Object.values(kinds)) {
            near(solids.reduce((sum, { share }) => sum + share, 0), 1, 1e-9);
            assert.ok(outlines.length && looks.length);
            near(held.into.x * held.along.x + held.into.y * held.along.y + held.into.z * held.along.z, 0, 1e-9);
        }
        for (const { position: { x, z } } of staged) assert.ok(Math.abs(x) < field.length / 2 && Math.abs(z) < field.width / 2);
        for (const { looks, rest } of moving) assert.equal(looks.length, rest.length);
    }
});

// So the tags are at the right ends of the model, and cameras can see them.
test("the AprilTags of every field are on something, and nothing is in front of them", () => {
    for (const game of GAMES) {
        const { vertices, indices } = meshOf(game);
        const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
        world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices));
        world.step();
        for (const { id, position, rotation } of game.field.tags) {
            const out = turned(rotation, { x: 1, y: 0, z: 0 });
            const hit = world.castRay(new RAPIER.Ray(add(position, scaled(out, 0.5)), scaled(out, -1)), 1, true);
            assert.ok(Math.abs(hit?.timeOfImpact - 0.5) < 0.02, `tag ${id} of ${game.year}`);
        }
        world.free();
    }
});

test("a robot can drive on every field, and points are only counted where the rules are known", () => {
    for (const game of GAMES) {
        const world = createWorld(RAPIER, { game: { ...game, staged: [] }, mesh: meshOf(game), robot: DRIVER, start: { x: 2, y: 6.5, heading: 0 } });
        const { pose, robot, score } = run(world, DRIVER, 1, { stick: [0, -0.5, 0] });
        assert.ok(pose.x > 2.5, `${game.year}: it is at ${pose.x} m`);
        near(robot.position.y, 0, 0.01);
        assert.equal(score === null, game.createReferee === null);
        world.free();
    }
});

test("the bumps of 2026 lift a robot, and a trench does not", () => {
    const game = gameOf("2026");
    const highest = (y) => {
        const world = createWorld(RAPIER, { game, mesh: meshOf(game), robot: DRIVER, start: { x: 2.6, y, heading: 0 } });
        let height = 0;
        const { pose } = run(world, DRIVER, 2.5, { stick: [0, -0.7, 0], onStep: (state) => { height = Math.max(height, state.robot.position.y); } });
        assert.ok(pose.x > 5.8, `it is at ${pose.x} m`);
        world.free();
        return height;
    };
    near(highest(5.56), 0.15, 0.05);
    near(highest(0.645), 0, 0.01);
});

// The smallest game there can be: a ball counts behind a line.
const ROLL_BALL = {
    id: "roll-ball", name: "Roll ball", year: 2000,
    field: { length: 10, width: 6, symmetry: "rotated", model: null, leftOut: [], solids: [], looks: [], tags: [], walls: [{ shape: "box", size: { x: 1, y: 2, z: 6 }, at: { x: 5.5, y: 1, z: 0 } }] },
    kinds: { ball: {
        label: "ball", mass: 0.3, friction: 0.5, bounce: 0.3, stiffness: 2000, solids: [{ shape: "ball", radius: 0.1, share: 1 }], outlines: [{ shape: "ball", radius: 0.1 }],
        held: { into: { x: 1, y: 0, z: 0 }, along: { x: 0, y: 1, z: 0 }, at: { x: 0, y: 0, z: 0 } }, looks: [{ shape: "ball", radius: 0.1, color: 0xff0000 }],
    } },
    staged: [{ kind: "ball", position: { x: 1, y: 0.1, z: 0 }, rotation: UPRIGHT }], stock: {}, moving: [], stations: [],
    times: { auto: 5, pause: 1, teleop: 20, endgame: 5 },
    createReferee() {
        let count = 0;
        return {
            watch({ pieces }) { count = pieces.filter(({ position }) => position.x > 2).length; },
            score: (alliance) => ({ total: alliance === "blue" ? count : 0, lines: [], counts: [] }),
            reset() { count = 0; },
        };
    },
};

test("another game needs only its own description", () => {
    const world = createWorld(RAPIER, { game: ROLL_BALL, mesh: null, robot: DRIVER, start: { x: 5, y: 3, heading: 0 } });
    assert.equal(run(world, DRIVER, 0.3).score.blue.total, 0);
    const { pieces: [ball], score } = run(world, DRIVER, 2.5, { stick: [0, -0.5, 0] });
    assert.equal(score.blue.total, 1);
    assert.ok(ball.position.x < 5, "it left the field");
    world.free();
});
