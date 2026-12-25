// Converts files from format 2 and earlier. There, a decision was a choice between options, and a request was a kind of
// its own. Now a decision is on or off, like `Decision` in the robot library. So each option and each request becomes
// a decision, and keeps its ID. The starting option and "Remember early press" have no counterpart and are left out.
import { nameOrNext } from "./store.js";

const optionsOf = (item) => (item.kind === "decision" ? item.options ?? [] : []);

// The decision that a trigger waits for. A link to something deleted stays broken, and a missing choice stays missing.
function newDecisionId({ templateId, params }, items) {
    if (templateId === "requested") return params?.requestId;
    const options = optionsOf(items.find(({ id }) => id === params?.decisionId) ?? {});
    const isOption = options.some(({ id }) => id === params?.optionId);
    return isOption || (options.length && params?.optionId === "") ? params.optionId : params?.decisionId;
}

function convertTrigger(trigger, items) {
    if (!["decision_is", "requested"].includes(trigger.templateId)) return trigger;
    const { decisionId, optionId, requestId, ...others } = trigger.params ?? {};
    return { ...trigger, templateId: "decision", params: { ...others, decisionId: newDecisionId(trigger, items) } };
}

export function convertDecisions(items) {
    const isSplit = (item) => optionsOf(item).length > 0;
    const names = items.filter((item) => item.kind === "decision" && !isSplit(item)).map(({ name }) => name);
    const decision = (id, wanted) => {
        const name = nameOrNext(wanted, names);
        names.push(name);
        return { id, kind: "decision", name };
    };
    return items.flatMap((item) => {
        if (item.kind === "request") return decision(item.id, item.name);
        if (isSplit(item)) return item.options.map((option) => decision(option.id, `${item.name} ${option.name}`));
        const { options, defaultOptionId, remember, ...others } = item;
        return others.kind === "trigger" ? convertTrigger(others, items) : others;
    });
}
