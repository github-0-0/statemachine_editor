// The menu of a right-click. There is one at a time.
import { element, ignoreHeldKeys, named } from "./controls.ts";

const EDGE_GAP = 8; // px to the edges of the window

let menu = null; // the element
let opener = null; // had the focus before, and gets it back

function close({ returnsFocus = false } = {}) {
    if (!menu) return;
    const el = menu;
    menu = null; // before the focus leaves it
    if (returnsFocus) opener?.focus({ preventScroll: true });
    el.remove();
}

export const closeContextMenu = () => close();

function onKeyDown(event) {
    if (event.ctrlKey || event.metaKey) return close({ returnsFocus: true }); // a shortcut, such as undo
    event.stopPropagation(); // the keys of the board
    if (event.key === "Escape" || event.key === "Tab") {
        event.preventDefault();
        return close({ returnsFocus: true });
    }
    const items = [...menu.children];
    const at = items.indexOf(document.activeElement);
    const next = { ArrowDown: (at + 1) % items.length, ArrowUp: at - 1, Home: 0, End: -1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items.at(next).focus();
}

// `items` is a list of [label, action]. The menu opens at the event of the right-click.
export function openContextMenu(name, items, { clientX, clientY }) {
    close();
    opener = document.activeElement;
    menu = named(name, element("div", "", "add-menu"));
    menu.setAttribute("role", "menu");
    menu.append(...items.map(([label, action]) => {
        const item = ignoreHeldKeys(element("button", label));
        item.type = "button";
        item.setAttribute("role", "menuitem");
        item.addEventListener("click", () => {
            close({ returnsFocus: true }); // before the action, which can move it
            action();
        });
        return item;
    }));
    menu.addEventListener("keydown", onKeyDown);
    menu.addEventListener("contextmenu", (event) => event.preventDefault());
    document.body.append(menu);
    menu.style.left = `${Math.max(EDGE_GAP, Math.min(clientX, innerWidth - menu.offsetWidth - EDGE_GAP))}px`;
    menu.style.top = `${Math.max(EDGE_GAP, Math.min(clientY, innerHeight - menu.offsetHeight - EDGE_GAP))}px`;
    menu.firstElementChild.focus();
}

document.addEventListener("pointerdown", ({ target }) => { if (!menu?.contains(target)) close(); }, true);
document.addEventListener("scroll", ({ target }) => { if (target !== menu) close(); }, true);
window.addEventListener("resize", closeContextMenu);
