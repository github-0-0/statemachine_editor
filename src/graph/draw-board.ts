// Compares the page with the data of the open state machine after each change, and draws the differences.
import { boardOf, onBoardChange } from "../core/boards.ts";
import { openMachine } from "../core/machines.ts";
import * as store from "../core/store.ts";
import { dropAddMenu } from "./add-menu.ts";
import { Arrow } from "./arrow.ts";
import { board, graphObjects } from "./board.ts";
import { Node } from "./node.ts";
import { NotBlock } from "./not-block.ts";
import { deselectAll } from "./selection.ts";
import { frameBoard } from "./viewport.ts";

const CLASSES = { state: Node, trigger: Node, arrow: Arrow, not: NotBlock };
let shownMachineId = null;

// Makes graphObjects match the data, and keeps the objects that stay.
function updateObjects({ nodes, arrows, notBlocks }) {
    const old = new Map(graphObjects);
    graphObjects.clear();
    const show = (id, kind) => {
        const shown = old.get(id);
        const canStay = shown?.kind === kind;
        if (canStay) old.delete(id);
        graphObjects.set(id, canStay ? shown : new CLASSES[kind](id, kind));
    };
    for (const { id, itemId } of nodes) show(id, store.get(itemId).kind);
    for (const { id } of arrows) show(id, "arrow");
    for (const { id } of notBlocks) show(id, "not");
    for (const object of old.values()) object.erase();
}

// Tab goes through the nodes in the order of the page. Only what is out of place moves, because that loses the focus.
function keepOrder(nodes) {
    const wanted = nodes.map(({ id }) => graphObjects.get(id).el);
    const shown = [...board.querySelectorAll(".node")];
    wanted.forEach((el, index) => {
        if (shown[index] === el) return;
        shown[index].before(el);
        shown.splice(shown.indexOf(el), 1);
        shown.splice(index, 0, el);
    });
}

function drawBoard({ isReplaced = false } = {}) {
    const { id: machineId } = openMachine();
    const isOtherMachine = shownMachineId !== null && machineId !== shownMachineId;
    shownMachineId = machineId;
    if (isReplaced || isOtherMachine) dropAddMenu(); // what it lists may be gone
    if (isOtherMachine && !isReplaced) deselectAll();

    const data = boardOf(machineId);
    updateObjects(data);
    keepOrder(data.nodes);
    for (const { id } of [...data.nodes, ...data.notBlocks]) graphObjects.get(id).draw();
    Node.refreshChangedLabels();
    for (const { id } of data.arrows) graphObjects.get(id).draw(); // they need the sizes of the nodes
    if (isOtherMachine) frameBoard();
}

onBoardChange(drawBoard);
