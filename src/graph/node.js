import * as store from "../core/store.js";
import { startInlineRename } from "../ui/inline-rename.js";
import { renameEntity } from "../views/entity-lists.js";
import { changed } from "../core/changes.js";
import { scale, board, graphObjects, registerGraphObject, cloneTemplate, snap } from "./board.js";
import { SPAWN_JITTER, clamp, getVisibleBoardBox } from "./viewport.js";
import { selection, makeItemDraggable } from "./selection.js";
import { Arrow, updateArrowsForNodes } from "./arrow.js";
import { NotBlock } from "./not-block.js";

const isRenaming = ({ el }) => Boolean(el.querySelector(".inline-rename-row"));

export class Node {
    static draftNodeId = null; // the pulsing node, waiting for the other end of an arrow

    static cancelDraft() {
        graphObjects.get(Node.draftNodeId)?.el.classList.remove("pulse");
        Node.draftNodeId = null;
    }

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

        const tab = NotBlock.createTab(this.notSide);
        tab.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            this.setNot(null);
        });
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

    // The node's box on the board, from its remembered size, so arrows can be drawn without a layout.
    get box() {
        const [width, height] = this.size;
        return { left: parseFloat(this.el.style.left), top: parseFloat(this.el.style.top), width, height };
    }

    // Appears in the part of the board that is currently scrolled into view
    spawn() {
        this.refreshLabel();
        this.moveToBoardPos(...Node.spawnPosition(...this.size));
    }

    moveToBoardPos(targetLeft, targetTop) {
        const [x, y] = snap([targetLeft, targetTop]);

        this.el.style.left = `${x}px`;
        this.el.style.top = `${y}px`;
    }

    static canConnect(sourceNode, targetNode) {
        if (sourceNode.id === targetNode.id) return false;
        const srcType = sourceNode.data.type;
        const dstType = targetNode.data.type;

        if (srcType === "state" && dstType === "state") return false;
        return ![...graphObjects.values()].some((object) =>
            object instanceof Arrow &&
            object.startNodeId === sourceNode.id && object.endNodeId === targetNode.id);
    }

    createElement(className) {
        this.el = cloneTemplate("tpl-node").firstElementChild;
        this.el.classList.add(...className.split(/\s+/));

        this.el.style.left = "0px";
        this.el.style.top = "0px";

        board.appendChild(this.el);

        // Without a modifier, a click starts or finishes an edge
        makeItemDraggable(this, () => {
            const source = graphObjects.get(Node.draftNodeId);
            Node.cancelDraft();
            if (!source) {
                Node.draftNodeId = this.id;
                this.el.classList.add("pulse");
            } else if (Node.canConnect(source, this)) {
                const arrow = new Arrow(source.id, [], this.id);
                changed();
                arrow.drawArrow();
            }
        });

        // Double-click a Trigger node on the board to toggle its NOT tab
        this.el.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            if (this.data.type === "trigger") {
                this.setNot(this.isInverted ? null : "left");
            } else {
                this.rename();
            }
        });

        this.el.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            this.remove();
        });
    }

    remove() {
        changed();
        if (Node.draftNodeId === this.id) Node.cancelDraft();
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

    // Near the center of whatever part of the board is scrolled into view, with a
    // little jitter so several spawns in a row do not sit exactly on top of each other.
    static spawnPosition(width = 0, height = 0) {
        const view = getVisibleBoardBox();
        const jitter = () => (Math.random() * 2 - 1) * SPAWN_JITTER;

        const minX = view.left + scale;
        const minY = view.top + scale;
        const maxX = Math.max(minX, view.left + view.width - width - scale);
        const maxY = Math.max(minY, view.top + view.height - height - scale);

        return snap([
            clamp(view.left + (view.width - width) / 2 + jitter(), minX, maxX),
            clamp(view.top + (view.height - height) / 2 + jitter(), minY, maxY)
        ]);
    }
}

// Names change width when their font arrives. This moves nothing in the project, so it is not an edit.
document.fonts.addEventListener("loadingdone", () => Node.refreshLabels());
