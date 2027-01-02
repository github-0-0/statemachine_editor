// How the 3D view draws the field simulation at an even pace.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createPlayback } from "../src/preview/playback.ts";

const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not about ${expected}`);
const turnOf = (angle) => ({ x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) });
const placeAt = (x, angle = 0) => ({ position: { x, y: 0, z: 0 }, rotation: turnOf(angle) });
const momentAt = (seconds, { robot = placeAt(0), pieces = [], moving = [], joints = {} } = {}) =>
    ({ state: { seconds, robot, pieces, moving }, positions: new Map(Object.entries(joints)), edges: null, cameras: [] });

const SPEED = 4; // meters per second
const driving = (seconds) => momentAt(seconds, { robot: placeAt(seconds * SPEED) });

test("a robot is drawn at an even pace, also if the world moves on in uneven steps", () => {
    const playback = createPlayback();
    const drawn = [];
    let world = 0;
    const steps = [0.012, 0.02, 0.016, 0, 0.031, 0.017]; // of the world, every 16 ms
    for (let now = 0, next = 0, i = 0; now < 2; now += 1 / 60) {
        for (; next <= now; next += 0.016) playback.add(driving((world += steps[i++ % steps.length])), next);
        if (now > 1) drawn.push(playback.at(now).state.robot.position.x);
    }
    const moves = drawn.slice(1).map((x, i) => x - drawn[i]);
    for (const move of moves) near(move, SPEED / 60, 0.1 * (SPEED / 60));
});

test("between two states, everything is where it is in between", () => {
    const playback = createPlayback();
    const [stays, goes, comes] = [1, 2, 3].map((id) => ({ id, kind: "cone", ...placeAt(id) }));
    playback.add(momentAt(0, { robot: placeAt(0), pieces: [stays, goes], moving: [[placeAt(0)]], joints: { arm: 0 } }), 0);
    playback.add(momentAt(0.02, { robot: placeAt(1, 0.2), pieces: [{ ...stays, ...placeAt(2) }, comes], moving: [[placeAt(4)]], joints: { arm: 1 } }), 0.02);
    const halfway = [...Array(100).keys()].map((i) => playback.at(0.02 + i / 1000)).find(({ state }) => state.robot.position.x > 0.45);
    const { robot, pieces, moving } = halfway.state;
    const share = robot.position.x;
    near(share, 0.5, 0.06);
    near(2 * Math.asin(robot.rotation.y), share * 0.2, 1e-3);
    assert.deepEqual(pieces.map(({ id }) => id), [1, 3]);
    near(pieces[0].position.x, 1 + share, 1e-9);
    assert.equal(pieces[1].position.x, 3);
    near(moving[0][0].position.x, 4 * share, 1e-9);
    near(halfway.positions.get("arm"), share, 1e-9);
});

test("it stops at the newest state, and goes on after a pause", () => {
    const playback = createPlayback();
    assert.equal(playback.at(0), null);
    for (let i = 0; i <= 10; i++) playback.add(driving(i * 0.016), i * 0.016);
    assert.equal(playback.isOver(0.16), false);
    near(playback.at(5).state.seconds, 0.16, 1e-9);
    assert.equal(playback.isOver(5), true);
    for (let i = 1; i <= 10; i++) playback.add(driving(0.16 + i * 0.016), 5 + i * 0.016);
    near(playback.at(5.16).state.seconds, 0.32 - 0.04, 0.02);
    playback.clear();
    assert.equal(playback.at(5.2), null);
});
