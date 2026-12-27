export interface HistoryOptions {
    serialize: () => string;
    restore: (snapshot: string) => void;
    onChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
    limit?: number;
}
export type History = ReturnType<typeof createHistory>;

// Undo/redo over string snapshots: call commit() after each real mutation.
export function createHistory({ serialize, restore, onChange = () => {}, limit = 100 }: HistoryOptions) {
    const undoStack: string[] = [];
    const redoStack: string[] = [];
    let current = serialize();
    const notify = () => onChange({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 });

    function step(from: string[], to: string[]) {
        const next = from.pop();
        if (next === undefined) return;
        to.push(current);
        current = next;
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
        // Makes what changed since the last step a part of that step.
        amend() {
            current = serialize();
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
