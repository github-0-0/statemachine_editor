// All problems and unfinished things, worked out once for each redraw. The Problems tab lists them, and nodes and rows are marked.
// CSS writes the text of the marks, so that the text of a node or row is only its name.
import { boardOf } from "../core/boards.ts";
import { findProblems } from "../core/problems.ts";
import type { Finding } from "../core/types.ts";
import { findUnfinished } from "../core/unfinished.ts";
import { drawnNodes } from "../graph/board.ts";
import { element } from "../ui/controls.ts";

export interface Issue extends Finding {
    readonly isProblem: boolean; // or else it is only unfinished
}
let issues: Issue[] = [];
export const allIssues = () => issues;

export function findIssues() {
    issues = [
        ...findProblems().map((problem) => ({ ...problem, isProblem: true })),
        ...findUnfinished(boardOf).map((item) => ({ ...item, isProblem: false })),
    ];
}

// The "!" for a state or trigger that has issues, or null. With a node, only those that are about this place.
export function issueMark(entityId: string, nodeId: string | null = null) {
    const own = issues.filter((issue) => issue.entityId === entityId && (!nodeId || !issue.nodeId || issue.nodeId === nodeId));
    if (!own.length) return null;
    const mark = element("span", "", `issue-mark ${own.some(({ isProblem }) => isProblem) ? "is-problem" : ""}`);
    mark.title = own.map(({ text }) => text).join("\n");
    mark.setAttribute("aria-hidden", "true"); // the Problems tab says it
    return mark;
}

export function markNodes() {
    for (const node of drawnNodes()) {
        for (const old of node.el.querySelectorAll(".issue-mark")) old.remove();
        const mark = issueMark(node.entityId, node.id);
        if (mark) node.el.append(mark);
    }
}
