// Drawing between pressing and releasing the mouse button can move a control away from under the pointer,
// and then its click is lost. So drawing waits for the release. Data is never held back.
const LONGEST = 2000; // ms. Some releases are never reported, such as after opening a dropdown.
let isPressed = false;
let timer: ReturnType<typeof setTimeout> | undefined;
const waiting = new Set<() => void>();

// Runs `work` now, or right after the click if the button is held down. The same function runs only once.
export function afterPress(work: () => void) {
    if (isPressed) waiting.add(work);
    else work();
}

function release() {
    clearTimeout(timer);
    isPressed = false;
    const works = [...waiting];
    waiting.clear();
    for (const work of works) work();
}

function press({ button, target }: PointerEvent | MouseEvent) {
    if (button !== 0) return;
    // Drawing moves nothing on the board, and a node should show in the inspector as soon as it is pressed.
    if (target instanceof Element && target.closest("#board")) return release();
    isPressed = true;
    clearTimeout(timer);
    timer = setTimeout(release, LONGEST);
}

// For a press that did not end in a click. A click comes in the same task as the release, so before this.
function releaseSoon() {
    if (!isPressed) return;
    clearTimeout(timer);
    timer = setTimeout(release);
}

// Touch sends the mouse events after its pointer events.
for (const type of ["pointerdown", "mousedown"] as const) window.addEventListener(type, press, true);
// "input" is a choice from a dropdown.
for (const type of ["pointerup", "mouseup", "pointercancel", "input"]) window.addEventListener(type, releaseSoon, true);
window.addEventListener("pointermove", ({ buttons }) => { if (!buttons) releaseSoon(); }, true);
// Draws after the handlers of what was clicked. A checkbox only has its new value for good when it sends "change".
const isCheckbox = (target: EventTarget | null) => (target as HTMLInputElement).type === "checkbox";
window.addEventListener("click", ({ target }) => { if (!isCheckbox(target)) release(); });
window.addEventListener("change", ({ target }) => { if (isCheckbox(target)) release(); });
