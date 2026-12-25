// All problems and unfinished things, worked out once for each redraw. The header lists them, and nodes and rows are marked.
// CSS writes the text of the marks, so that the text of a node or row is only its name.
import { isDefaultState } from "../core/default-state.js";
import { findProblems } from "../core/problems.js";
import { boardOf } from "../core/project.js";
import { findUnfinished } from "../core/unfinished.js";
import { graphObjects } from "../graph/board.js";
import { Node } from "../graph/node.js";
import { element } from "../ui/controls.js";

let issues = []; // { text, entityId, nodeId, path, isProblem }
export const allIssues = () => issues;

export function findIssues() {
    issues = [
        ...findProblems().map((problem) => ({ ...problem, isProblem: true })),
        ...findUnfinished(boardOf).map((item) => ({ ...item, isProblem: false })),
    ];
}

// The "!" for a state or trigger that has issues, or null. With a node, only those that are about this place.
export function issueMark(entityId, nodeId = null) {
    const own = issues.filter((issue) => issue.entityId === entityId && (!nodeId || !issue.nodeId || issue.nodeId === nodeId));
    if (!own.length) return null;
    const mark = element("span", "", `issue-mark ${own.some(({ isProblem }) => isProblem) ? "is-problem" : ""}`);
    mark.title = own.map(({ text }) => text).join("\n");
    mark.setAttribute("aria-hidden", "true"); // the list in the header says it
    return mark;
}

// The START label of the default state.
export function startMark() {
    const mark = element("span", "", "start-mark");
    mark.title = "The default state: the state machine starts here";
    return mark;
}

export function markNodes() {
    for (const node of graphObjects.values()) {
        if (!(node instanceof Node)) continue;
        for (const old of node.el.querySelectorAll(".issue-mark, .start-mark")) old.remove();
        node.el.append(...[isDefaultState(node.data) && startMark(), issueMark(node.entityId, node.id)].filter(Boolean));
    }
}
