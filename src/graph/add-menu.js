// The menu on the board that adds what comes next. It opens where an arrow was dropped, or where the board was clicked
// while an arrow waited. The chosen item gets its name here too, so that node, name and arrow are one edit.
import { changed } from "../core/changes.js";
import { openMachine, statesOf } from "../core/machines.js";
import { addNamed, freeTriggerName, presetFields } from "../core/new-items.js";
import { TRIGGER_TEMPLATES } from "../core/registry.js";
import * as store from "../core/store.js";
import { clearError, showRefusal } from "../ui/banner.js";
import { addOnEnter, element, ignoreHeldKeys, named } from "../ui/controls.js";
import { Arrow } from "./arrow.js";
import { board } from "./board.js";
import { cancelConnecting, waitAt } from "./connect.js";
import { Node, nodesOf } from "./node.js";
import { placeNear } from "./placement.js";
import { selectAdded } from "./selection.js";
import { clientToBoard, scrollIntoView, viewport } from "./viewport.js";

const POINTER_GAP = 8;  // px beside the pointer, so that a second click does not choose something
const EDGE_GAP = 8;     // px to the edges of the window
const STRAIGHTEN = 40;  // px beside the start of an arrow that still count as straight below it

let menu = null; // the open one: { el, from, to, place, corner, nameForm }
export const isAddMenuOpen = () => menu !== null;

// Puts the entity on the board, connected to the nodes that the menu was opened for.
function place(entity, { goesOn }) {
    const { from, to, place: point } = menu;
    cancelConnecting(); // also closes the menu
    const node = new Node(entity, [0, 0]);
    node.refreshLabel();
    node.moveToBoardPos(...placeNear(point, node.size, node.el));
    if (from) new Arrow(from.id, [], node.id);
    if (to) new Arrow(node.id, [], to.id);
    selectAdded(node);
    scrollIntoView(node.el);
    changed();
    clearError();
    if (!goesOn) return;
    node.handle.focus({ preventScroll: true });
    if (from && !to) waitAt(node);
}

function heading(text) {
    return element("p", text, "add-menu-heading");
}

function item(label, onClick) {
    const el = element("button", label);
    el.type = "button";
    el.addEventListener("click", onClick);
    return ignoreHeldKeys(el);
}

// A field for the name of something new. `submit` adds it, and returns whether that worked.
function nameForm(kind, fields, value = "") {
    const row = element("div", "", "add-menu-form");
    const input = named(`Name of the new ${kind}`, element("input"));
    input.type = "text";
    input.placeholder = "Name";
    input.value = value;
    const submit = (goesOn) => {
        const { entity, reason } = addNamed(kind, input.value, fields);
        if (entity) place(entity, { goesOn });
        else showRefusal(reason);
        return Boolean(entity);
    };
    const add = named(`Add ${kind}`, item("Add", () => submit(true)));
    addOnEnter(add, input);
    row.append(input, add);
    menu.nameForm = { input, submit };
    return row;
}

function show(...content) {
    const { el, corner: [x, y] } = menu;
    el.replaceChildren(...content);
    el.style.left = `${Math.max(EDGE_GAP, Math.min(x, innerWidth - el.offsetWidth - EDGE_GAP))}px`;
    el.style.top = `${Math.max(EDGE_GAP, Math.min(y, innerHeight - el.offsetHeight - EDGE_GAP))}px`;
    el.scrollTop = 0;
    const first = el.querySelector("input, button");
    first.focus();
    first.select?.();
}

const useAgain = (entity) => item(entity.name, () => place(entity, { goesOn: true }));

function showTriggers(title) {
    const askName = (fields, label) => () => show(heading("Name this trigger"), nameForm("trigger", fields, freeTriggerName(label)));
    const presets = Object.entries(TRIGGER_TEMPLATES).map(([id, { label }]) => item(label, askName(presetFields(id), label)));
    const existing = store.list("trigger").filter(({ machineId }) => machineId === openMachine().id);
    show(heading(title), ...presets, item("Custom code", askName({ source: "custom", symbol: "" }, "Custom")),
        ...(existing.length ? [heading("Use one again"), ...existing.map(useAgain)] : []));
}

function showStates({ name }) {
    const unused = statesOf(openMachine().id).filter(({ id }) => !nodesOf(id).length);
    show(heading(`${name} leads to a new state`), nameForm("state"),
        ...(unused.length ? [heading("Not on the board yet"), ...unused.map(useAgain)] : []),
        heading("Or it must also wait for"), item("Another trigger…", () => showTriggers(`${name}, and also…`)));
}

export function closeAddMenu() {
    const el = menu?.el;
    menu = null; // before the focus leaves it
    el?.remove();
}

function closeOutside({ target }) {
    if (!menu || menu.el.contains(target)) return;
    const { input, submit } = menu.nameForm ?? {};
    const isTyped = input?.isConnected && input.isTyping;
    if (!isTyped || !submit(false)) cancelConnecting(); // a typed name is not lost
}

function onKeyDown(event) {
    // Enter has closed it already. A shortcut such as undo closes it too.
    if (!menu || event.ctrlKey || event.metaKey) return;
    const { from, el } = menu;
    event.stopPropagation(); // the keys of the board
    if (event.key === "Escape") {
        event.preventDefault();
        cancelConnecting();
        (from?.handle ?? viewport).focus({ preventScroll: true });
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const controls = [...el.querySelectorAll("input, button")];
    controls.at((controls.indexOf(document.activeElement) + step) % controls.length).focus();
}

// Opens at `corner` in the window. The new node goes to `point` on the board, which is the middle of its top.
// `from` is the node before it, and `to` the state after it, if there are any.
export function openAddMenu({ from = null, to = null, point: [x, y], corner }) {
    closeAddMenu();
    const startX = from && !to ? Arrow.getBottom(from)[0] : x;
    const el = element("div", "", "add-menu");
    el.setAttribute("role", "dialog");
    el.addEventListener("keydown", onKeyDown);
    el.addEventListener("focusout", ({ relatedTarget }) => { // with Tab
        if (menu && relatedTarget && !el.contains(relatedTarget)) cancelConnecting();
    });
    menu = { el, from, to, place: [Math.abs(x - startX) <= STRAIGHTEN ? startX : x, y], corner, nameForm: null };
    document.body.append(named("Add to the board", el));
    if (to) showTriggers(`From ${from.name} to ${to.name} when…`);
    else if (!from) show(heading("New state"), nameForm("state"));
    else if (from.data.kind === "state") showTriggers(`${from.name} goes on when…`);
    else showStates(from);
}

export const besidePointer = ({ clientX, clientY }) => [clientX + POINTER_GAP, clientY + POINTER_GAP];

document.addEventListener("pointerdown", closeOutside, true);
// The board moves away under the menu.
viewport.addEventListener("scroll", () => { if (menu) cancelConnecting(); });
window.addEventListener("resize", () => { if (menu) cancelConnecting(); });
board.addEventListener("dblclick", (event) => {
    if (event.target === board) openAddMenu({ point: clientToBoard(event.clientX, event.clientY), corner: besidePointer(event) });
});
