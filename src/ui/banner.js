import { afterPress } from "./press.js";

let timer = null;
let isOldError = false; // an error that can go before it is closed
const banner = () => document.getElementById("statusBanner");

// With `stays`, the message is shown until it is closed or another one replaces it.
export function showBanner(message, isSuccess = false, stays = false) {
    afterPress(() => { // it can cover what is being clicked
        document.getElementById("statusBannerText").textContent = message;
        banner().classList.toggle("success", isSuccess);
        banner().classList.add("visible");
        isOldError = !isSuccess && !stays;
        clearTimeout(timer);
        if (!stays) timer = setTimeout(hideBanner, 3500);
    });
}

export function hideBanner() {
    banner().classList.remove("visible");
}

// Call this when something was added or renamed, so that an error from an earlier try does not stay.
export function clearError() {
    if (isOldError) hideBanner();
}
