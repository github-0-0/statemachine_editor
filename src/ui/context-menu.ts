// The menu of a right-click, or of a button. There is one at a time.
import { element, ignoreHeldKeys, named } from "./controls.ts";

const EDGE_GAP = 8; // px to the edges of the window

export type MenuItem = readonly [label: string, action: () => void];

let menu: HTMLElement | null = null; // the element
let opener: HTMLElement | null = null; // had the focus before, and gets it back

function close({ returnsFocus = false } = {}) {
    if (!menu) return;
    const el = menu;
    menu = null; // before the focus leaves it
    if (returnsFocus) opener?.focus({ preventScroll: true });
    el.remove();
}

export const closeContextMenu = () => close();

function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey) return close({ returnsFocus: true }); // a shortcut, such as undo
    event.stopPropagation(); // the keys of the board
    if (event.key === "Escape" || event.key === "Tab") {
        event.preventDefault();
        return close({ returnsFocus: true });
    }
    const items = [...menu!.children] as HTMLElement[];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const steps: Record<string, number> = { ArrowDown: (at + 1) % items.length, ArrowUp: at - 1, Home: 0, End: -1 };
    const next = steps[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items.at(next)!.focus();
}

// The menu opens at this place in the window, such as that of the right-click.
export function openContextMenu(name: string, items: readonly MenuItem[], { clientX, clientY }: Pick<MouseEvent, "clientX" | "clientY">) {
    close();
    opener = document.activeElement as HTMLElement | null;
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
    (menu.firstElementChild as HTMLElement).focus();
}

document.addEventListener("pointerdown", ({ target }) => { if (!menu?.contains(target as Node)) close(); }, true);
document.addEventListener("scroll", ({ target }) => { if (target !== menu) close(); }, true);
window.addEventListener("resize", closeContextMenu);
