// Freezes a value with all that is in it, and returns it.
export function freeze(value) {
    if (value && typeof value === "object") Object.values(value).forEach(freeze);
    return Object.freeze(value);
}
