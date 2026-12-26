// Redraws an area without replacing the controls that stay, so they keep focus, scroll position and clicks.
const FOCUSABLE = "button, input, select, summary, [tabindex]";

type EventOf<K extends string> = K extends keyof HTMLElementEventMap ? HTMLElementEventMap[K] : Event;
export type HandlerOf<T extends HTMLElement, K extends string> = (event: EventOf<K> & { readonly currentTarget: T }) => void;

declare global {
    interface HTMLElement {
        handlers?: Record<string, (event: never) => void>; // see on()
    }
    // Fields made by controls.ts and inline-rename.ts.
    interface HTMLInputElement {
        isTyping?: boolean; // whether it has text that is not in the store yet
        keptFor?: string | null; // see keepsText()
    }
    interface HTMLSelectElement {
        isTyping?: boolean;
    }
}

// Handlers are a property, so that redraw() can give a kept control the new ones. They must not use the
// element they were made for, only `event.currentTarget`.
export function on<T extends HTMLElement, K extends string>(el: T, type: K, handler: HandlerOf<T, K>) {
    el.handlers ??= {};
    el.handlers[type] = handler;
    el.addEventListener(type, (event) => el.handlers![type](event as never));
}

// Marks an element in a list that can change, so that it is recognized in the next drawing.
export function keyed<T extends HTMLElement>(key: string, el: T) {
    el.dataset.key = key;
    return el;
}

// Call this before replacing what an area shows. Firefox drops text still being typed in a field that is removed.
export function commitFocusedField(area: HTMLElement) {
    const field = document.activeElement as HTMLInputElement | null;
    // Fields made by controls.ts and inline-rename.ts know whether they have such text.
    if (field?.matches("input, select, textarea, .inline-rename-row *") && area.contains(field) && field.isTyping !== false) field.blur();
}

// Stores text still being typed, without leaving its field, so that typing can go on. Fields in which text is stored
// only when it is finished listen to this event: those of controls.ts and inline-rename.ts.
export const STORE_TYPING = "storetyping";

export function storeTyping() {
    document.activeElement?.dispatchEvent(new Event(STORE_TYPING, { bubbles: true }));
}

// After that, the field keeps the text exactly as typed, although the stored one can be different, such as 2 for "2.0".
// The next drawing says what was stored (`keptFor` is null until then). Any later value replaces the text.
function keepsText(field: HTMLInputElement, stored: string) {
    if (field.keptFor === undefined) return false;
    field.keptFor ??= stored;
    if (field.keptFor === stored) return true;
    field.keptFor = undefined;
    return false;
}

// What is drawn: elements and texts. Text has no `dataset`, and only controls have a `type`.
type Drawn = HTMLInputElement | HTMLSelectElement | Text;
const typeOf = (el: Drawn) => (el as HTMLInputElement).type;
const keyOf = (el: Drawn) => (el as HTMLElement).dataset?.key;
const isSame = (a: Drawn, b: Drawn) => a.nodeName === b.nodeName && typeOf(a) === typeOf(b) && keyOf(a) === keyOf(b);

function updateText(old: Text, next: Text) {
    if (old.data !== next.data) old.data = next.data;
}

function update(old: Drawn, next: Drawn) {
    if (old.nodeType === Node.TEXT_NODE) updateText(old as Text, next as Text);
    else updateElement(old as HTMLElement, next as HTMLElement);
}

function updateElement(old: HTMLElement, next: HTMLElement) {
    if (old.dataset.renaming) return; // the new name is still being typed
    for (const { name } of [...old.attributes]) {
        if (name !== "open" && !next.hasAttribute(name)) old.removeAttribute(name);
    }
    for (const { name, value } of next.attributes) {
        if (name !== "open" && old.getAttribute(name) !== value) old.setAttribute(name, value);
    }
    old.handlers = next.handlers;
    const { selectedIndex } = next as HTMLSelectElement; // changes when an option moves from `next` to `old`
    if (!("keep" in old.dataset)) updateChildren(old, next);
    if (isInput(old) && isInput(next)) {
        if (!keepsText(old, next.value) && old.value !== next.value) old.value = next.value;
        if (old.checked !== next.checked) old.checked = next.checked;
    }
    if (isSelect(old) && old.selectedIndex !== selectedIndex) old.selectedIndex = selectedIndex;
}
const isInput = (el: HTMLElement): el is HTMLInputElement => el.matches("input");
const isSelect = (el: HTMLElement): el is HTMLSelectElement => el.matches("select");

function updateChildren(old: HTMLElement, next: HTMLElement) {
    // A rename field is not part of the drawing: it stays, and must not be taken for another element.
    const isRename = (el: ChildNode | null) => (el as HTMLElement | null)?.classList?.contains("inline-rename-row");
    const left = ([...old.childNodes] as Drawn[]).filter((child) => !isRename(child));
    const children = ([...next.childNodes] as Drawn[]).map((child) => {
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
        if (isRename(place)) place = place!.nextSibling;
        if (place === child) place = child.nextSibling;
        else old.insertBefore(child, place);
    }
}

// Puts focus back where it was. If that is gone: elsewhere in the same row, then on the same button of a neighboring row.
function restoreFocus(focused: HTMLElement, row: Element | null | undefined, order: readonly HTMLElement[]) {
    if (document.activeElement && document.activeElement !== document.body) return;
    if (focused.isConnected) return focused.focus({ preventScroll: true });
    const at = order.indexOf(focused);
    const near = [...order.slice(at + 1), ...order.slice(0, at).reverse()].filter((el) => el.isConnected);
    const target = (row?.isConnected && row.querySelector<HTMLElement>(FOCUSABLE))
        || near.find((el) => el.dataset.key === focused.dataset.key) || near[0];
    target?.focus({ preventScroll: true });
}

// Draws the elements that `draw` returns. `subject` says what the area is about: when it changes, nothing is kept.
export function redraw(area: HTMLElement, subject: string, draw: () => HTMLElement[]) {
    const focused = area.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
    const row = focused?.parentElement!.closest("[data-key]");
    const order = focused ? [...area.querySelectorAll<HTMLElement>(FOCUSABLE)] : [];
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
