import * as store from "../core/store.js";
import { startInlineRename } from "../ui/inline-rename.js";
import { renameEntity } from "../views/entity-lists.js";
import { changed } from "../core/changes.js";
import { scale, board, graphObjects, registerGraphObject, cloneTemplate, snap } from "./board.js";
import { SPAWN_JITTER, clamp, getVisibleBoardBox } from "./viewport.js";
import { selection, isAdditiveEvent, makeItemDraggable } from "./selection.js";
import { Arrow, updateArrowsForNode } from "./arrow.js";
import { NotBlock } from "./not-block.js";

export class Node {
    static draftNodeId = null;

    constructor(data, position = null, id = null) {
        this.id = registerGraphObject(this, "node", id);
        this.entityId = data.id;
        this.draft = false;
        this.notSide = null;        // "left" | "right" | null - side the NOT tab is docked on
        this.notTabEl = null;
        this.notPreviewEl = null;
        this.createElement(`${data.type} ${data.type}s glass`);
        if (position) this.moveToBoardPos(position[0], position[1]);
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
    }

    refreshLabel() {
        this.el.querySelector(".node-label").textContent = this.name;
        this.el.style.width = "max-content";
        const naturalWidth = this.el.offsetWidth;
        let gridUnits = Math.ceil(naturalWidth / scale);
        if (gridUnits % 2 !== 0) gridUnits += 1;
        gridUnits = Math.max(2, gridUnits);
        this.el.style.width = `${gridUnits * scale}px`;
        updateArrowsForNode(this.id);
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
        this.el.classList.add(...className.split(/\s+/), "node-load");

        this.el.style.left = "0px";
        this.el.style.top = "0px";

        board.appendChild(this.el);
        this.refreshLabel();

        // Appear in the part of the board that is currently scrolled into view
        const [x, y] = Node.spawnPosition(this.el.offsetWidth, this.el.offsetHeight);
        this.el.style.left = `${x}px`;
        this.el.style.top = `${y}px`;

        setTimeout(() => this.el.classList.remove("node-load"), 300);

        makeItemDraggable(this);

        // Double-click a Trigger node on the board to toggle its NOT tab
        this.el.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            if (this.data.type === "trigger") {
                this.setNot(this.isInverted ? null : "left");
            } else {
                this.rename();
            }
        });

        this.el.addEventListener("pointerup", (e) => {
            e.stopPropagation();

            // A modifier-click only edits the selection; it never starts or finishes an edge
            if (e.button !== 0 || isAdditiveEvent(e)) return;

            if (this.el.dataset.hasMoved === "false") {
                if (Node.draftNodeId !== null) {
                    const otherNode = graphObjects.get(Node.draftNodeId);

                    if (!otherNode) {
                        Node.draftNodeId = null;
                        return;
                    }

                    this.draft = false;
                    otherNode.draft = false;
                    otherNode.el.classList.remove("pulse");
                    Node.draftNodeId = null;

                    if (Node.canConnect(otherNode, this)) {
                        const arrow = new Arrow(otherNode.id, [], this.id);
        changed();
                        arrow.drawArrow();
                    }
                } else {
                    this.el.classList.toggle("pulse");
                    this.draft = !this.draft;
                    Node.draftNodeId = this.id;
                }
            }
        });

        this.el.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            this.remove();
        });
    }

    remove() {
        changed();
        if (Node.draftNodeId === this.id) {
            Node.draftNodeId = null;
        }

        this.el.classList.remove("pulse");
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

/* ============================================================================
   FRC PROPERTY DEFINITIONS & CONTROL MODES (with in, in/s, cm, cm/s, rot, RPM)
   ============================================================================ */
