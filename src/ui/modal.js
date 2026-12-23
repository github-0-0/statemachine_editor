const byId = (id) => document.getElementById(id);

// Opens a dialog and returns a function that closes it. Escape also closes it.
export function openModal(dialog, onClose = () => {}) {
    const previousFocus = document.activeElement;
    const onKeyDown = (event) => {
        if (event.key === "Escape") close();
    };

    function close() {
        dialog.classList.add("hidden");
        dialog.setAttribute("aria-hidden", "true");
        document.removeEventListener("keydown", onKeyDown);
        previousFocus?.focus();
        onClose();
    }

    dialog.classList.remove("hidden");
    dialog.setAttribute("aria-hidden", "false");
    document.addEventListener("keydown", onKeyDown);
    dialog.querySelector("button")?.focus();
    return close;
}

// In-app replacement for window.confirm(). Resolves to true or false.
export function confirmAction(message) {
    return new Promise((resolve) => {
        let accepted = false;
        byId("confirmMessage").textContent = message;
        const close = openModal(byId("confirmDialogue"), () => resolve(accepted));
        byId("confirmCancelBtn").onclick = close;
        byId("confirmOkBtn").onclick = () => {
            accepted = true;
            close();
        };
    });
}
