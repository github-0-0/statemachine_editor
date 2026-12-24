// The one list of problems that the editor shows.
import { conflicts, strayFollowers } from "./devices.js";
import { brokenLinks } from "./references.js";
import * as store from "./store.js";

// Each problem has its `text`, the entity to open for it, and the `path` to the field in that entity's editor:
// the `data-key` of the field, after that of the follower it is in, if any.
export function findProblems() {
    const broken = store.list("state", "trigger", "decision").flatMap((entity) => brokenLinks(entity, store.get)
        .map(({ key, text }) => ({ text: `${entity.kind} ${entity.name} uses ${text}`, entityId: entity.id, path: [key] })));
    return [...conflicts(), ...strayFollowers(), ...broken];
}
