import { inRange } from "../core/registry.js";
import { showBanner } from "./banner.js";
import { keyed, on } from "./redraw.js";

export function element(tag, text = "", className = "") {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = className;
    return el;
}

export function field(labelText, control) {
    const label = element("label", `${labelText} `, "leftright");
    label.append(control);
    return label;
}

// If onChange returns false, the text is refused and the field shows the old value again.
export function textInput(value, onChange, type = "text") {
    const input = element("input", "", "form-input-65");
    input.type = type;
    input.defaultValue = value ?? ""; // what the store has
    input.isTyping = false; // true while it has text that is not in the store yet
    on(input, "input", ({ currentTarget }) => { currentTarget.isTyping = true; });
    on(input, "blur", ({ currentTarget }) => { currentTarget.isTyping = false; });
    on(input, "change", ({ currentTarget }) => {
        currentTarget.isTyping = false;
        if (onChange(currentTarget.value.trim()) === false) currentTarget.value = currentTarget.defaultValue;
    });
    return input;
}

// An empty or out of range value is refused.
export function numberInput(value, limits = {}, onChange) {
    const input = textInput(value, (text) => {
        const next = Number(text);
        if (limits.notZero && text !== "" && next === 0) showBanner("This setting cannot be 0.");
        if (text === "" || !inRange(next, limits)) return false;
        onChange(next);
    }, "number");
    // Otherwise Chromium changes the value of a focused field instead of scrolling.
    input.addEventListener("wheel", ({ currentTarget }) => currentTarget.blur(), { passive: true });
    const { min, max, integer } = limits;
    input.step = integer ? 1 : "any";
    if (min !== undefined) input.min = min;
    if (max !== undefined) input.max = max;
    if (min !== undefined) input.title = max === undefined ? `${min} or more` : `${min} to ${max}`;
    return input;
}

export function select(options, value, onChange) {
    const el = element("select", "", "form-input-65");
    el.append(...options.map(([key, label]) => new Option(label, key)));
    el.value = value ?? "";
    el.isTyping = false;
    on(el, "change", ({ currentTarget }) => onChange(currentTarget.value));
    return el;
}

export function checkbox(value, onChange) {
    const box = element("input");
    box.type = "checkbox";
    box.checked = value === true;
    box.isTyping = false;
    on(box, "change", ({ currentTarget }) => onChange(currentTarget.checked));
    return box;
}

// Enter in any of the fields does what the button does. Then the first field has focus, ready for the next name.
export function addOnEnter(button, ...fields) {
    for (const input of fields) {
        input.addEventListener("input", () => { input.isTyping = true; });
        input.addEventListener("keydown", (event) => {
            // While composing, Enter only accepts the suggested text.
            if (event.key !== "Enter" || event.repeat || event.isComposing) return;
            event.preventDefault();
            button.click();
            fields[0].focus();
        });
    }
}

// Call this when the text of a field was used to add something. Until something is typed again, undo and redo are for the project.
export function emptyField(input) {
    input.value = "";
    input.isTyping = false;
}

// The name for screen readers, when what is on screen is a symbol or does not say which item it is about.
export function named(name, el) {
    el.setAttribute("aria-label", name);
    return el;
}

export function button(label, title, onClick) {
    const el = element("button", label, "form-btn");
    el.type = "button";
    el.title = title;
    on(el, "click", onClick);
    return keyed(title, el);
}
