let timer = null;
const banner = () => document.getElementById("statusBanner");

export function showBanner(message, isSuccess = false) {
    document.getElementById("statusBannerText").textContent = message;
    banner().classList.toggle("success", isSuccess);
    banner().classList.add("visible");
    clearTimeout(timer);
    timer = setTimeout(hideBanner, 3500);
}

export function hideBanner() {
    banner().classList.remove("visible");
}
