import { readSetting, writeSetting } from "../core/storage.ts";
import { byId } from "./by-id.ts";

export function setupAppearanceToggles() {
    const root = document.documentElement;
    const theme = byId<HTMLInputElement>("theme-toggle");
    const style = byId<HTMLInputElement>("style-toggle");
    theme.checked = root.dataset.theme === "dark";
    style.checked = root.dataset.style === "flat";

    theme.addEventListener("change", () => {
        root.dataset.theme = theme.checked ? "dark" : "light";
        writeSetting("theme", root.dataset.theme);
    });
    style.addEventListener("change", () => {
        root.dataset.style = style.checked ? "flat" : "original";
        writeSetting("monophonic-ui-style", root.dataset.style);
    });
}

interface SidebarOptions {
    sideId: string;
    toggleId: string;
    expandId: string;
    storageKey: string;
    openSymbol: string;
    closedSymbol: string;
}
export interface Sidebar {
    isCollapsed: () => boolean;
    set: (collapsed: boolean) => void;
}

export function setupSidebar({ sideId, toggleId, expandId, storageKey, openSymbol, closedSymbol }: SidebarOptions): Sidebar {
    const side = byId(sideId);
    const toggle = byId(toggleId);

    function apply(collapsed: boolean) {
        side.classList.toggle("collapsed", collapsed);
        toggle.textContent = collapsed ? closedSymbol : openSymbol;
        const action = collapsed ? "Expand" : "Collapse";
        toggle.title = `${action} panel (H for both)`;
        toggle.setAttribute("aria-label", `${action} ${byId(expandId).textContent!.toLowerCase()}`);
    }
    const isCollapsed = () => side.classList.contains("collapsed");
    function set(collapsed: boolean) {
        if (side.contains(document.activeElement)) toggle.focus(); // the control that has focus can be hidden next
        apply(collapsed);
        writeSetting(storageKey, String(collapsed));
    }

    apply(readSetting(storageKey) === "true");
    toggle.addEventListener("click", () => set(!isCollapsed()));
    byId(expandId).addEventListener("click", () => set(false));
    return { isCollapsed, set };
}

export function showView(name: ViewName) {
    document.querySelector<HTMLElement>(`[data-view-tab="${name}"]:not(.active)`)?.click();
}

// The tabs, by their `data-view-tab` in idx.html.
export type ViewName = "fsm" | "assign" | "hardware" | "subsystems" | "paths" | "saves" | "preview3d" | "simulation" | "problems";

export function setupViewTabs(onShow: (view: ViewName) => void = () => {}) {
    const tabs = document.querySelectorAll<HTMLElement>("[data-view-tab]");
    const panels = document.querySelectorAll<HTMLElement>("[data-view-panel]");

    for (const tab of tabs) {
        tab.addEventListener("click", () => {
            for (const other of tabs) {
                other.classList.toggle("active", other === tab);
                other.setAttribute("aria-selected", String(other === tab));
            }
            for (const panel of panels) {
                panel.classList.toggle("active", panel.dataset.viewPanel === tab.dataset.viewTab);
            }
            // Without a step for the browser's Back button, which would leave the open tab by surprise.
            history.replaceState(null, "", `#${tab.dataset.link}`);
            onShow(tab.dataset.viewTab as ViewName);
        });
    }
}

// Opens the tab that the address names, such as #hardware. So a reload stays on its tab.
export function openLinkedTab() {
    const link = CSS.escape(location.hash.slice(1));
    document.querySelector<HTMLElement>(`[data-link="${link}"]:not(.active)`)?.click();
}
