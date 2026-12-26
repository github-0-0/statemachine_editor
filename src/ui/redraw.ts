// Redraws an area without replacing the controls that stay, so they keep focus, scroll position and clicks.
const FOCUSABLE = "button, input, select, summary, [tabindex]";

// Handlers are a property, so that redraw() can give a kept control the new ones. They must not use the
// element they were made for, only `event.currentTarget`.
export function on(el, type, handler) {
    el.handlers ??= {};
    el.handlers[type] = handler;
    el.addEventListener(type, (event) => el.handlers[type](event));
}

// Marks an element in a list that can change, so that it is recognized in the next drawing.
export function keyed(key, el) {
    el.dataset.key = key;
    return el;
}

// Call this before replacing what an area shows. Firefox drops text still being typed in a field that is removed.
export function commitFocusedField(area) {
    const field = document.activeElement;
    // Fields made by controls.js and inline-rename.js know whether they have such text.
    if (field?.matches("input, select, textarea, .inline-rename-row *") && area.contains(field) && field.isTyping !== false) field.blur();
}

// Stores text still being typed, without leaving its field, so that typing can go on. Fields in which text is stored
// only when it is finished listen to this event: those of controls.js and inline-rename.js.
export const STORE_TYPING = "storetyping";

export function storeTyping() {
    document.activeElement?.dispatchEvent(new Event(STORE_TYPING, { bubbles: true }));
}

// After that, the field keeps the text exactly as typed, although the stored one can be different, such as 2 for "2.0".
// The next drawing says what was stored (`keptFor` is null until then). Any later value replaces the text.
function keepsText(field, stored) {
    if (field.keptFor === undefined) return false;
    field.keptFor ??= stored;
    if (field.keptFor === stored) return true;
    field.keptFor = undefined;
    return false;
}

const isSame = (a, b) => a.nodeName === b.nodeName && a.type === b.type && a.dataset?.key === b.dataset?.key;

function update(old, next) {
    if (old.dataset?.renaming) return; // the new name is still being typed
    if (old.nodeType === Node.TEXT_NODE) {
        if (old.data !== next.data) old.data = next.data;
        return;
    }
    for (const { name } of [...old.attributes]) {
        if (name !== "open" && !next.hasAttribute(name)) old.removeAttribute(name);
    }
    for (const { name, value } of next.attributes) {
        if (name !== "open" && old.getAttribute(name) !== value) old.setAttribute(name, value);
    }
    old.handlers = next.handlers;
    const { selectedIndex } = next; // changes when an option moves from `next` to `old`
    if (!("keep" in old.dataset)) updateChildren(old, next);
    if (old.matches("input") && !keepsText(old, next.value) && old.value !== next.value) old.value = next.value;
    if (old.checked !== next.checked) old.checked = next.checked;
    if (old.matches("select") && old.selectedIndex !== selectedIndex) old.selectedIndex = selectedIndex;
}

function updateChildren(old, next) {
    // A rename field is not part of the drawing: it stays, and must not be taken for another element.
    const isRename = (el) => el?.classList?.contains("inline-rename-row");
    const left = [...old.childNodes].filter((child) => !isRename(child));
    const children = [...next.childNodes].map((child) => {
        const index = left.findIndex((other) => isSame(other, child));
        if (index < 0) return child;
        const [kept] = left.splice(index, 1);
        update(kept, child);
        return kept;
    });
    for (const child of left) child.remove();
    // Elements already in place are not touched, because moving one takes its focus.
    let place = old.firstChild;
    for (const child of children) {
        if (isRename(place)) place = place.nextSibling;
        if (place === child) place = place.nextSibling;
        else old.insertBefore(child, place);
    }
}

// Puts focus back where it was. If that is gone: elsewhere in the same row, then on the same button of a neighboring row.
function restoreFocus(focused, row, order) {
    if (document.activeElement && document.activeElement !== document.body) return;
    if (focused.isConnected) return focused.focus({ preventScroll: true });
    const at = order.indexOf(focused);
    const near = [...order.slice(at + 1), ...order.slice(0, at).reverse()].filter((el) => el.isConnected);
    const target = (row?.isConnected && row.querySelector(FOCUSABLE))
        || near.find((el) => el.dataset.key === focused.dataset.key) || near[0];
    target?.focus({ preventScroll: true });
}

// Draws the elements that `draw` returns. `subject` says what the area is about: when it changes, nothing is kept.
export function redraw(area, subject, draw) {
    const focused = area.contains(document.activeElement) ? document.activeElement : null;
    const row = focused?.parentElement.closest("[data-key]");
    const order = focused ? [...area.querySelectorAll(FOCUSABLE)] : [];
    commitFocusedField(area);
    const next = document.createElement("div");
    next.append(...draw());
    if (area.dataset.subject !== subject) {
        area.dataset.subject = subject;
        return area.replaceChildren(...next.childNodes);
    }
    updateChildren(area, next);
    if (focused) restoreFocus(focused, row, order);
}
