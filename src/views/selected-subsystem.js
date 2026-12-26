// The subsystem that the Subsystems tab shows.
import { changed } from "../core/changes.js";
import * as store from "../core/store.js";

let selectedId = null;

// Falls back to the first one.
export function selectedSubsystem() {
    const subsystems = store.list("subsystem");
    return subsystems.find(({ id }) => id === selectedId) ?? subsystems[0];
}

export function selectSubsystem(id) {
    selectedId = id;
    changed(); // redraws; selecting is not an undo step
}
