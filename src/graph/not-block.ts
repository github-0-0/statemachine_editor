// A purple "!" tile. Dropped next to a trigger, it docks on that side as a tab, and the trigger is inverted.
import * as boards from "../core/boards.ts";
import type { Box, NotBlockData, Side } from "../core/types.ts";
import { GraphObject, board, drawnNodes, placeElement } from "./board.ts";
import { countClick, isDoubleClick } from "./double-click.ts";
import { makeItemDraggable } from "./group-drag.ts";
import type { Node } from "./node.ts";
import { selection } from "./selection.ts";

const SIZE = 60;
const REACH_X = 70;  // how far (px) from a trigger's ends a drop still docks
const REACH_Y = 30;  // how far (px) above/below a trigger a drop still docks

interface DropTarget {
    node: Node;
    side: Side;
}

// The nearest trigger without a NOT whose side the block is touching.
function findDropTarget(block: Box): DropTarget | null {
    const x = block.left + block.width / 2;
    const y = block.top + block.height / 2;
    const targets = drawnNodes().filter(({ kind, isInverted }) => kind === "trigger" && !isInverted).flatMap((node) => {
        const { left, top, width, height } = node.box;
        const [right, bottom] = [left + width, top + height];
        if (x < left - REACH_X || x > right + REACH_X || y < top - REACH_Y || y > bottom + REACH_Y) return [];
        const side: Side = x < left + width / 2 ? "left" : "right";
        return [{ node, side, distance: Math.hypot(x - (side === "left" ? left : right), y - (top + height / 2)) }];
    });
    return targets.sort((a, b) => a.distance - b.distance)[0] ?? null;
}

export class NotBlock extends GraphObject<"not", NotBlockData> {
    preview: DropTarget | null = null; // the drop target that shows where it would dock
    readonly el: HTMLElement;

    constructor(id: string, kind: "not") {
        super(id, kind);
        this.el = document.createElement("div");
        this.el.className = "not-tile";
        this.el.textContent = "!";
        this.el.title = "NOT block - drag onto the side of a trigger";
        board.append(this.el);

        makeItemDraggable(this, () => countClick(this));
        this.el.addEventListener("dblclick", () => { if (isDoubleClick(this)) this.remove(); });
    }

    get box(): Box {
        const [left, top] = this.item.position;
        return { left, top, width: SIZE, height: SIZE };
    }

    draw() {
        placeElement(this.el, this.item.position);
    }

    erase() {
        this.clearPreview();
        selection.delete(this);
        this.el.remove();
    }

    updatePreview() {
        const target = findDropTarget(this.box);
        if (target?.node === this.preview?.node && target?.side === this.preview?.side) return;
        this.clearPreview();
        if (!target) return;
        target.node.showNotPreview(target.side);
        this.preview = target;
        this.el.classList.add("over-target");
    }

    clearPreview() {
        this.el.classList.remove("over-target");
        this.preview?.node.clearNotPreview();
        this.preview = null;
    }

    dropOnTrigger() {
        this.clearPreview();
        const target = findDropTarget(this.box);
        if (!target) return;
        boards.update(target.node.id, { notSide: target.side });
        this.remove();
    }
}
