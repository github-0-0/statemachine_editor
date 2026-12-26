// The subsystem that the Subsystems tab shows.
import { changed } from "../core/changes.ts";
import * as store from "../core/store.ts";
import type { Subsystem } from "../core/types.ts";

let selectedId: string | null = null;

// Falls back to the first one. Undefined if there is none.
export function selectedSubsystem(): Subsystem | undefined {
    const subsystems = store.list("subsystem");
    return subsystems.find(({ id }) => id === selectedId) ?? subsystems[0];
}

export function selectSubsystem(id: string) {
    selectedId = id;
    changed(); // redraws; selecting is not an undo step
}
