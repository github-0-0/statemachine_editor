// Undo/redo over string snapshots: call commit() after each real mutation.
export function createHistory({ serialize, restore, onChange = () => {}, limit = 100 }) {
    const undoStack = [];
    const redoStack = [];
    let current = serialize();
    const notify = () => onChange({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 });

    function step(from, to) {
        if (from.length === 0) return;
        to.push(current);
        current = from.pop();
        restore(current);
        notify();
    }

    return {
        commit() {
            const next = serialize();
            if (next === current) return;
            undoStack.push(current);
            if (undoStack.length > limit) undoStack.shift();
            redoStack.length = 0;
            current = next;
            notify();
        },
        reset() {
            undoStack.length = redoStack.length = 0;
            current = serialize();
            notify();
        },
        undo: () => step(undoStack, redoStack),
        redo: () => step(redoStack, undoStack),
    };
}
