// A purple "!" tile. Dropped next to a trigger, it docks on that side as a tab, and the trigger is inverted.
// The tab is a child of the trigger's element, so it moves along with it.
import { changed } from "../core/changes.js";
import { scale, board, svg, graphObjects, registerGraphObject, snap } from "./board.js";
import { findPlace } from "./placement.js";
import { scrollIntoView, zoom } from "./viewport.js";
import { selection, makeItemDraggable } from "./selection.js";
import { Arrow } from "./arrow.js";
import { Node } from "./node.js";

export class NotBlock {
    // 60x60 box. The inner edge (right side) is notched to match the pointed
    // end of a trigger node; the outer corners are bevelled like the triggers.
    static TAB_PATH = "M 12 0 H 60 L 30 30 L 60 60 H 12 L 0 48 V 12 Z";
    static REACH_X = 70;  // how far (px) from a trigger's ends a drop still docks
    static REACH_Y = 30;  // how far (px) above/below a trigger a drop still docks

    static spawn() {
        return new NotBlock();
    }

    static ensureGlossDef() {
        if (document.getElementById("notTabGlossDefs")) return;
        const defs = Arrow.createSvgEl("svg", {
            id: "notTabGlossDefs",
            width: 0,
            height: 0,
            "aria-hidden": "true"
        });
        defs.style.position = "absolute";
        const gradient = Arrow.createSvgEl("linearGradient", {
            id: "notTabGloss",
            x1: 0, y1: 0, x2: 0, y2: 1
        });
        gradient.append(
            Arrow.createSvgEl("stop", { offset: "0", "stop-color": "#fff", "stop-opacity": 0.4 }),
            Arrow.createSvgEl("stop", { offset: "0.35", "stop-color": "#fff", "stop-opacity": 0.1 }),
            Arrow.createSvgEl("stop", { offset: "0.7", "stop-color": "#fff", "stop-opacity": 0 })
        );
        const container = Arrow.createSvgEl("defs");
        container.append(gradient);
        defs.append(container);
        document.body.append(defs);
    }

    // Builds the SVG tab for the given side ("left" | "right").
    static createTab(side, ghost = false) {
        NotBlock.ensureGlossDef();
        const mirrored = side === "right";
        const tab = Arrow.createSvgEl("svg", {
            class: `not-tab ${side}${ghost ? " ghost" : ""}`,
            viewBox: "0 0 60 60",
            width: 60,
            height: 60
        });

        const group = Arrow.createSvgEl("g");
        if (mirrored) group.setAttribute("transform", "translate(60 0) scale(-1 1)");
        group.append(
            Arrow.createSvgEl("path", { class: "not-tab-shape", d: NotBlock.TAB_PATH }),
            Arrow.createSvgEl("path", {
                class: "not-tab-gloss",
                d: NotBlock.TAB_PATH,
                fill: "url(#notTabGloss)"
            })
        );

        const label = Arrow.createSvgEl("text", {
            class: "not-tab-label",
            x: mirrored ? 44 : 16,
            y: 31,
            dy: "0.36em"
        });
        label.textContent = "!";

        if (!ghost) {
            const title = Arrow.createSvgEl("title");
            title.textContent = "NOT (!) - double-click or right-click to remove";
            tab.append(title);
        }
        tab.append(group, label);
        return tab;
    }

    // Finds the nearest not-yet-inverted trigger whose side the block is touching.
    static findDropTarget(blockEl) {
        const b = blockEl.getBoundingClientRect();
        const bx = b.left + b.width / 2;
        const by = b.top + b.height / 2;

        let best = null;
        let bestDist = Infinity;
        for (const obj of graphObjects.values()) {
            if (!(obj instanceof Node) || obj.data.type !== "trigger" || obj.isInverted) continue;

            const r = obj.el.getBoundingClientRect();
            // Reach is defined in board px, but the rects above are on screen
            const reachX = NotBlock.REACH_X * zoom;
            const reachY = NotBlock.REACH_Y * zoom;
            if (
                bx < r.left - reachX || bx > r.right + reachX ||
                by < r.top - reachY || by > r.bottom + reachY
            ) continue;

            const side = bx < r.left + r.width / 2 ? "left" : "right";
            const edgeX = side === "left" ? r.left : r.right;
            const dist = Math.hypot(bx - edgeX, by - (r.top + r.height / 2));
            if (dist < bestDist) {
                bestDist = dist;
                best = { node: obj, side };
            }
        }
        return best;
    }

    constructor(position = null, id = null) {
        changed();
        registerGraphObject(this, "not-block", id);
        this.preview = null;

        this.el = document.createElement("div");
        this.el.className = "not-tile";
        this.el.textContent = "!";
        this.el.title = "NOT block - drag onto the side of a trigger. Right-click to delete.";

        const [x, y] = position ? snap(position) : findPlace("not", [60, 60]);
        this.el.style.left = `${x}px`;
        this.el.style.top = `${y}px`;
        board.appendChild(this.el);
        if (!position) scrollIntoView(this.el);

        makeItemDraggable(this);

        this.el.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.remove();
        });
    }

    updatePreview() {
        const hit = NotBlock.findDropTarget(this.el);
        const same = hit && this.preview &&
            hit.node === this.preview.node && hit.side === this.preview.side;
        if (same) return;

        this.clearPreview();
        if (hit) {
            hit.node.showNotPreview(hit.side);
            this.preview = hit;
            this.el.classList.add("over-target");
        }
    }

    clearPreview() {
        this.el.classList.remove("over-target");
        if (this.preview) {
            this.preview.node.clearNotPreview();
            this.preview = null;
        }
    }

    dropOnTrigger() {
        this.clearPreview();
        const hit = NotBlock.findDropTarget(this.el);
        if (hit) {
            hit.node.setNot(hit.side);
            this.remove();
        }
    }

    remove() {
        changed();
        this.clearPreview();
        selection.delete(this);
        this.el.remove();
        graphObjects.delete(this.id);
    }
}
