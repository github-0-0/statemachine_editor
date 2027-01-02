// The rollers of an intake in the field simulation: they hold a piece only by friction.
import assert from "node:assert/strict";
import { test } from "node:test";
import { spinsOf } from "../src/core/intake.ts";
import { NODES } from "../src/games/2023/field.ts";
import { CONE_KIND, CUBE_KIND } from "../src/games/2023/pieces.ts";
import { nearestTo, reachOf } from "../src/simulation/outlines.ts";
import { COLLECTOR, EMPTY, LIFTER, REACH, liftTo, run, standing, worldOf } from "./simulated-robot.js";

const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not about ${expected}`);
const START = { x: 8.27, y: 4.005, heading: 0 }; // the middle of the field
const clawOf = ({ mechanisms }) => mechanisms.find(({ id }) => id === "claw");
const aheadOf = ({ pieces: [piece], robot }) => piece.position.x - robot.position.x;

/* ---- On the floor ---- */
const collect = (kind, volts) => {
    const world = worldOf(COLLECTOR, START, { game: { ...EMPTY, staged: [standing(kind, 0.85, 0)] } });
    const free = run(world, COLLECTOR, 0.3, { volts: { CLAW: volts } });
    run(world, COLLECTOR, 0.6, { volts: { CLAW: volts }, stick: [0, -0.47, 0] });
    return { world, free, after: run(world, COLLECTOR, 0.6, { volts: { CLAW: volts } }) };
};

for (const kind of ["cone", "cube"]) test(`the rollers pull a ${kind} in, stall while they hold it, and push it out`, () => {
    const { world, free, after } = collect(kind, 3);
    assert.equal(free.touched, 0);
    assert.ok(clawOf(free).speed > 100, "the rollers do not turn freely");
    assert.equal(after.seen, kind);
    assert.equal(world.isPieceHeld(), true);
    assert.ok(Math.abs(clawOf(after).speed) < 5, `a held piece does not stop the rollers: ${clawOf(after).speed}`);
    assert.ok(clawOf(after).current > 60, `they take only ${clawOf(after).current} A`);

    // It comes along.
    const moved = run(world, COLLECTOR, 0.8, { volts: { CLAW: 3 }, stick: [0, 0.47, 0] });
    assert.ok(moved.pose.x < after.pose.x - 0.3, "the robot did not drive");
    near(aheadOf(moved), aheadOf(after), 0.03);

    const out = run(world, COLLECTOR, 0.8, { volts: { CLAW: -4 } });
    assert.equal(out.touched, 0);
    assert.equal(world.isPieceHeld(), false);
    assert.ok(aheadOf(out) > aheadOf(moved) + 0.2, "it was not pushed out");
    world.free();
});

test("rollers that turn outward take nothing", () => {
    const { world, after } = collect("cube", -3);
    assert.equal(after.seen, null);
    assert.ok(aheadOf(after) > 0.65, `it is ${aheadOf(after)} m ahead`);
    world.free();
});

/* ---- In the air ---- */
const lifting = (world, height, claw) => () => ({ LIFT: liftTo(world, height), CLAW: claw });

test("a robot can start with a piece, and holds it as long as its rollers pull", () => {
    const world = worldOf(LIFTER, START, { game: EMPTY, held: "cone" });
    const first = run(world, LIFTER, 1, { volts: lifting(world, 0, 1.5) });
    assert.equal(first.seen, "cone");
    near(aheadOf(first), REACH, 0.01);

    // It stays where it is in the claw.
    const inClaw = ({ pieces: [piece], mechanisms: [lift] }) => piece.position.y - lift.travel;
    const up = run(world, LIFTER, 2, { volts: lifting(world, 1, 1.5) });
    near(up.mechanisms[0].travel, 1, 0.03);
    near(inClaw(up), inClaw(first), 0.002);
    const later = run(world, LIFTER, 2, { volts: lifting(world, 1, 1.5) });
    near(inClaw(later), inClaw(up), 0.0003);
    near(aheadOf(later), aheadOf(up), 0.0003);

    const fallen = run(world, LIFTER, 1, { volts: lifting(world, 1, 0) });
    assert.equal(fallen.touched, 0);
    assert.ok(fallen.pieces[0].position.y < 0.3, "it hangs in the air without a force");
    world.free();
});

test("a reset gives the robot another piece, or none", () => {
    const world = worldOf(LIFTER, START, { game: EMPTY, held: "cone" });
    const held = (kind) => {
        world.reset(START, kind);
        return run(world, LIFTER, 0.3, { volts: lifting(world, 0, 1.5) }).pieces.map((piece) => piece.kind);
    };
    assert.deepEqual(held(null), []);
    assert.deepEqual(held("cone"), ["cone"]);
    assert.equal(world.isPieceHeld(), true);
    world.free();
});

test("a cone that is let go over a pole scores", () => {
    const { place } = NODES.find(({ alliance, row, column }) => alliance === "blue" && row === "middle" && column === 2);
    const start = { x: 8.27 + place.x + REACH + 0.6, y: 4.005 - place.z, heading: 180 };
    const world = worldOf(LIFTER, start, { game: EMPTY, held: "cone" });
    run(world, LIFTER, 1.5, { volts: lifting(world, 0.95, 1.5) });
    // Drives until the claw is over the pole, comes down and lets go.
    for (let i = 0; i < 400 && Math.abs(world.state().pieces[0].position.x - place.x) > 0.02; i++) {
        run(world, LIFTER, 0.02, { volts: lifting(world, 0.95, 1.5), stick: [0, 0.36, 0] });
    }
    run(world, LIFTER, 0.6, { volts: lifting(world, 0.7, 1.5) });
    assert.equal(world.state().score.blue.total, 0, "a cone that the robot holds does not count");
    run(world, LIFTER, 0.4, { volts: lifting(world, 0.7, -2) });
    const { score, pieces: [cone] } = run(world, LIFTER, 1, { volts: lifting(world, 1, -2) });
    assert.deepEqual(score.blue.lines, [["Middle row", 3]]);
    near(cone.position.x, place.x, 0.05);
    world.free();
});

/* ---- Shapes ---- */
test("the nearest place on a piece is exact, also on its round sides", () => {
    const place = { position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
    const [cube] = CUBE_KIND.outlines;
    const beside = nearestTo({ x: 1.2, y: 2, z: 3 }, cube, place);
    near(beside.apart, 0.08, 1e-9);
    assert.deepEqual(beside.normal, { x: 1, y: 0, z: 0 });
    near(nearestTo({ x: 1.1, y: 2, z: 3 }, cube, place).apart, -0.02, 1e-9);

    // Around a cone, every direction is the same.
    const [wall] = CONE_KIND.outlines;
    const distances = Array.from({ length: 12 }, (_, i) => nearestTo({ x: 1 + 0.1 * Math.cos(i), y: 2, z: 3 + 0.1 * Math.sin(i) }, wall, place).apart);
    for (const distance of distances) near(distance, distances[0], 1e-9);
    // Above its tip.
    const above = nearestTo({ x: 1, y: 2.3, z: 3 }, wall, place);
    near(above.apart, 0.3 - 0.1625, 1e-6);
    near(above.point.y, 2.1625, 1e-6);
    near(reachOf(cube), (Math.sqrt(3) * 0.24) / 2, 1e-9);
});

test("rollers turn so that their sides at the piece move inward", () => {
    const roller = (x, y, z, axis, others) => ({ part: null, position: [x, y, z], axis, radius: 0.05, width: 0.3, ...others });
    const upright = [0, 0, 1];
    assert.deepEqual(spinsOf([roller(0.6, 0.15, 0.2, upright), roller(0.6, -0.15, 0.2, upright)], [0, 0, 0.2]), [-1, 1]);
    assert.deepEqual(spinsOf([roller(0.6, 0.15, 0.2, upright), roller(0.6, -0.15, 0.2, upright, { isReversed: true })], [0, 0, 0.2]), [-1, -1]);
    // One that lies across has the piece below it.
    assert.deepEqual(spinsOf([roller(0.6, 0, 0.3, [0, 1, 0])], [0, 0, 0.3]), [1]);
});
