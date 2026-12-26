// Freezes a value with all that is in it, and returns it.
export function freeze<T>(value: T): T {
    if (value && typeof value === "object") Object.values(value).forEach(freeze);
    return Object.freeze(value);
}
