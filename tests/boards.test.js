// The boards and the project as data, without a page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as boards from "../src/core/boards.ts";
import { createHistory } from "../src/core/history.ts";
import { openMachine } from "../src/core/machines.ts";
import { EMPTY_PROJECT, addMachine, removeEntity, removeMachine, restoreGraph, serializeGraph, showMachine } from "../src/core/project.ts";
import * as store from "../src/core/store.ts";
import { laneOf, routeOf, waypointIndex } from "../src/graph/route.ts";

const project = () => JSON.parse(serializeGraph());
const itemIds = () => project().nodes.map(({ itemId }) => itemId);

// A project with DEFAULT -> GO -> A on the board. Returns the nodes.
function start() {
    restoreGraph(EMPTY_PROJECT);
    const [first] = boards.allBoards().nodes;
    const machineId = openMachine().id;
    store.add("trigger", { id: "go", name: "GO", machineId, source: "custom", symbol: "" });
    store.add("state", { id: "a", name: "A", machineId });
    const node = (itemId, position) => boards.add("nodes", { itemId, position, notSide: null });
    const [go, a] = [node("go", [100, 200]), node("a", [100, 400])];
    boards.add("arrows", { startNodeId: first.id, endNodeId: go.id, waypoints: [] });
    boards.add("arrows", { startNodeId: go.id, endNodeId: a.id, waypoints: [[60, 300]] });
    return { first, go, a };
}

test("boards refuse what could not be loaded again", () => {
    const { first, go, a } = start();
    const before = serializeGraph();
    const arrow = (from, to) => ({ startNodeId: from, endNodeId: to, waypoints: [] });
    for (const [type, fields] of [
        ["nodes", { itemId: "gone", position: [0, 0], notSide: null }],
        ["nodes", { itemId: "a", position: [0, 0], notSide: null }], // a state twice
        ["arrows", arrow(go.id, a.id)], // twice
        ["arrows", arrow(first.id, "gone")],
    ]) assert.throws(() => boards.add(type, fields), JSON.stringify(fields));
    assert.equal(serializeGraph(), before);
    assert.throws(() => { boards.get(a.id).position[0] = 5; }, TypeError);
});

test("deleting takes along what depends on it", () => {
    const { go } = start();
    boards.add("nodes", { itemId: "go", position: [400, 200], notSide: "left" });
    boards.remove(go.id);
    assert.deepEqual([project().arrows, itemIds()], [[], ["main-default", "a", "go"]]);
    removeEntity("go");
    assert.deepEqual([itemIds(), store.get("go")], [["main-default", "a"], undefined]);
});

test("undo is exact, also off the board", () => {
    const { a } = start();
    const history = createHistory({ serialize: serializeGraph, restore: (json) => restoreGraph(json, { exact: true }) });
    const before = serializeGraph();
    boards.move([[a.id, { position: [3333, -7] }]]);
    history.commit();
    const after = serializeGraph();
    history.undo();
    assert.equal(serializeGraph(), before);
    history.redo();
    assert.equal(serializeGraph(), after);
});

test("loading puts everything on the board and its grid", () => {
    // The board is 3200 x 3900. A node is at least 40 x 60, a NOT block is 60 x 60.
    for (const [given, expected] of [
        [[[-5000, -5000], [-260, -20], [-20, 40]], [[0, 0], [0, 0], [0, 40]]],
        [[[1e308, 1e308], [3300, 4020], [3200, 3900]], [[3160, 3840], [3200, 3900], [3140, 3840]]],
        [[[1234567, 200], [1e308, 5], [5, -1e308]], [[3160, 200], [3200, 0], [0, 0]]],
        ...[[[0, 0], [0, 0], [0, 0]], [[3160, 3840], [3200, 3900], [3140, 3840]], [[3100, 60], [3180, 20], [20, 3820]]].map((edge) => [edge, edge]),
    ]) {
        const { a } = start();
        const block = boards.add("notBlocks", { machineId: openMachine().id, position: given[2] });
        const { id: arrowId } = boards.allBoards().arrows[1];
        boards.move([[a.id, { position: given[0] }], [arrowId, { waypoints: [given[1]] }]]);
        restoreGraph(serializeGraph());
        assert.deepEqual([boards.get(a.id).position, boards.get(arrowId).waypoints[0], boards.get(block.id).position], expected);
    }
});

test("each state machine keeps its own board", () => {
    start();
    const { id: mainId } = openMachine();
    const { id } = addMachine("ARM");
    boards.add("notBlocks", { machineId: id, position: [500, 500] });
    const before = serializeGraph();
    showMachine(id);
    assert.equal(serializeGraph(), before, "opening a state machine is an edit");
    const { nodes, arrows, notBlocks } = boards.boardOf(id);
    assert.deepEqual([nodes.length, arrows.length, notBlocks.length], [1, 0, 1]);

    showMachine(mainId);
    const [block] = notBlocks;
    boards.update(block.id, { position: [600, 500] });
    restoreGraph(before, { exact: true });
    assert.equal(openMachine().id, id, "undo does not show the state machine that it changes");
    removeMachine(id);
    assert.deepEqual([openMachine().id, project().notBlocks, itemIds()], [mainId, [], ["main-default", "go", "a"]]);
});

test("the path of an arrow", () => {
    const box = (left, top) => ({ left, top, width: 100, height: 60 });
    const [upper, lower] = [box(100, 100), box(300, 400)];
    // Straight down, then diagonal, then straight down again. The middles at x = 150 and 350 are rounded to the grid.
    assert.deepEqual(routeOf(upper, lower, []), [[160, 160], [160, 180], [360, 380], [360, 400]]);
    assert.deepEqual(laneOf(upper, lower), [], "both arrows of a pair take a lane");
    assert.deepEqual(laneOf(lower, upper), [[440, 480], [440, 80]]);
    const waypoints = [[200, 200], [200, 300]];
    assert.deepEqual([[200, 190], [200, 250], [340, 390]].map((point) => waypointIndex(upper, lower, waypoints, point)), [0, 1, 2]);
});

test("no modules import each other in a circle", () => {
    const root = new URL("../src/", import.meta.url);
    const files = readdirSync(root, { recursive: true }).filter((name) => name.endsWith(".ts")).map((name) => new URL(name.replaceAll("\\", "/"), root).href);
    // `import type` leaves nothing behind when the page runs.
    const codeOf = (file) => readFileSync(new URL(file), "utf8").replaceAll(/^(import|export) type [^;]*? from [^;]*;/gm, "");
    const imports = new Map(files.map((file) => [file, [...codeOf(file).matchAll(/(?:from|import)\s*\(?["'](\.[^"']+)["']/g)]
        .map(([, path]) => new URL(path, file).href).filter((path) => files.includes(path))]));
    const done = new Set();
    function visit(file, path) {
        assert.ok(!path.includes(file), `a circle: ${[...path, file].map((url) => url.slice(root.href.length)).join(" > ")}`);
        if (done.has(file)) return;
        for (const next of imports.get(file)) visit(next, [...path, file]);
        done.add(file);
    }
    for (const file of files) visit(file, []);
    assert.ok(done.size > 50, `only ${done.size} modules were found`);
});
