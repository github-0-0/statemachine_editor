// Graph code calls changed() after a mutation. Calls in one task are merged.
let listener = () => {};
let queued = false;
let options = {};

export function onGraphChange(callback) {
    listener = callback;
}

// An edit can have a name: any object. A later one can take its place in the history with `replaces`, if there was
// no other edit in between.
export function changed({ edit, replaces } = {}) {
    if (edit) options.edit = edit;
    if (replaces) options.replaces = replaces;
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
        const merged = options;
        options = {};
        queued = false;
        listener(merged);
    });
}
