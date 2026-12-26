import * as store from "../core/store.ts";
import { clearError, showRefusal } from "./banner.ts";
import { afterPress } from "./press.ts";
import { byId } from "./by-id.ts";
import { STORE_TYPING } from "./redraw.ts";
import type { Entity } from "../core/types.ts";

let removeRow = () => {}; // of the last rename

// The field and the button that opens it can take each other's place. So the second press of a double-click is dropped.
function dropSecondPress() {
    for (const type of ["mousedown", "click"] as const) {
        document.addEventListener(type, (event) => {
            if (event.detail < 2) return;
            event.preventDefault();
            event.stopPropagation();
        }, { capture: true, once: true });
    }
}

export function startInlineRename(labelEl: HTMLElement, currentName: string, onCommit: (name: string) => void, onEnd = () => {}) {
    if (labelEl.dataset.renaming) return;
    removeRow();
    const opener = document.activeElement as HTMLElement | null;
    labelEl.dataset.renaming = "true";

    const template = byId<HTMLTemplateElement>("tpl-inline-rename");
    const row = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
    const input = row.querySelector<HTMLInputElement>(".inline-rename-input")!;
    let finished = false;

    function finish(save: boolean, hasLeft = false) {
        if (finished) return; // removing the row fires focusout again
        finished = true;
        const nextName = input.value.trim();
        delete labelEl.dataset.renaming;
        let isRemoved = false;
        const remove = () => {
            if (isRemoved) return;
            isRemoved = true;
            labelEl.classList.remove("is-renaming");
            row.remove();
        };
        removeRow = remove;
        afterPress(remove);
        if (!hasLeft) opener?.focus();
        if (save && !nextName) showRefusal("A name cannot be empty.");
        else if (save && nextName !== currentName) onCommit(nextName);
        afterPress(onEnd);
    }

    for (const type of ["pointerdown", "pointerup", "dblclick", "contextmenu"]) {
        row.addEventListener(type, (event) => event.stopPropagation());
    }
    row.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const button = (event.target as Element).closest("button");
        if (!button) return;
        finish(button.matches(".inline-rename-ok"));
        dropSecondPress();
    });
    input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        finish(event.key === "Enter");
    });
    // Save on blur, unless focus moved to the row's own buttons.
    row.addEventListener("focusout", (event) => {
        if (!row.contains(event.relatedTarget as Node | null)) finish(true, true);
    });

    row.addEventListener(STORE_TYPING, () => { if (input.isTyping) finish(true); });

    input.isTyping = false; // a redraw saves the new name if there is one
    input.addEventListener("input", () => { input.isTyping = true; });
    input.setAttribute("aria-label", `New name for ${currentName}`);
    input.value = currentName;
    labelEl.textContent = currentName; // the last rename may not be drawn yet, and redraws skip this label from now on
    labelEl.classList.add("is-renaming");
    labelEl.after(row);
    input.focus();
    input.select();
    dropSecondPress();
}

// Gives a state, trigger, subsystem or sensor the name that was typed.
export function renameEntity(entity: Entity | undefined, value: string) {
    if (!entity || !store.get(entity.id)) return;
    const reason = store.rename(entity.id, value);
    if (reason) return showRefusal(reason);
    clearError();
}
