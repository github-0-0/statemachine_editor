import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
    appendWaypoint, directionOf, followLinks, formatPath, insertWaypoint, moveControl, moveWaypoint, newPath, parsePath, placeAt, placeOnPath,
    removeWaypoint, setDirection, setEnd, setLocked, setRotationTargets, wrapAngle,
} from "../src/core/path-file.ts";
import {
    addPath, arePathsOpen, editPath, parseSettings, pathNamed, pathNames, problemOf, readPaths, restorePaths, robotSize, savePaths, serializePaths,
    showPaths, unsavedPaths,
} from "../src/core/robot-paths.ts";
import { FIELD_2026, fieldFromFile, fieldWidth, pixelsPerMeter, sizeProblem } from "../src/core/fields.ts";
import { findProblems } from "../src/core/problems.ts";
import { SEASON_FIELDS, paramsOf, shapeOf } from "../src/core/season-fields.ts";
import { NO_OFFSET, offsetParams } from "../src/core/point-offset.ts";
import * as store from "../src/core/store.ts";
import { deletePathWithSubstates, loadPathSubstates, pathWarnings } from "../src/core/path-substates.ts";
import { newSwerve } from "../src/core/swerve.ts";
import { folderOf } from "./folder.js";

const SCORE = readFileSync(new URL("Score.path", import.meta.url), "utf8"); // from PathPlanner's own example project
const score = parsePath(SCORE);
const near = (actual, expected, message) => {
    const numbers = Object.entries(expected);
    for (const [key, value] of numbers) assert.ok(Math.abs(actual[key] - value) < 1e-9, `${message ?? ""} ${key}: ${actual[key]} is not ${value}`);
};

/* ---- Reading and writing ---- */
test("a path that was only read is written exactly as PathPlanner wrote it", () => {
    assert.equal(formatPath(score, SCORE), SCORE);
});

test("a change leaves all other lines as they are, also those that the editor does not know", () => {
    const text = SCORE.replace('"reversed": false', '"reversed": false,\n  "future": {\n    "a": 1,\n    "b": []\n  }');
    const lines = formatPath(setEnd(parsePath(text), "goalEndState", { rotation: 90 }), text).split("\n");
    const changed = text.split("\n").flatMap((line, i) => (line === lines[i] ? [] : [lines[i].trim()]));
    assert.deepEqual(changed, ['"rotation": 90.0']);
});

test("a new path has all that PathPlanner writes", () => {
    const path = newPath(parseSettings('{"defaultMaxVel":4.5}').limits);
    assert.deepEqual(Object.keys(path).sort(), Object.keys(JSON.parse(SCORE)).sort());
    assert.equal(path.globalConstraints.maxVelocity, 4.5);
    assert.deepEqual(parsePath(formatPath(path)), path);
    assert.match(formatPath(path), /"version": "2025.0"/, "the robot's library refuses other versions");
});

test("a file that cannot be read says why", () => {
    const broken = (change) => {
        const json = JSON.parse(SCORE);
        change(json);
        return () => parsePath(JSON.stringify(json));
    };
    assert.throws(() => parsePath("{"), /not valid JSON/);
    assert.throws(broken((json) => { json.version = 1; }), /older PathPlanner/);
    assert.throws(broken((json) => { json.waypoints.length = 1; }), /fewer than two/);
    assert.throws(broken((json) => { json.waypoints[1].prevControl = null; }), /incomplete/);
    assert.throws(broken((json) => { json.rotationTargets = [{}]; }), /rotationTargets/);
    assert.throws(() => parsePath("null"), /older PathPlanner/);
});

/* ---- Editing ---- */
test("a waypoint takes its controls along", () => {
    const { waypoints } = moveWaypoint(score, 0, { x: 8.726886294559709, y: 0.8077125277685265 });
    near(waypoints[0].nextControl, { x: 8.168830366283274, y: 1.8503959727060781 });
    assert.equal(waypoints[0].prevControl, null);
    assert.equal(waypoints[1], score.waypoints[1]);
});

test("the controls of a waypoint stay on one line, and one that is locked keeps its direction", () => {
    const straight = newPath(parseSettings(null).limits);
    const path = insertWaypoint(straight, 0);
    const { anchor } = path.waypoints[1];
    const turned = moveControl(path, 1, "nextControl", { x: anchor.x, y: anchor.y + 2 });
    near(turned.waypoints[1].nextControl, { x: anchor.x, y: anchor.y + 2 });
    assert.equal(turned.waypoints[1].prevControl.x.toFixed(6), anchor.x.toFixed(6), "the other control is not opposite");
    assert.equal(directionOf(moveControl(path, 1, "prevControl", { x: anchor.x, y: anchor.y - 1 }).waypoints[1]).toFixed(6), "90.000000");
    const short = moveControl(path, 1, "nextControl", anchor).waypoints[1];
    assert.equal(Math.hypot(short.nextControl.x - anchor.x, short.nextControl.y - anchor.y).toFixed(6), "0.250000");

    const locked = setLocked(setDirection(path, 1, 0), 1, true);
    const pulled = moveControl(locked, 1, "nextControl", { x: anchor.x + 3, y: anchor.y + 1 }).waypoints[1];
    near(pulled.nextControl, { x: anchor.x + 3, y: anchor.y });
    assert.deepEqual(pulled.prevControl, locked.waypoints[1].prevControl);
});

test("what is along the path stays at its place when a waypoint is added or deleted", () => {
    const targets = [0.25, 0.75, 1.5].map((waypointRelativePos) => ({ waypointRelativePos, rotationDegrees: 0 }));
    const path = setRotationTargets(score, targets);
    const added = insertWaypoint(path, 0);
    assert.deepEqual(added.rotationTargets.map((target) => target.waypointRelativePos), [0.5, 1.5, 2.5]);
    near(added.waypoints[1].anchor, placeOnPath(path, 0.5));
    assert.equal(added.eventMarkers[0].waypointRelativePos, 1.6);
    assert.deepEqual([added.pointTowardsZones[0].minWaypointRelativePos, added.pointTowardsZones[0].maxWaypointRelativePos], [2, 2.95]);
    const removed = removeWaypoint(added, 1);
    assert.deepEqual(removed.rotationTargets, targets);

    assert.deepEqual(removeWaypoint(score, 0).waypoints[0], { ...score.waypoints[1], prevControl: null });
    assert.equal(removeWaypoint(score, 2).waypoints.at(-1).nextControl, null);
    const two = removeWaypoint(score, 1);
    assert.equal(removeWaypoint(two, 0), two, "a path needs two waypoints");
    const end = removeWaypoint(setRotationTargets(score, [{ waypointRelativePos: 2, rotationDegrees: 0 }]), 2);
    assert.ok(end.rotationTargets[0].waypointRelativePos <= 1, "a heading is after the end");
});

test("a waypoint at the end continues the path without a corner", () => {
    const path = appendWaypoint(score, { x: 1, y: 6 });
    assert.equal(path.waypoints.length, 4);
    assert.equal(directionOf(path.waypoints[2]).toFixed(6), directionOf(score.waypoints[2]).toFixed(6));
    assert.deepEqual(parsePath(formatPath(path)), path);
});

test("angles are above -180 and up to 180", () => {
    assert.deepEqual([0, 180, -180, 190, 720, -270].map(wrapAngle), [0, 180, 180, -170, 0, 90]);
});

/* ---- In the robot project ---- */
const at = (name) => `src/main/deploy/pathplanner/paths/${name}.path`;
const open = async (files) => {
    showPaths(null);
    const root = folderOf(files);
    showPaths(await readPaths(root));
    return root;
};
const yes = async () => true;
const no = async () => false;
const turn = (rotation) => (path) => setEnd(path, "goalEndState", { rotation });

test("the paths of the folder are listed, with the size of the robot", async () => {
    const files = { [at("Score")]: SCORE, [at("Bad")]: "{", [at("Note").replace(".path", ".txt")]: "", "src/main/deploy/pathplanner/settings.json": '{"robotWidth":0.7}' };
    await open(files);
    assert.deepEqual(pathNames(), ["Bad", "Score"]);
    assert.match(problemOf("Bad"), /JSON/);
    assert.deepEqual(robotSize(), { length: 0.9, width: 0.7, offsetX: 0, offsetY: 0 });
    assert.deepEqual(unsavedPaths(), []);
    await open({});
    assert.ok(arePathsOpen() && !pathNames().length, "a project without PathPlanner has no paths");
    showPaths(null);
    assert.ok(!arePathsOpen());
});

test("an edit is saved into its file only, and can be undone after that", async () => {
    const files = { [at("Score")]: SCORE, [at("Other")]: SCORE.replace('"game piece 1"', "null") };
    const root = await open(files);
    const before = serializePaths();
    editPath("Score", turn(90));
    assert.deepEqual(unsavedPaths(), ["Score"]);
    const after = serializePaths();
    assert.deepEqual(await savePaths(root, no), { saved: ["Score"], kept: [] });
    assert.equal(parsePath(files[at("Score")]).goalEndState.rotation, 90);
    assert.equal(files[at("Other")], SCORE.replace('"game piece 1"', "null"));
    assert.deepEqual(unsavedPaths(), []);

    restorePaths(before);
    assert.equal(pathNamed("Score").goalEndState.rotation, score.goalEndState.rotation);
    assert.deepEqual(unsavedPaths(), ["Score"]);
    await savePaths(root, no);
    assert.equal(files[at("Score")], SCORE);
    restorePaths(after);
    assert.equal(pathNamed("Score").goalEndState.rotation, 90);
});

test("a file that PathPlanner changed meanwhile is replaced only after a yes", async () => {
    const files = { [at("Score")]: SCORE };
    const root = await open(files);
    editPath("Score", turn(90));
    files[at("Score")] = SCORE.replace('"reversed": false', '"reversed": true');
    assert.deepEqual(await savePaths(root, no), { saved: [], kept: ["Score"] });
    assert.match(files[at("Score")], /"reversed": true/);
    showPaths(await readPaths(root)); // the window got the focus
    assert.equal(pathNamed("Score").goalEndState.rotation, 90);
    assert.deepEqual(await savePaths(root, no), { saved: [], kept: ["Score"] }, "it no longer knows that the file changed");
    assert.deepEqual(unsavedPaths(), ["Score"]);
    await savePaths(root, yes);
    assert.match(files[at("Score")], /"rotation": 90.0/);

    // Without changes here, the newer file is shown, also after it was edited before.
    files[at("Score")] = SCORE.replace('"reversed": false', '"reversed": true');
    showPaths(await readPaths(root));
    assert.equal(pathNamed("Score").reversed, true);
    assert.deepEqual(unsavedPaths(), []);
});

test("a new path gets a file, and undoing it after that deletes the file", async () => {
    const files = { [at("Score")]: SCORE };
    const root = await open(files);
    const before = serializePaths();
    for (const name of ["", "score", "a/b", "..", "a?"]) assert.ok(addPath(name), `"${name}" is accepted`);
    assert.equal(addPath("Left to Reef"), undefined);
    await savePaths(root, no);
    assert.ok(parsePath(files[at("Left to Reef")]));
    restorePaths(before);
    assert.deepEqual(pathNames(), ["Score"]);
    await savePaths(root, no);
    assert.deepEqual(Object.keys(files), [at("Score")]);
});

test("linked waypoints move together, with the heading of paths that start or end there", async () => {
    const pickup = JSON.parse(SCORE);
    pickup.waypoints.reverse();
    for (const waypoint of pickup.waypoints) [waypoint.prevControl, waypoint.nextControl] = [waypoint.nextControl, waypoint.prevControl];
    await open({ [at("Score")]: SCORE, [at("Pickup")]: JSON.stringify(pickup) });
    editPath("Score", (path) => setEnd(moveWaypoint(path, 0, { x: 7, y: 1 }), "idealStartingState", { rotation: 45 }));
    const moved = pathNamed("Pickup");
    assert.deepEqual(moved.waypoints[2].anchor, { x: 7, y: 1 });
    assert.equal(moved.goalEndState.rotation, 45);
    assert.equal(moved.idealStartingState.rotation, 0);
    assert.deepEqual(unsavedPaths().sort(), ["Pickup", "Score"]);
    assert.equal(followLinks(moved, pathNamed("Score")), moved, "nothing is left to move");
});

test("a substate whose path is not in the open robot project is a problem", async () => {
    store.replaceAll([{ id: "drive", kind: "subsystem", name: "DRIVE", swerve: newSwerve(), substates: [
        { id: "a", name: "A", source: "template", templateId: "swerve.follow_path", params: { pathName: "Score", mirrorForRed: true } },
        { id: "b", name: "B", source: "template", templateId: "swerve.follow_path", params: { pathName: "Gone", mirrorForRed: true } },
    ] }]);
    const found = () => findProblems().filter(({ text }) => text.includes("robot project")).map(({ path }) => path);
    await open({ [at("Score")]: SCORE });
    assert.deepEqual(found(), [["b", "pathName"]]);
    showPaths(null);
    assert.deepEqual(found(), []);
});

test("each path gets a substate once, and a deleted one does not come back", async () => {
    const drive = () => store.get("drive");
    const names = () => drive().substates.map(({ name }) => name);
    store.replaceAll([{ id: "drive", kind: "subsystem", name: "DRIVE", swerve: newSwerve(), substates: [
        { id: "a", name: "A", source: "template", templateId: "swerve.follow_path", params: { pathName: "Score", mirrorForRed: true } },
        { id: "b", name: "PATH PICKUP", source: "custom" },
    ] }]);
    showPaths(null);
    assert.equal(loadPathSubstates(), false, "no robot project is open");
    await open({ [at("Score")]: SCORE, [at("Pickup")]: SCORE, [at("Broken")]: "{" });
    assert.equal(loadPathSubstates(), true);
    assert.deepEqual(names(), ["A", "PATH PICKUP", "PATH PICKUP 2"]);
    assert.equal(drive().substates[2].params.pathName, "Pickup");
    assert.equal(loadPathSubstates(), false);

    store.update("drive", { substates: [] });
    assert.equal(loadPathSubstates(), false);
    addPath("Left to Reef");
    assert.equal(loadPathSubstates(), true);
    assert.deepEqual(names(), ["PATH LEFT TO REEF"]);
    showPaths(null);
});

test("a deleted path takes the substates along that no state chooses", async () => {
    const names = () => store.get("drive").substates.map(({ name }) => name);
    const follow = (id, pathName) => ({ id, name: id, source: "template", templateId: "swerve.follow_path", params: { pathName, mirrorForRed: true } });
    store.replaceAll([
        { id: "drive", kind: "subsystem", name: "DRIVE", swerve: newSwerve(), substates: [follow("CHOSEN", "Score"), follow("FREE", "Score"), follow("OTHER", "Pickup")] },
        { id: "main", kind: "machine", name: "MAIN" },
        { id: "s", kind: "state", name: "S", machineId: "main", assignments: { drive: "CHOSEN" } },
    ]);
    const folder = await open({ [at("Score")]: SCORE, [at("Pickup")]: SCORE, [at("Broken")]: "{" });
    loadPathSubstates();
    assert.deepEqual(pathWarnings().map(({ path }) => path), [["CHOSEN"]]);

    deletePathWithSubstates("Score");
    assert.deepEqual([pathNames(), names(), loadPathSubstates()], [["Broken", "Pickup"], ["CHOSEN", "OTHER"], false]);
    assert.ok(findProblems().some(({ text }) => text.includes('the path "Score" of CHOSEN is not in the robot project')));
    showPaths(await readPaths(folder)); // the window got the focus
    assert.deepEqual([pathNames(), unsavedPaths()], [["Broken", "Pickup"], ["Score"]]);
    await savePaths(folder, async () => assert.fail("nobody else changed the file"));
    assert.deepEqual([...(await readPaths(folder)).files.keys()].sort(), ["Broken", "Pickup"]);

    deletePathWithSubstates("Broken");
    assert.ok(pathNames().includes("Broken"), "undo could not bring it back");
    deletePathWithSubstates("Pickup");
    addPath("Pickup");
    assert.equal(loadPathSubstates(), true, "a new path with this name gets a substate again");
    assert.deepEqual(names(), ["CHOSEN", "PATH PICKUP"]);
    showPaths(null);
});

/* ---- Fields ---- */
test("a field gets its size from the name of its picture, like in PathPlanner, or from its length", () => {
    const picture = { pixelsWide: 3000, pixelsHigh: 1500 };
    const named = fieldFromFile("My_Shop_200.png", picture);
    assert.deepEqual([named.name, named.length, fieldWidth(named), named.isSizeKnown], ["My_Shop", 15, 7.5, true]);
    const other = fieldFromFile("shop.floor.jpg", picture);
    assert.deepEqual([other.name, other.length, other.isSizeKnown], ["shop.floor", 16.54, false]);
    assert.equal(fieldFromFile("a_0.png", picture).isSizeKnown, false);
    const withRoom = { ...picture, length: 14, margin: 0.5 };
    assert.deepEqual([pixelsPerMeter(withRoom), fieldWidth(withRoom)], [200, 6.5]);
    assert.equal(sizeProblem(withRoom), undefined);
    assert.match(sizeProblem({ ...withRoom, length: 1, margin: 40 }), /nothing is left/);
    assert.equal(fieldWidth(FIELD_2026).toFixed(2), "8.07");
});

test("the drawing of each season has the size of its field", () => {
    const sizes = SEASON_FIELDS.map(({ year, scale }) => [year, scale.length.toFixed(2), fieldWidth(scale).toFixed(2)]);
    assert.deepEqual(sizes, [[2026, "16.54", "8.07"], [2025, "17.55", "8.05"], [2024, "16.54", "8.21"], [2023, "16.54", "8.02"]]);
});

const robot = { length: 0.9, width: 0.8, offsetX: 0, offsetY: 0 };

test("a robot fits at each default point, and the names are unique", () => {
    for (const { name: season, scale, points } of SEASON_FIELDS) {
        assert.equal(new Set(points.map(({ name }) => name)).size, points.length, season);
        for (const point of points) {
            const { x, y, heading } = paramsOf(point, robot);
            const front = placeAt({ x, y }, heading, robot.length / 2);
            const isOnField = front.x > -0.01 && front.y > -0.01 && front.x < scale.length + 0.01 && front.y < fieldWidth(scale) + 0.01;
            assert.ok(isOnField && heading > -180 && heading <= 180, `${season}: ${point.name} at ${x}, ${y}`);
        }
    }
});

test("the bumpers touch the place of a default point, wherever they are on the robot", () => {
    const point = (touches) => ({ name: "", x: 5, y: 4, heading: 90, touches });
    assert.deepEqual(paramsOf(point("front"), robot), { x: 5, y: 3.55, heading: 90 });
    assert.deepEqual(paramsOf(point("middle"), robot), { x: 5, y: 4, heading: 90 });
    assert.deepEqual(paramsOf(point("front"), { ...robot, offsetX: 0.1, offsetY: 0.2 }), { x: 5.2, y: 3.45, heading: 90 });
});

test("the pipes of the reef are left and right of the middle of their face, and A is farther from the processor than B", () => {
    const reef = SEASON_FIELDS.find(({ year }) => year === 2025).points;
    const at = (name) => paramsOf(reef.find((point) => point.name === name), robot);
    assert.deepEqual([at("REEF A"), at("ALGAE AB"), at("REEF B")].map(({ x, y }) => [x, y]), [[3.21, 4.19], [3.21, 4.03], [3.21, 3.86]]);
    assert.ok(at("REEF E").x < at("REEF F").x && at("REEF G").y < at("REEF H").y);
});

test("red has its AprilTags where the symmetry of the field puts those of blue", () => {
    // The tags at the same place for both alliances, in the layouts of WPILib.
    const TAGS = {
        2026: { blue: [0.008, 0.666], red: [16.533, 7.403] }, // outpost
        2025: { blue: [5.988, -0.004], red: [11.561, 8.056] }, // processor
        2024: { blue: [-0.038, 5.548], red: [16.579, 5.548] }, // speaker
        2023: { blue: [1.027, 1.072], red: [15.514, 1.072] }, // grid
    };
    for (const { year, symmetry } of SEASON_FIELDS) {
        const { length, width } = shapeOf({ season: year });
        const { blue: [x, y], red } = TAGS[year];
        const other = [length - x, symmetry === "mirrored" ? y : width - y];
        other.forEach((value, i) => assert.ok(Math.abs(value - red[i]) < 0.02, `${year}: ${other} is not ${red}`));
    }
});

test("an offset moves a point as its robot faces or along the field, and turns it on the spot", () => {
    const point = { x: 5, y: 4, heading: 90, mirrorForRed: true };
    const after = (changes) => offsetParams(point, { ...NO_OFFSET, ...changes });
    assert.deepEqual(after({ forward: 0.5, left: 0.1 }), { ...point, x: 4.9, y: 4.5 });
    assert.deepEqual(after({ along: "field", forward: 0.5, left: 0.1 }), { ...point, x: 5.5, y: 4.1 });
    assert.deepEqual(after({ turn: 180 }), { ...point, heading: -90 });
    assert.deepEqual(after({ forward: -0.5, turn: 180 }), { ...point, y: 3.5, heading: -90 }, "it moves before it turns");
});
