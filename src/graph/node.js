import * as boards from "../core/boards.js";
import { DEFAULT_STAYS, isDefaultState } from "../core/default-state.js";
import { GRID } from "../core/grid.js";
import * as store from "../core/store.js";
import { showRefusal } from "../ui/banner.js";
import { renameEntity, startInlineRename } from "../ui/inline-rename.js";
import { GraphObject, board, drawnArrows, drawnNodes, placeElement } from "./board.js";
import { clickNode, isDoubleClick, setupHandle, takeBackClicks } from "./connect.js";
import { removeFromBoard } from "./edit-board.js";
import { makeItemDraggable } from "./group-drag.js";
import { createNotTab } from "./not-tab.js";
import { selection } from "./selection.js";
import { cancelConnecting, waitingNode } from "./waiting.js";

const isRenaming = ({ el }) => Boolean(el.querySelector(".inline-rename-row"));

export class Node extends GraphObject {
    constructor(id, kind) {
        super(id, kind);
        this.size = [0, 0]; // of the element, for drawing arrows without a layout
        this.shownName = null;
        this.notTabEl = null; // the tab, and the side it is on
        this.shownSide = null;
        this.notPreviewEl = null;

        this.el = document.getElementById("tpl-node").content.firstElementChild.cloneNode(true);
        this.el.classList.add(kind, `${kind}s`, "glass");
        this.handle = this.el.querySelector(".connect-handle");
        board.append(this.el);

        setupHandle(this);
        makeItemDraggable(this, (e) => clickNode(this, e));
        this.el.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            if (!isDoubleClick(this)) return;
            takeBackClicks();
            if (kind === "trigger") this.setNot(this.isInverted ? null : "left");
            else this.rename();
        });
        this.el.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            removeFromBoard([this]);
        });
    }

    get entityId() {
        return this.item.itemId;
    }

    get data() {
        return store.get(this.entityId);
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

    get box() {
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
        this.notTabEl = this.notSide && this.createTab(this.notSide);
        this.shownSide = this.notSide;
    }

    erase() {
        if (waitingNode() === this) cancelConnecting();
        selection.delete(this);
        this.el.remove();
    }

    // Docks a NOT tab on the given side of a trigger, or removes it when side is null.
    setNot(side) {
        if (this.kind === "trigger") boards.update(this.id, { notSide: side });
    }

    // The node handles a double-click on its tab, which toggles NOT like one on the node itself.
    createTab(side) {
        const tab = createNotTab(side);
        tab.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.setNot(null);
        });
        this.el.append(tab);
        return tab;
    }

    showNotPreview(side) {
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
        const label = this.el.querySelector(".node-label");
        startInlineRename(label, this.name, (value) => renameEntity(this.data, value));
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
            node.el.querySelector(".node-label").textContent = node.name;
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
    static nameHandles() {
        const copies = Map.groupBy(drawnNodes(), ({ data }) => data);
        for (const [{ kind, name }, nodes] of copies) {
            nodes.forEach(({ handle }, index) => {
                const number = nodes.length > 1 ? `, copy ${index + 1} of ${nodes.length}` : "";
                handle.setAttribute("aria-label", `Connect ${kind} ${name}${number}`);
            });
        }
    }
}

// Names change width when their font arrives. This moves nothing in the project, so it is not an edit.
document.fonts.addEventListener("loadingdone", () => Node.refreshLabels());
