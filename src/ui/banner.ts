import { byId } from "./by-id.ts";
import { afterPress } from "./press.ts";

let timer: ReturnType<typeof setTimeout> | undefined;
let isOldError = false; // an error that can go before it is closed
let refusal = ""; // why typed text was refused by the last key or press
const banner = () => byId("statusBanner");
const text = () => byId("statusBannerText");

// A success goes away by itself. An error is shown until it is closed, another message replaces it, or clearError()
// is called. With `stays`, clearError() does not close it.
export function showBanner(message: string, isSuccess = false, stays = false) {
    refusal = "";
    afterPress(() => { // it can cover what is being clicked
        banner().setAttribute("role", isSuccess ? "status" : "alert"); // before the text, so that screen readers announce it that way
        text().textContent = message;
        banner().classList.toggle("success", isSuccess);
        banner().classList.add("visible");
        isOldError = !isSuccess && !stays;
        clearTimeout(timer);
        if (isSuccess && !stays) timer = setTimeout(hideBanner, 3500);
    });
}

// Says why typed text was not stored. A message about saving repeats it with newRefusal(), instead of hiding it.
export function showRefusal(reason: string) {
    showBanner(reason);
    refusal = reason;
}

// What the key or press that is being handled refused. Pressing SAVE can leave a field first, which stores its text.
export const newRefusal = () => refusal;
for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, () => { refusal = ""; }, true);

export function hideBanner() {
    refusal = "";
    banner().classList.remove("visible");
}

// Call this when something was added or renamed, so that an error from an earlier try does not stay.
// With a message, it closes only that one.
export function clearError(message = text().textContent) {
    if (isOldError && text().textContent === message) hideBanner();
}

export function closeError() {
    if (!banner().classList.contains("success")) hideBanner();
}
