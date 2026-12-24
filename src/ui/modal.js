import { showBanner } from "./banner.js";

const byId = (id) => document.getElementById(id);

export const isModalOpen = () => document.querySelector("dialog[open]") !== null;

// In-app replacement for window.confirm(). Resolves to true or false.
// The browser keeps the focus inside the dialog, and gives it back afterwards.
export async function confirmAction(message) {
    await null; // what was just stored is drawn first, because Chromium loses the caret of a field redrawn behind the question
    if (isModalOpen()) { // must not take over the answer to the first question
        showBanner("Answer the open question first, then try again.");
        return false;
    }
    const dialog = byId("confirmDialogue");
    byId("confirmMessage").textContent = message;
    dialog.showModal();
    byId("confirmCancelBtn").focus();
    return new Promise((resolve) => {
        const answer = (accepted) => {
            dialog.close();
            resolve(accepted);
        };
        byId("confirmCancelBtn").onclick = () => answer(false);
        byId("confirmOkBtn").onclick = () => answer(true);
        dialog.oncancel = (event) => { // Escape
            event.preventDefault();
            answer(false);
        };
    });
}
