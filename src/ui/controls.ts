import { inRange, type Limits } from "../core/registry.ts";
import { clearError, showRefusal } from "./banner.ts";
import { STORE_TYPING, keyed, on, type HandlerOf } from "./redraw.ts";

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = "") {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = className;
    return el;
}

export function field(labelText: string, control: HTMLElement) {
    const label = element("label", `${labelText} `, "leftright");
    label.append(control);
    return label;
}

// If onChange returns a reason, the text is refused and the field shows the old value again.
export function textInput(
    value: string | number | undefined, onChange: (text: string, field: HTMLInputElement) => string | undefined | void, type = "text",
) {
    const input = element("input", "", "form-input-65");
    input.type = type;
    input.defaultValue = String(value ?? ""); // what the store has
    input.isTyping = false; // true while it has text that is not in the store yet
    // `keptFor` is set by saving, see keepsText() in redraw.ts.
    const store = (field: HTMLInputElement, keptFor?: null) => {
        const reason = onChange(field.value.trim(), field);
        field.isTyping = false;
        field.keptFor = reason ? undefined : keptFor;
        if (!reason) return clearError();
        field.value = field.defaultValue;
        showRefusal(reason);
    };
    const showStored = (field: HTMLInputElement) => {
        field.value = field.defaultValue;
        field.keptFor = undefined;
    };
    on(input, "input", ({ currentTarget }) => { currentTarget.isTyping = true; });
    on(input, "change", ({ currentTarget: field }) => {
        if (field.keptFor === undefined || field.isTyping) store(field);
        else showStored(field);
    });
    // There is no "change" if the text is again what it was at first, although another one was saved in between.
    on(input, "blur", ({ currentTarget: field }) => {
        if (document.activeElement === field) return; // only the window lost the focus
        if (field.isTyping) store(field);
        else if (field.keptFor !== undefined) showStored(field);
    });
    on(input, STORE_TYPING, ({ currentTarget: field }) => { if (field.isTyping) store(field, null); });
    return input;
}

const labelOf = (control: HTMLElement) => control.getAttribute("aria-label") ?? (control.closest("label")!.firstChild as Text).data.trim();

function describeLimits({ min, max, integer, notZero }: Limits) {
    const range = max !== undefined ? ` from ${min} to ${max}` : min !== undefined ? `, ${min} or more` : "";
    return `a ${integer ? "whole " : ""}number${range}${notZero ? ", but not 0" : ""}`;
}

// Why a text cannot be used as the number called `name`, or undefined if it can.
export function numberProblem(name: string, text: string, limits: Limits = {}) {
    if (text === "" || !inRange(Number(text), limits)) return `${name} must be ${describeLimits(limits)}.`;
}

// An empty or out of range value is refused.
export function numberInput(value: number, limits: Limits = {}, onChange: (value: number) => void) {
    const input = textInput(value, (text, field) => {
        const problem = numberProblem(labelOf(field), text, limits);
        if (problem) return problem;
        onChange(Number(text));
    }, "number");
    // Otherwise Chromium changes the value of a focused field instead of scrolling.
    input.addEventListener("wheel", ({ currentTarget }) => (currentTarget as HTMLElement).blur(), { passive: true });
    const { min, max, integer } = limits;
    input.step = integer ? "1" : "any";
    if (min !== undefined) input.min = String(min);
    if (max !== undefined) input.max = String(max);
    if (min !== undefined) input.title = max === undefined ? `${min} or more` : `${min} to ${max}`;
    return input;
}

// An option is [value, label].
export type SelectOption = readonly [value: string, label: string];

export function select(options: readonly SelectOption[], value: string | undefined, onChange: (value: string) => void) {
    const el = element("select", "", "form-input-65");
    el.append(...options.map(([key, label]) => new Option(label, key)));
    el.value = value ?? "";
    el.isTyping = false;
    on(el, "change", ({ currentTarget }) => onChange(currentTarget.value));
    return el;
}

export function checkbox(value: unknown, onChange: (isChecked: boolean) => void) {
    const box = element("input");
    box.type = "checkbox";
    box.checked = value === true;
    box.isTyping = false;
    on(box, "change", ({ currentTarget }) => onChange(currentTarget.checked));
    return box;
}

// Enter in the field does what the button does. Then the field has focus, ready for the next name.
export function addOnEnter(button: HTMLElement, input: HTMLInputElement) {
    ignoreHeldKeys(button);
    input.addEventListener("input", () => { input.isTyping = true; });
    input.addEventListener("keydown", (event) => {
        // While composing, Enter only accepts the suggested text.
        if (event.key !== "Enter" || event.repeat || event.isComposing) return;
        event.preventDefault();
        button.click();
        input.focus();
    });
}

// Call this when the text of a field was used to add something. Until something is typed again, undo and redo are for the project.
export function emptyField(input: HTMLInputElement) {
    input.value = "";
    input.isTyping = false;
}

// Holding Enter or Space down on this button counts as one press.
export function ignoreHeldKeys<T extends HTMLElement>(el: T) {
    el.addEventListener("keydown", (event) => {
        if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
    });
    return el;
}

// The name for screen readers, when what is on screen is a symbol or does not say which item it is about.
export function named<T extends HTMLElement>(name: string, el: T) {
    el.setAttribute("aria-label", name);
    return el;
}

export function button(label: string, title: string, onClick: HandlerOf<HTMLButtonElement, "click">) {
    const el = element("button", label, "form-btn");
    el.type = "button";
    el.title = title;
    on(el, "click", onClick);
    return keyed(title, el);
}

export function buttonRow(...buttons: HTMLElement[]) {
    const row = element("div", "", "hw-buttons");
    row.append(...buttons);
    return row;
}
