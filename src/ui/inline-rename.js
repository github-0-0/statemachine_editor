import * as store from "../core/store.js";
import { clearError, showRefusal } from "./banner.js";
import { afterPress } from "./press.js";
import { STORE_TYPING } from "./redraw.js";

let removeRow = () => {}; // of the last rename

// The field and the button that opens it can take each other's place. So the second press of a double-click is dropped.
function dropSecondPress() {
    for (const type of ["mousedown", "click"]) {
        document.addEventListener(type, (event) => {
            if (event.detail < 2) return;
            event.preventDefault();
            event.stopPropagation();
        }, { capture: true, once: true });
    }
}

export function startInlineRename(labelEl, currentName, onCommit, onEnd = () => {}) {
    if (!labelEl || labelEl.dataset.renaming) return;
    removeRow();
    const opener = document.activeElement;
    labelEl.dataset.renaming = "true";

    const template = document.getElementById("tpl-inline-rename");
    const row = template.content.firstElementChild.cloneNode(true);
    const input = row.querySelector(".inline-rename-input");
    let finished = false;

    function finish(save, hasLeft = false) {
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
        const button = event.target.closest("button");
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
        if (!row.contains(event.relatedTarget)) finish(true, true);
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
export function renameEntity(entity, value) {
    if (!store.get(entity?.id)) return;
    const name = value.toUpperCase();
    if (store.isNameTaken({ ...entity, name })) return showRefusal(`"${name}" already exists.`);
    store.update(entity.id, { name });
    clearError();
}
