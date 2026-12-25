// The menu that adds to the board. It opens where an arrow was dropped, where the board was clicked while an arrow waited,
// or below + State and + Trigger in the left panel. The chosen item gets its name here too, so that node, name and arrow
// are one edit.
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
import { NotBlock } from "./not-block.js";
import { placeNear } from "./placement.js";
import { selectAdded } from "./selection.js";
import { clientToBoard, scrollIntoView, viewport } from "./viewport.js";

const POINTER_GAP = 8;  // px beside the pointer, so that a second click does not choose something
const BUTTON_GAP = 4;   // px below the button in the left panel
const EDGE_GAP = 8;     // px to the edges of the window
const STRAIGHTEN = 40;  // px beside the start of an arrow that still count as straight below it

// The open one: { el, corner, nameForm }, with { opener } for the button in the left panel, or { from, to, place } on the board.
let menu = null;
export const isAddMenuOpen = () => menu !== null;

// Adds from the left panel: `create` makes a node or NOT block, which finds a free place itself.
function placeLoose(create, { goesOn }) {
    const { opener } = menu;
    cancelConnecting(); // also closes the menu
    selectAdded(create());
    clearError();
    if (goesOn) opener.focus(); // ready for the next one
}

// Puts the entity on the board, connected to the nodes that the menu was opened for.
function place(entity, { goesOn }) {
    const { opener, from, to, place: point } = menu;
    if (opener) return placeLoose(() => new Node(entity), { goesOn });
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
    const notBlock = item("NOT block", () => placeLoose(() => new NotBlock(), { goesOn: true }));
    const existing = store.list("trigger").filter(({ machineId }) => machineId === openMachine().id);
    show(heading(title), ...presets, item("Custom code", askName({ source: "custom", symbol: "" }, "Custom")),
        ...(menu.opener ? [notBlock] : []),
        ...(existing.length ? [heading("Use one again"), ...existing.map(useAgain)] : []));
}

function showStates(title, ...others) {
    const unused = statesOf(openMachine().id).filter(({ id }) => !nodesOf(id).length);
    show(heading(title), nameForm("state"),
        ...(unused.length ? [heading("Not on the board yet"), ...unused.map(useAgain)] : []), ...others);
}

function showStatesAfter({ name }) {
    showStates(`${name} leads to a new state`,
        heading("Or it must also wait for"), item("Another trigger…", () => showTriggers(`${name}, and also…`)));
}

export function closeAddMenu() {
    if (!menu) return;
    const { el, opener } = menu;
    menu = null; // before the focus leaves it
    el.remove();
    opener?.setAttribute("aria-expanded", "false");
}

// Call this when another project or board replaces the open one, because what the menu lists may be gone.
export function dropAddMenu() {
    const opener = menu?.el.contains(document.activeElement) ? menu.opener : null;
    cancelConnecting();
    opener?.focus({ preventScroll: true });
}

// Closes it without a choice, but a typed name is not lost.
function leaveMenu() {
    const { input, submit } = menu.nameForm ?? {};
    const isTyped = input?.isConnected && input.isTyping;
    if (!isTyped || !submit(false)) cancelConnecting();
}

function closeOutside({ target }) {
    // A press on its own button closes it with the click that follows.
    if (menu && !menu.el.contains(target) && !menu.opener?.contains(target)) leaveMenu();
}

function onKeyDown(event) {
    // Enter has closed it already. Shortcuts are for the project. Undo and redo close it with dropAddMenu().
    if (!menu || event.ctrlKey || event.metaKey) return;
    const { opener, from, el } = menu;
    event.stopPropagation(); // the keys of the board
    if (event.key === "Escape") {
        event.preventDefault();
        cancelConnecting();
        (opener ?? from?.handle ?? viewport).focus({ preventScroll: true });
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const controls = [...el.querySelectorAll("input, button")];
    controls.at((controls.indexOf(document.activeElement) + step) % controls.length).focus();
}

// Opens an empty menu at `corner` in the window.
function createMenu(options) {
    closeAddMenu();
    const el = element("div", "", "add-menu");
    el.setAttribute("role", "dialog");
    el.addEventListener("keydown", onKeyDown);
    el.addEventListener("focusout", ({ relatedTarget }) => { // with Tab
        if (menu && relatedTarget && relatedTarget !== menu.opener && !el.contains(relatedTarget)) cancelConnecting();
    });
    menu = { ...options, el, nameForm: null };
    document.body.append(named("Add to the board", el));
}

// Opens on the board, at `corner` in the window. The new node goes to `point` on the board, which is the middle of its top.
// `from` is the node before it, and `to` the state after it, if there are any.
export function openAddMenu({ from = null, to = null, point: [x, y], corner }) {
    const startX = from && !to ? Arrow.getBottom(from)[0] : x;
    createMenu({ from, to, place: [Math.abs(x - startX) <= STRAIGHTEN ? startX : x, y], corner });
    if (to) showTriggers(`From ${from.name} to ${to.name} when…`);
    else if (!from) show(heading("New state"), nameForm("state"));
    else if (from.data.kind === "state") showTriggers(`${from.name} goes on when…`);
    else showStatesAfter(from);
}

// The button opens the menu below it, and closes it again.
function setupOpener(id, showItems) {
    const opener = ignoreHeldKeys(document.getElementById(id));
    opener.addEventListener("click", () => {
        if (menu?.opener === opener) return leaveMenu();
        cancelConnecting();
        const { left, bottom } = opener.getBoundingClientRect();
        createMenu({ opener, corner: [left, bottom + BUTTON_GAP] });
        opener.setAttribute("aria-expanded", "true");
        showItems();
    });
}

export const besidePointer = ({ clientX, clientY }) => [clientX + POINTER_GAP, clientY + POINTER_GAP];

document.addEventListener("pointerdown", closeOutside, true);
// The board moves away under the menu, but not under one in the left panel.
viewport.addEventListener("scroll", () => { if (menu && !menu.opener) cancelConnecting(); });
window.addEventListener("resize", () => { if (menu) cancelConnecting(); });
board.addEventListener("dblclick", (event) => {
    if (event.target === board) openAddMenu({ point: clientToBoard(event.clientX, event.clientY), corner: besidePointer(event) });
});
setupOpener("addStateBtn", () => showStates("New state"));
setupOpener("addTriggerBtn", () => showTriggers("New trigger"));
