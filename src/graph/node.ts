import * as boards from "../core/boards.ts";
import { DEFAULT_STAYS, isDefaultState } from "../core/default-state.ts";
import { GRID } from "../core/grid.ts";
import * as store from "../core/store.ts";
import type { Box, NodeData, Side, Size, State, Trigger } from "../core/types.ts";
import { showRefusal } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import { renameEntity, startInlineRename } from "../ui/inline-rename.ts";
import { GraphObject, board, drawnArrows, drawnNodes, placeElement } from "./board.ts";
import { clickNode, setupKeys } from "./connect.ts";
import { isDoubleClick } from "./double-click.ts";
import { removeFromBoard } from "./edit-board.ts";
import { makeItemDraggable } from "./group-drag.ts";
import { createNotTab } from "./not-tab.ts";
import { selection } from "./selection.ts";
import { cancelConnecting, waitingNode } from "./waiting.ts";

const isRenaming = ({ el }: Node) => Boolean(el.querySelector(".inline-rename-row"));
const labelOf = ({ el }: Node) => el.querySelector<HTMLElement>(".node-label")!;

export class Node extends GraphObject<"state" | "trigger", NodeData> {
    size: Size = [0, 0]; // of the element, for drawing arrows without a layout
    shownName: string | null = null;
    notTabEl: SVGSVGElement | null = null; // the tab, and the side it is on
    shownSide: Side | null = null;
    notPreviewEl: SVGSVGElement | null = null;
    readonly el: HTMLElement;

    constructor(id: string, kind: "state" | "trigger") {
        super(id, kind);
        this.el = byId<HTMLTemplateElement>("tpl-node").content.firstElementChild!.cloneNode(true) as HTMLElement;
        this.el.classList.add(kind, `${kind}s`, "glass");
        board.append(this.el);

        // No focus ring after a press with the pointer, also when a key like Escape follows. It would look like a selection.
        this.el.addEventListener("pointerdown", () => this.el.classList.add("by-pointer"));
        this.el.addEventListener("blur", () => this.el.classList.remove("by-pointer"));
        setupKeys(this);
        makeItemDraggable(this, (e) => clickNode(this, e));
        this.el.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            if (isDoubleClick(this)) removeFromBoard([this]);
        });
    }

    get entityId() {
        return this.item.itemId;
    }

    get data() {
        return store.get(this.entityId) as State | Trigger;
    }

    get name() {
        return this.data.name;
    }

    // The side where the NOT tab is docked: "left", "right" or null
    get notSide() {
        return this.item.notSide;
    }

    get isInverted() {
        return this.notSide !== null;
    }

    get box(): Box {
        const [left, top] = this.item.position;
        const [width, height] = this.size;
        return { left, top, width, height };
    }

    // Everything but the name, which needs measuring: see refreshLabels().
    draw() {
        placeElement(this.el, this.item.position);
        if (this.shownSide === this.notSide) return;
        this.clearNotPreview();
        this.notTabEl?.remove();
        this.notTabEl = this.notSide && createNotTab(this.notSide);
        if (this.notTabEl) this.el.append(this.notTabEl);
        this.shownSide = this.notSide;
    }

    erase() {
        if (waitingNode() === this) cancelConnecting();
        selection.delete(this);
        this.el.remove();
    }

    // Docks a NOT tab on the given side of a trigger, or removes it when side is null.
    setNot(side: Side | null) {
        if (this.kind === "trigger") boards.update(this.id, { notSide: side });
    }

    showNotPreview(side: Side) {
        this.clearNotPreview();
        this.notPreviewEl = createNotTab(side, true);
        this.el.append(this.notPreviewEl);
    }

    clearNotPreview() {
        this.notPreviewEl?.remove();
        this.notPreviewEl = null;
    }

    rename() {
        if (isDefaultState(this.data)) return showRefusal(DEFAULT_STAYS);
        startInlineRename(labelOf(this), this.name, (value) => renameEntity(this.data, value));
        // refreshLabels skips the node until the rename field is gone, which can be after the rename ends.
        new MutationObserver((_, observer) => {
            if (isRenaming(this)) return;
            observer.disconnect();
            if (this.el.isConnected) this.refreshLabel();
        }).observe(this.el, { childList: true });
    }

    refreshLabel() {
        Node.refreshLabels([this]);
    }

    // Writes everything, then reads everything, then writes again, so the browser lays the board out once.
    static refreshLabels(nodes = drawnNodes()) {
        nodes = nodes.filter((node) => !isRenaming(node)); // the rename field would be measured too
        for (const node of nodes) {
            node.shownName = node.name;
            labelOf(node).textContent = node.name;
            node.el.style.width = "max-content";
        }
        const sizes = nodes.map(({ el }) => [el.offsetWidth, el.offsetHeight]);
        nodes.forEach((node, index) => {
            const [naturalWidth, height] = sizes[index];
            const width = Math.max(2, 2 * Math.ceil(naturalWidth / GRID / 2)) * GRID; // even, so that the middle is on the grid
            node.size = [width, height];
            node.el.style.width = `${width}px`;
        });
        for (const arrow of drawnArrows()) arrow.draw();
    }

    // For new nodes, and those whose state or trigger was renamed.
    static refreshChangedLabels() {
        const renamed = drawnNodes().filter((node) => node.shownName !== node.name);
        if (renamed.length) Node.refreshLabels(renamed);
    }

    // Copies of a trigger get a number, which changes when one is added or removed.
    static nameNodes() {
        const copies = Map.groupBy(drawnNodes(), ({ data }) => data);
        for (const [{ kind, name }, nodes] of copies) {
            nodes.forEach(({ el }, index) => {
                const number = nodes.length > 1 ? `, copy ${index + 1} of ${nodes.length}` : "";
                el.setAttribute("aria-label", `Connect ${kind} ${name}${number}`);
            });
        }
    }
}

// Names change width when their font arrives. This moves nothing in the project, so it is not an edit.
document.fonts.addEventListener("loadingdone", () => Node.refreshLabels());
