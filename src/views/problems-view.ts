// The Problems tab: what is wrong or missing, with the number in the tab itself. A click in the list goes to the place where
// it can be fixed.
import type { Finding } from "../core/types.ts";
import { byId } from "../ui/by-id.ts";
import { button, element } from "../ui/controls.ts";
import { keyed, redraw } from "../ui/redraw.ts";
import { goTo, type Sides } from "./go-to.ts";
import { allIssues, markNodes } from "./issues.ts";

export function issueSection(title: string, meaning: string, className: string, list: readonly Finding[], sides: Sides) {
    if (!list.length) return [];
    const el = keyed(title, element("section", "", className));
    const items = list.map((issue) => {
        const item = element("div");
        item.append(button(issue.text, "Go there", () => goTo(issue, sides)));
        return keyed([issue.entityId, issue.nodeId, ...issue.path].join(" "), item);
    });
    el.append(element("h2", title), element("p", meaning), ...items);
    return [el];
}

export function renderProblems(sides: Sides) {
    markNodes();
    const issues = allIssues();
    const [problems, unfinished] = [true, false].map((isProblem) => issues.filter((issue) => issue.isProblem === isProblem));

    redraw(byId("problemsList"), "", () => (issues.length ? [
        ...issueSection("Problems", "These do not fit together.", "is-problem", problems, sides),
        ...issueSection("To finish", "These are not there yet.", "", unfinished, sides),
    ] : [element("p", "Nothing to fix. Everything that the editor can check is fine.")]));

    const badge = byId("problemsBadge");
    badge.textContent = issues.length ? String(issues.length) : "✓";
    badge.title = `${problems.length} wrong, ${unfinished.length} to finish`;
    badge.classList.toggle("is-problem", problems.length > 0);
    badge.classList.toggle("is-unfinished", !problems.length && unfinished.length > 0);
}
