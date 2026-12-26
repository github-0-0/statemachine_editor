import { clearError, showBanner } from "./banner.ts";
import { byId } from "./by-id.ts";
import { ignoreHeldKeys } from "./controls.ts";

const ANSWER_FIRST = "Answer the open question first, then try again.";

export const isModalOpen = () => document.querySelector("dialog[open]") !== null;

// Opens a dialog. `prepare` fills it, and gets the function that closes it with an answer.
// Resolves to that answer, or to null after Cancel or Escape.
// The browser keeps the focus inside the dialog, and gives it back afterwards.
async function ask<T>(dialog: HTMLDialogElement, cancelButton: HTMLElement, prepare: (answer: (value: T) => void) => void, firstFocus = cancelButton): Promise<T | null> {
    await null; // what was just stored is drawn first, because Chromium loses the caret of a field redrawn behind the question
    if (isModalOpen()) { // must not take over the answer to the first question
        showBanner(ANSWER_FIRST);
        return null;
    }
    const field = document.activeElement as HTMLInputElement;
    const { selectionStart, selectionEnd } = field;
    return new Promise((resolve) => {
        const answer = (value: T | null) => {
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
        firstFocus.focus();
        if (firstFocus instanceof HTMLInputElement) firstFocus.select();
    });
}

// In-app replacement for window.confirm(). Resolves to true or false.
export async function confirmAction(message: string) {
    const isAccepted = await ask<boolean>(byId<HTMLDialogElement>("confirmDialogue"), byId("confirmCancelBtn"), (answer) => {
        byId("confirmMessage").textContent = message;
        byId("confirmOkBtn").onclick = () => answer(true);
    });
    return isAccepted === true;
}

// Shows a button for each of the options, which are [ID, name]. Resolves to the ID of the chosen one, or to null.
export function chooseOne(title: string, options: readonly (readonly [id: string, name: string])[]) {
    return ask<string>(byId<HTMLDialogElement>("choiceDialogue"), byId("choiceCancelBtn"), (answer) => {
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

// Shows a form with these fields. Resolves to true after its Add button or Enter, or to false.
// While `findProblem` returns a text, the form shows that and stays open.
export async function fillIn(title: string, rows: readonly HTMLElement[], findProblem: () => string | undefined) {
    const firstField = rows[0].querySelector("input")!;
    const isAccepted = await ask<boolean>(byId<HTMLDialogElement>("formDialogue"), byId("formCancelBtn"), (answer) => {
        const problem = byId("formProblem");
        problem.textContent = "";
        byId("formTitle").textContent = title;
        byId("formFields").replaceChildren(...rows);
        byId("formDialogue").querySelector("form")!.onsubmit = (event) => {
            event.preventDefault();
            problem.textContent = findProblem() ?? "";
            if (!problem.textContent) answer(true);
        };
    }, firstField);
    return isAccepted === true;
}
