export function startInlineRename(labelEl, currentName, onCommit) {
    if (!labelEl || labelEl.dataset.renaming) return;
    labelEl.dataset.renaming = "true";

    const template = document.getElementById("tpl-inline-rename");
    const row = template.content.firstElementChild.cloneNode(true);
    const input = row.querySelector(".inline-rename-input");
    let finished = false;

    function finish(save) {
        if (finished) return; // removing the row fires focusout again
        finished = true;
        const nextName = input.value.trim();
        delete labelEl.dataset.renaming;
        labelEl.classList.remove("is-renaming");
        row.remove();
        if (save && nextName && nextName !== currentName) onCommit(nextName);
    }

    for (const type of ["pointerdown", "pointerup", "dblclick"]) {
        row.addEventListener(type, (event) => event.stopPropagation());
    }
    row.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (event.target.closest(".inline-rename-ok")) finish(true);
        if (event.target.closest(".inline-rename-cancel")) finish(false);
    });
    input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        finish(event.key === "Enter");
    });
    // Save on blur, unless focus moved to the row's own buttons.
    row.addEventListener("focusout", (event) => {
        if (!row.contains(event.relatedTarget)) finish(true);
    });

    input.value = currentName;
    labelEl.classList.add("is-renaming");
    labelEl.after(row);
    input.focus();
    input.select();
}
