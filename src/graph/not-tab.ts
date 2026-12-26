// The purple tab of an inverted trigger. It is a child of the trigger's element, so it moves along with it.
import type { Side } from "../core/types.ts";
import { svgElement } from "./board.ts";

// 60x60 box. The inner edge (right side) is notched to match the pointed
// end of a trigger node; the outer corners are bevelled like the triggers.
const TAB_PATH = "M 12 0 H 60 L 30 30 L 60 60 H 12 L 0 48 V 12 Z";

function ensureGloss() {
    if (document.getElementById("notTabGlossDefs")) return;
    const defs = svgElement("svg", {
        id: "notTabGlossDefs",
        width: 0,
        height: 0,
        "aria-hidden": "true"
    });
    defs.style.position = "absolute";
    const gradient = svgElement("linearGradient", {
        id: "notTabGloss",
        x1: 0, y1: 0, x2: 0, y2: 1
    });
    gradient.append(
        svgElement("stop", { offset: "0", "stop-color": "#fff", "stop-opacity": 0.4 }),
        svgElement("stop", { offset: "0.35", "stop-color": "#fff", "stop-opacity": 0.1 }),
        svgElement("stop", { offset: "0.7", "stop-color": "#fff", "stop-opacity": 0 })
    );
    const container = svgElement("defs");
    container.append(gradient);
    defs.append(container);
    document.body.append(defs);
}

// Builds the SVG tab for the given side.
export function createNotTab(side: Side, ghost = false) {
    ensureGloss();
    const mirrored = side === "right";
    const tab = svgElement("svg", {
        class: `not-tab ${side}${ghost ? " ghost" : ""}`,
        viewBox: "0 0 60 60",
        width: 60,
        height: 60
    });

    const group = svgElement("g");
    if (mirrored) group.setAttribute("transform", "translate(60 0) scale(-1 1)");
    group.append(
        svgElement("path", { class: "not-tab-shape", d: TAB_PATH }),
        svgElement("path", {
            class: "not-tab-gloss",
            d: TAB_PATH,
            fill: "url(#notTabGloss)"
        })
    );

    const label = svgElement("text", {
        class: "not-tab-label",
        x: mirrored ? 44 : 16,
        y: 31,
        dy: "0.36em"
    });
    label.textContent = "!";

    if (!ghost) {
        const title = svgElement("title");
        title.textContent = "NOT (!) - right-click to remove";
        tab.append(title);
    }
    tab.append(group, label);
    return tab;
}
