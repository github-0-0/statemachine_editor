// Converts projects from older versions of the editor.
import { MAIN_MACHINE } from "./machines.js";
import { nameOrNext } from "./store.js";

// Up to format 3, a project was a single state machine. It becomes the machine MAIN.
export function addMainMachine({ items, notBlocks, ...others }) {
    let { id } = MAIN_MACHINE;
    while (items.some((item) => item.id === id)) id += "-2";
    const inMachine = (object) => ({ ...object, machineId: id });
    return {
        ...others,
        items: [...items.map((item) => (["state", "trigger"].includes(item.kind) ? inMachine(item) : item)), { ...MAIN_MACHINE, id }],
        notBlocks: notBlocks.map(inMachine),
    };
}

// The kinds of older formats. Now a decision is a trigger, like `SmDecision` in the robot library.
//  - Format 2 had decisions with options, and requests. A trigger waited for one option, or for a request.
//  - Formats 3 and 4 had decisions without options. A trigger waited for one decision.
export const OLD_KINDS = ["decision", "request"];
const OLD_TEMPLATES = ["decision_is", "requested", "decision"];

// What a trigger could wait for: each option, each decision without options, and each request.
function choicesIn(items) {
    return items.filter(({ kind }) => OLD_KINDS.includes(kind)).flatMap(({ id, name, options }) =>
        (options?.length ? options.map((option) => ({ id: option.id, name: `${name} ${option.name}` })) : { id, name }));
}

// Each trigger that waited for a decision becomes that decision, and keeps its own name. A decision that no trigger waited
// for becomes a trigger that is not on the board. The project must have its state machines already.
export function convertDecisions({ items, ...others }) {
    const decision = { source: "template", templateId: "decision", params: {} };
    const { id: machineId } = items.find(({ kind }) => kind === "machine") ?? {};
    const waitedFor = new Set(items.filter(({ templateId }) => OLD_TEMPLATES.includes(templateId))
        .flatMap(({ params }) => [params?.decisionId, params?.optionId, params?.requestId]));
    const names = items.filter((item) => item.kind === "trigger" && item.machineId === machineId).map(({ name }) => name);
    const unused = choicesIn(items).filter(({ id }) => !waitedFor.has(id)).map(({ id, name: wanted }) => {
        const name = nameOrNext(wanted, names);
        names.push(name);
        return { id, kind: "trigger", name, machineId, ...decision };
    });
    const kept = items.filter(({ kind }) => !OLD_KINDS.includes(kind));
    return { ...others, items: [...kept.map((item) => (OLD_TEMPLATES.includes(item.templateId) ? { ...item, ...decision } : item)), ...unused] };
}
