import * as store from "../core/store.js";
import { DEFAULT_STAYS, isDefaultState } from "../core/default-state.js";
import { showRefusal } from "../ui/banner.js";
import { startInlineRename } from "../ui/inline-rename.js";
import { renameEntity } from "../views/entity-lists.js";
import { changed } from "../core/changes.js";
import { scale, board, graphObjects, registerGraphObject, cloneTemplate, snap } from "./board.js";
import { findPlace } from "./placement.js";
import { scrollIntoView } from "./viewport.js";
import { selection, makeItemDraggable } from "./selection.js";
import { Arrow, updateArrowsForNodes } from "./arrow.js";
import { NotBlock } from "./not-block.js";
import { cancelConnecting, clickNode, isDoubleClick, setupHandle, takeBackClicks, waitingNode } from "./connect.js";

const isRenaming = ({ el }) => Boolean(el.querySelector(".inline-rename-row"));

// The places of an entity on the board: at most one for a state, any number for a trigger.
export const nodesOf = (entityId) => [...graphObjects.values()].filter((o) => o instanceof Node && o.entityId === entityId);

// Removes what the user chose, except for the default state.
export function removeFromBoard(objects) {
    const left = objects.filter((object) => !(object instanceof Node && isDefaultState(object.data)));
    if (objects.length && !left.length) showRefusal(DEFAULT_STAYS);
    for (const object of left) object.remove();
}

export class Node {
    // With a position, the caller must measure the node, together with any others it adds.
    constructor(data, position = null, id = null) {
        this.entityId = data.id;
        // Checked before registering: a node without an entity would break every save.
        if (!this.data) throw new Error(`No entity: ${data.id}`);
        this.id = registerGraphObject(this, "node", id);
        this.notSide = null;        // "left" | "right" | null - side the NOT tab is docked on
        this.notTabEl = null;
        this.notPreviewEl = null;
        this.size = [0, 0];
        this.createElement(`${data.type} ${data.type}s glass`);
        if (position) this.moveToBoardPos(position[0], position[1]);
        else this.spawn();
    }

    get name() {
        return this.data.name;
    }

    get isInverted() {
        return this.data.type === "trigger" && this.notSide !== null;
    }

    // Docks a NOT tab on the given side, or removes it when side is null.
    setNot(side) {
        changed();
        if (this.data.type !== "trigger") return;
        this.clearNotPreview();
        if (this.notTabEl) {
            this.notTabEl.remove();
            this.notTabEl = null;
        }
        this.notSide = side || null;
        if (!this.notSide) return;

        // The node handles a double-click on its tab, which toggles NOT like one on the node itself.
        const tab = NotBlock.createTab(this.notSide);
        tab.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.setNot(null);
        });
        this.notTabEl = tab;
        this.el.append(tab);
    }

    showNotPreview(side) {
        this.clearNotPreview();
        this.notPreviewEl = NotBlock.createTab(side, true);
        this.el.append(this.notPreviewEl);
    }

    clearNotPreview() {
        if (this.notPreviewEl) {
            this.notPreviewEl.remove();
            this.notPreviewEl = null;
        }
    }

    get data() {
        return store.get(this.entityId);
    }

    rename() {
        if (isDefaultState(this.data)) return showRefusal(DEFAULT_STAYS);
        const label = this.el.querySelector(".node-label");
        startInlineRename(label, this.name, (value) => {
            renameEntity(this.data, value);
        });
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
    static refreshLabels(nodes = [...graphObjects.values()].filter((object) => object instanceof Node)) {
        nodes = nodes.filter((node) => !isRenaming(node)); // the rename field would be measured too
        for (const { el, name } of nodes) {
            el.querySelector(".node-label").textContent = name;
            el.style.width = "max-content";
        }
        const sizes = nodes.map(({ el }) => [el.offsetWidth, el.offsetHeight]);
        nodes.forEach((node, index) => {
            const [naturalWidth, height] = sizes[index];
            let gridUnits = Math.ceil(naturalWidth / scale);
            if (gridUnits % 2 !== 0) gridUnits += 1;
            gridUnits = Math.max(2, gridUnits);
            node.size = [gridUnits * scale, height];
            node.el.style.width = `${node.size[0]}px`;
        });
        updateArrowsForNodes(new Set(nodes.map(({ id }) => id)));
    }

    // Copies of a trigger get a number, which changes when one is added or removed.
    static nameHandles() {
        const copies = new Map();
        for (const object of graphObjects.values()) {
            if (object instanceof Node) copies.set(object.data, [...(copies.get(object.data) ?? []), object]);
        }
        for (const [{ kind, name }, nodes] of copies) {
            nodes.forEach(({ handle }, index) => {
                const number = nodes.length > 1 ? `, copy ${index + 1} of ${nodes.length}` : "";
                handle.setAttribute("aria-label", `Connect ${kind} ${name}${number}`);
            });
        }
    }

    // The node's box on the board, from its remembered size, so arrows can be drawn without a layout.
    get box() {
        const [width, height] = this.size;
        return { left: parseFloat(this.el.style.left), top: parseFloat(this.el.style.top), width, height };
    }

    // Appears in a free place, in the part of the board that is in view if there is one
    spawn() {
        this.refreshLabel();
        this.moveToBoardPos(...findPlace(this.data.type, this.size, this.el));
        scrollIntoView(this.el);
    }

    moveToBoardPos(targetLeft, targetTop) {
        const [x, y] = snap([targetLeft, targetTop]);

        this.el.style.left = `${x}px`;
        this.el.style.top = `${y}px`;
    }

    createElement(className) {
        this.el = cloneTemplate("tpl-node").firstElementChild;
        this.el.classList.add(...className.split(/\s+/));

        this.el.style.left = "0px";
        this.el.style.top = "0px";

        board.appendChild(this.el);

        this.handle = this.el.querySelector(".connect-handle");
        setupHandle(this);
        makeItemDraggable(this, (e) => clickNode(this, e));

        // Double-click a Trigger node on the board to toggle its NOT tab
        this.el.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            if (!isDoubleClick(this)) return;
            takeBackClicks();
            if (this.data.type === "trigger") {
                this.setNot(this.isInverted ? null : "left");
            } else {
                this.rename();
            }
        });

        this.el.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            removeFromBoard([this]);
        });
    }

    remove() {
        changed();
        if (waitingNode() === this) cancelConnecting();
        selection.delete(this);

        for (const object of [...graphObjects.values()]) {
            if (
                object instanceof Arrow &&
                (object.startNodeId === this.id || object.endNodeId === this.id)
            ) {
                object.remove();
            }
        }

        this.el.remove();
        graphObjects.delete(this.id);

    }
}

// Names change width when their font arrives. This moves nothing in the project, so it is not an edit.
document.fonts.addEventListener("loadingdone", () => Node.refreshLabels());
