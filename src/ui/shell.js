import { readSetting, writeSetting } from "../core/storage.js";

const byId = (id) => document.getElementById(id);

export function setupAppearanceToggles() {
    const root = document.documentElement;
    const theme = byId("theme-toggle");
    const style = byId("style-toggle");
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

export function setupSidebar({ sideId, toggleId, expandId, storageKey, openSymbol, closedSymbol }) {
    const side = byId(sideId);
    const toggle = byId(toggleId);

    function apply(collapsed) {
        side.classList.toggle("collapsed", collapsed);
        toggle.textContent = collapsed ? closedSymbol : openSymbol;
        const action = collapsed ? "Expand" : "Collapse";
        toggle.title = `${action} panel (H for both)`;
        toggle.setAttribute("aria-label", `${action} ${byId(expandId).textContent.toLowerCase()}`);
    }
    const isCollapsed = () => side.classList.contains("collapsed");
    function set(collapsed) {
        if (side.contains(document.activeElement)) toggle.focus(); // the control that has focus can be hidden next
        apply(collapsed);
        writeSetting(storageKey, String(collapsed));
    }

    apply(readSetting(storageKey) === "true");
    toggle.addEventListener("click", () => set(!isCollapsed()));
    byId(expandId).addEventListener("click", () => set(false));
    return { isCollapsed, set };
}

export function showView(name) {
    document.querySelector(`[data-view-tab="${name}"]:not(.active)`)?.click();
}

export function setupViewTabs(onShow = () => {}) {
    const tabs = document.querySelectorAll("[data-view-tab]");
    const panels = document.querySelectorAll("[data-view-panel]");

    for (const tab of tabs) {
        tab.addEventListener("click", () => {
            for (const other of tabs) {
                other.classList.toggle("active", other === tab);
                other.setAttribute("aria-selected", String(other === tab));
            }
            for (const panel of panels) {
                panel.classList.toggle("active", panel.dataset.viewPanel === tab.dataset.viewTab);
            }
            onShow(tab.dataset.viewTab);
        });
    }
}
