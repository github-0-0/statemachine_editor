// Graph code calls changed() after a mutation. Calls in one task are merged.
let listener = () => {};
let queued = false;

export function onGraphChange(callback: () => void) {
    listener = callback;
}

export function changed() {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
        queued = false;
        listener();
    });
}
