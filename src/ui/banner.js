import { afterPress } from "./press.js";

let timer = null;
let isOldError = false; // an error that can go before it is closed
let refusal = ""; // why typed text was refused, while that is the message on screen
const banner = () => document.getElementById("statusBanner");
const text = () => document.getElementById("statusBannerText");

// A success goes away by itself. An error is shown until it is closed, another message replaces it, or clearError()
// is called. With `stays`, clearError() does not close it.
export function showBanner(message, isSuccess = false, stays = false) {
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

// Says why typed text was not stored. A message about saving repeats it with shownRefusal(), instead of hiding it.
export function showRefusal(reason) {
    showBanner(reason);
    refusal = reason;
}

export const shownRefusal = () => refusal;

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
