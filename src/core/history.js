// Undo/redo over string snapshots: call commit() after each real mutation.
export function createHistory({ serialize, restore, onChange = () => {}, limit = 100 }) {
    const undoStack = [];
    const redoStack = [];
    // About the newest snapshot, until an undo or redo: the name of its edit, and what it removed from redoStack.
    let lastEdit = null;
    let dropped = [];
    let current = serialize();
    const notify = () => onChange({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 });

    function step(from, to) {
        if (from.length === 0) return;
        lastEdit = null;
        to.push(current);
        current = from.pop();
        restore(current);
        notify();
    }

    return {
        // If the newest snapshot is of the edit `replaces`, this one takes its place. If that leaves no
        // change, history is as if that edit never happened.
        commit({ edit = null, replaces = null } = {}) {
            const next = serialize();
            if (replaces && replaces === lastEdit) {
                lastEdit = null;
                current = undoStack.pop();
                redoStack.push(...dropped);
                notify();
            }
            if (next === current) return;
            undoStack.push(current);
            if (undoStack.length > limit) undoStack.shift();
            lastEdit = edit;
            dropped = redoStack.splice(0);
            current = next;
            notify();
        },
        reset() {
            undoStack.length = redoStack.length = 0;
            lastEdit = null;
            current = serialize();
            notify();
        },
        undo: () => step(undoStack, redoStack),
        redo: () => step(redoStack, undoStack),
    };
}
