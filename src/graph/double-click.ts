// Which clicks on the board make a double-click. The browser also reports one when a press moved something or had a
// modifier.
let lastClick: object | null = null; // what the last press clicked, or null if it did something else
let clickBefore: object | null = null; // the same for the press before it
document.addEventListener("pointerdown", () => {
    clickBefore = lastClick;
    lastClick = null;
}, true);

// Call this for each plain click that can be a part of a double-click.
export function countClick(object: object) {
    lastClick = object;
}

export const isDoubleClick = (object: object) => lastClick === object && clickBefore === object;
