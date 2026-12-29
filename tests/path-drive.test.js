import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { driveAlong } from "../src/core/path-drive.ts";
import { newPath, parsePath, setEnd, setRotationTargets } from "../src/core/path-file.ts";
import { parseSettings, showPaths } from "../src/core/robot-paths.ts";
import { fieldPlaceOf } from "../src/preview/field-place.ts";

const { limits, robot } = parseSettings(null); // 3 m/s and 3 m/s²
const score = parsePath(readFileSync(new URL("Score.path", import.meta.url), "utf8"));
const near = (actual, expected, most = 0.02) => assert.ok(Math.abs(actual - expected) < most, `${actual} is not ${expected}`);

function straight(length) {
    const [from, to] = [{ x: 1, y: 2 }, { x: 1 + length, y: 2 }];
    return { ...newPath(limits), waypoints: [
        { anchor: from, prevControl: null, nextControl: { x: 1 + length / 3, y: 2 } },
        { anchor: to, prevControl: { x: 1 + length * 2 / 3, y: 2 }, nextControl: null },
    ] };
}

test("a straight path takes as long as its limits allow", () => {
    near(driveAlong(straight(9)).seconds, 4); // 1 s and 1.5 m to speed up, 2 s and 6 m at 3 m/s, and 1 s to brake
    near(driveAlong(straight(3)).seconds, 2); // it never gets faster than 3 m/s
});

test("the robot starts at the first waypoint, brakes, and stays at the last one", () => {
    const { at, seconds } = driveAlong(straight(9));
    assert.deepEqual(at(0), { x: 1, y: 2, heading: 0 });
    near(at(seconds / 2).x, 5.5);
    near(at(1).x, 2.5, 0.05);
    assert.deepEqual(at(seconds + 5), { x: 10, y: 2, heading: 0 });
});

test("a start with speed takes less time", () => {
    const moving = setEnd(straight(9), "idealStartingState", { velocity: 3 });
    near(driveAlong(moving).seconds, 3.5);
});

test("the robot turns the shorter way, and is at a heading when it is at its place", () => {
    const turning = setEnd(setEnd(straight(9), "idealStartingState", { rotation: 170 }), "goalEndState", { rotation: -170 });
    const { at, seconds } = driveAlong(turning);
    near(Math.abs(at(seconds / 2).heading), 180, 0.5);
    const withTarget = driveAlong(setRotationTargets(straight(9), [{ waypointRelativePos: 0.5, rotationDegrees: 90 }]));
    near(withTarget.at(withTarget.seconds / 2).heading, 90, 1);
});

test("curves and fast turns slow the robot down", () => {
    const quick = driveAlong(straight(9)).seconds;
    const turning = { ...setEnd(straight(9), "goalEndState", { rotation: 180 }), globalConstraints: { ...limits, maxAngularVelocity: 30 } };
    assert.ok(driveAlong(turning).seconds > Math.max(quick, 6));
    const drive = driveAlong(score);
    assert.ok(Number.isFinite(drive.seconds) && drive.seconds > 0);
    near(drive.at(drive.seconds).x, score.waypoints.at(-1).anchor.x);
});

test("a path without a length ends at once", () => {
    const { at, seconds } = driveAlong(straight(0));
    near(seconds, 0);
    near(at(0).x, 1);
});

const substate = (templateId, params = {}) => ({ id: "s", name: "S", source: "template", templateId, params });

test("a point puts the robot on the field, and what has no place says so", () => {
    const point = fieldPlaceOf(substate("swerve.go_to_point", { x: 3.2, y: 5.5, heading: 90 }));
    assert.deepEqual(point.pose, { x: 3.2, y: 5.5, heading: 90 });
    assert.equal(point.text, "at X 3.2 m, Y 5.5 m, 90°");
    for (const other of [undefined, substate("swerve.drive"), substate("swerve.idle"), { id: "c", name: "C", source: "custom", symbol: "" }]) {
        const { isKnown, text } = fieldPlaceOf(other);
        assert.equal(isKnown, false);
        assert.match(text, /place on the field unknown/);
    }
});

test("a path is followed while its robot project is open", () => {
    const follow = substate("swerve.follow_path", { pathName: "Score" });
    assert.match(fieldPlaceOf(follow).text, /"Score" is not in an open robot project/);
    showPaths({ limits, robot, files: new Map([["Score", { text: "", path: score, problem: "" }]]) });
    const place = fieldPlaceOf(follow);
    assert.ok(place.isKnown);
    near(place.pose.x, score.waypoints[0].anchor.x);
    assert.equal(fieldPlaceOf(follow).drive, place.drive); // the same one, so that a redraw does not start it again
    showPaths(null);
});
