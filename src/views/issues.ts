// All problems, unfinished things and warnings, worked out once for each redraw. The Problems tab lists them, and nodes and rows are marked.
// CSS writes the text of the marks, so that the text of a node or row is only its name.
import { boardOf } from "../core/boards.ts";
import { cameraWarnings } from "../core/cameras.ts";
import { pathWarnings } from "../core/path-substates.ts";
import { findProblems } from "../core/problems.ts";
import type { Finding } from "../core/types.ts";
import { findUnfinished } from "../core/unfinished.ts";
import { drawnNodes } from "../graph/board.ts";
import { element } from "../ui/controls.ts";
import { findWarnings } from "./motor-warnings.ts";

export interface Issue extends Finding {
    readonly kind: "problem" | "unfinished" | "warning";
}
let issues: Issue[] = [];
export const allIssues = () => issues;

export function findIssues() {
    issues = [
        ...findProblems().map((problem) => ({ ...problem, kind: "problem" as const })),
        ...findUnfinished(boardOf).map((item) => ({ ...item, kind: "unfinished" as const })),
        ...[...findWarnings(), ...pathWarnings(), ...cameraWarnings()].map((warning) => ({ ...warning, kind: "warning" as const })),
    ];
}

// The "!" for something that has issues, or null. With a node, only those that are about this place.
export function issueMark(entityId: string, nodeId: string | null = null) {
    const own = issues.filter((issue) => issue.entityId === entityId && (!nodeId || !issue.nodeId || issue.nodeId === nodeId));
    if (!own.length) return null;
    const worst = (["problem", "unfinished", "warning"] as const).find((kind) => own.some((issue) => issue.kind === kind));
    const mark = element("span", "", `issue-mark is-${worst}`);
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
