import { afterPress } from "./press.js";

let timer = null;
let isOldError = false; // an error that can go before it is closed
let refusal = ""; // why typed text was refused, while that is the message on screen
const banner = () => document.getElementById("statusBanner");

// With `stays`, the message is shown until it is closed or another one replaces it.
export function showBanner(message, isSuccess = false, stays = false) {
    refusal = "";
    afterPress(() => { // it can cover what is being clicked
        document.getElementById("statusBannerText").textContent = message;
        banner().classList.toggle("success", isSuccess);
        banner().classList.add("visible");
        isOldError = !isSuccess && !stays;
        clearTimeout(timer);
        if (!stays) timer = setTimeout(hideBanner, 3500);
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
export function clearError() {
    if (isOldError) hideBanner();
}
