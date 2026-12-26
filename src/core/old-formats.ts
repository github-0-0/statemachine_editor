// Converts projects from older versions of the editor.
import { MAIN_MACHINE } from "./machines.ts";
import { nameOrNext } from "./store.ts";
import type { Unchecked } from "./types.ts";

// A project in an older format. Of its contents, only the IDs, names and kinds are checked yet.
interface OldProject {
    items: Unchecked[];
    notBlocks: Unchecked[];
    [others: string]: Unchecked;
}

// Up to format 3, a project was a single state machine. It becomes the machine MAIN.
export function addMainMachine({ items, notBlocks, ...others }: OldProject): OldProject {
    let { id } = MAIN_MACHINE;
    while (items.some((item) => item.id === id)) id += "-2";
    const inMachine = (object: object) => ({ ...object, machineId: id });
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
function choicesIn(items: Unchecked[]): { id: string; name: string }[] {
    return items.filter(({ kind }) => OLD_KINDS.includes(kind)).flatMap(({ id, name, options }) =>
        (options?.length ? options.map((option: Unchecked) => ({ id: option.id, name: `${name} ${option.name}` })) : { id, name }));
}

// Each trigger that waited for a decision becomes that decision, and keeps its own name. A decision that no trigger waited
// for becomes a trigger that is not on the board. The project must have its state machines already.
export function convertDecisions({ items, ...others }: OldProject): OldProject {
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

const partOf = (object: object, keys: readonly string[]) => Object.fromEntries(Object.entries(object).filter(([key]) => keys.includes(key)));

// Up to format 5, a motor was only a part of its subsystem, and a follower had the settings of its leader. Now each motor is
// an item of its own, with the name that the subsystem or follower had.
export function separateMotors({ items, ...others }: OldProject): OldProject {
    const ids = new Set<string>(items.flatMap(({ id, followers, substates }) => [id, ...[...followers ?? [], ...substates ?? []].map((item) => item?.id)]));
    const names = items.filter(({ kind }) => kind === "subsystem").map(({ name }) => name);
    const motors: Unchecked[] = [];
    // Returns the ID of the new motor.
    function addMotor(owner: Unchecked, name: string, keys: readonly string[]) {
        let id = `${owner.id}-motor`;
        while (ids.has(id)) id += "-2";
        ids.add(id);
        motors.push({ id, kind: "motor", name, ...partOf(owner, keys) });
        return id;
    }
    function convertFollower(follower: Unchecked) {
        const name = nameOrNext(follower.name, names);
        names.push(name);
        return { id: follower.id, motorId: addMotor(follower, name, ["port", "canBus"]), motorAlignment: follower.motorAlignment };
    }
    function convertSubsystem(subsystem: Unchecked) {
        const { port, canBus, config, ...kept } = subsystem;
        const motorId = addMotor(subsystem, subsystem.name, ["port", "canBus", "config"]);
        return { ...kept, motorId, followers: (subsystem.followers ?? []).map(convertFollower) };
    }
    return { ...others, items: [...items.map((item) => (item.kind === "subsystem" ? convertSubsystem(item) : item)), ...motors] };
}
