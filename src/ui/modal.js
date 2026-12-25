import { clearError, showBanner } from "./banner.js";
import { ignoreHeldKeys } from "./controls.js";

const byId = (id) => document.getElementById(id);
const ANSWER_FIRST = "Answer the open question first, then try again.";

export const isModalOpen = () => document.querySelector("dialog[open]") !== null;

// Opens a dialog. `prepare` fills it, and gets the function that closes it with an answer.
// Resolves to that answer, or to null after Cancel or Escape.
// The browser keeps the focus inside the dialog, and gives it back afterwards.
async function ask(dialog, cancelButton, prepare) {
    await null; // what was just stored is drawn first, because Chromium loses the caret of a field redrawn behind the question
    if (isModalOpen()) { // must not take over the answer to the first question
        showBanner(ANSWER_FIRST);
        return null;
    }
    const field = document.activeElement;
    const { selectionStart, selectionEnd } = field;
    return new Promise((resolve) => {
        const answer = (value) => {
            dialog.close();
            clearError(ANSWER_FIRST);
            // Chromium loses the caret. Number fields do not tell where it is.
            if (typeof selectionStart === "number") field.setSelectionRange(selectionStart, selectionEnd);
            resolve(value);
        };
        cancelButton.onclick = () => answer(null);
        dialog.oncancel = (event) => { // Escape
            event.preventDefault();
            answer(null);
        };
        prepare(answer);
        dialog.showModal();
        cancelButton.focus();
    });
}

// In-app replacement for window.confirm(). Resolves to true or false.
export async function confirmAction(message) {
    const isAccepted = await ask(byId("confirmDialogue"), byId("confirmCancelBtn"), (answer) => {
        byId("confirmMessage").textContent = message;
        byId("confirmOkBtn").onclick = () => answer(true);
    });
    return isAccepted === true;
}

// Shows a button for each of the options, which are [ID, name]. Resolves to the ID of the chosen one, or to null.
export function chooseOne(title, options) {
    return ask(byId("choiceDialogue"), byId("choiceCancelBtn"), (answer) => {
        byId("choiceTitle").textContent = title;
        byId("choiceList").replaceChildren(...options.map(([id, name]) => {
            const choice = document.createElement("button");
            choice.type = "button";
            choice.textContent = name;
            choice.addEventListener("click", () => answer(id));
            ignoreHeldKeys(choice);
            return choice;
        }));
    });
}
