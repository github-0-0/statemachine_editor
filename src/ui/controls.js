import { inRange } from "../core/registry.js";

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

export function textInput(value, onChange, type = "text") {
    const input = element("input", "", "form-input-65");
    input.type = type;
    input.value = value ?? "";
    input.addEventListener("change", () => onChange(input.value.trim()));
    return input;
}

// Calls onChange with the old value if the new one is empty or out of range, so the view resets.
export function numberInput(value, limits = {}, onChange) {
    const input = textInput(value, (text) => {
        const next = Number(text);
        onChange(text !== "" && inRange(next, limits) ? next : value);
    }, "number");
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
    el.addEventListener("change", () => onChange(el.value));
    return el;
}

export function checkbox(value, onChange) {
    const box = element("input");
    box.type = "checkbox";
    box.checked = value === true;
    box.addEventListener("change", () => onChange(box.checked));
    return box;
}

export function button(label, title, onClick) {
    const el = element("button", label, "form-btn");
    el.type = "button";
    el.title = title;
    el.addEventListener("click", onClick);
    return el;
}
