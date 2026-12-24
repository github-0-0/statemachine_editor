import { missingReferences } from "../core/references.js";
import { conflicts, isPort, maxPort, nextPort } from "../core/devices.js";
// Draws the sidebar lists and the hardware view from the store.
import * as store from "../core/store.js";
import { graphObjects } from "../graph/board.js";
import { Node } from "../graph/node.js";
import { startInlineRename } from "../ui/inline-rename.js";
import { showBanner } from "../ui/banner.js";

const byId = (id) => document.getElementById(id);
const nodesOf = (id) => [...graphObjects.values()].filter((o) => o instanceof Node && o.data.id === id);

export function renameEntity(entity, value) {
    const name = value.toUpperCase();
    if (store.isNameTaken(entity.kind, name)) return showBanner(`"${name}" already exists.`);
    store.update(entity.id, { name });
    for (const node of nodesOf(entity.id)) node.refreshLabel();
}

function button(label, title, onClick) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    el.title = title;
    el.addEventListener("click", onClick);
    return el;
}

// CAN ID for CAN sensors, port number for DIO sensors. Motor IDs are in the motor card.
function portField(entity) {
    const label = document.createElement("label");
    label.textContent = entity.deviceType === "DIO_DIGITAL_INPUT" ? "DIO port " : "CAN ID ";
    const input = document.createElement("input");
    Object.assign(input, { type: "number", min: 0, max: maxPort(entity.deviceType), step: 1, value: entity.port });
    input.addEventListener("change", () => {
        const port = Number(input.value);
        if (input.value === "" || !isPort(port, entity.deviceType)) input.value = entity.port;
        else store.update(entity.id, { port });
    });
    label.append(input);
    return label;
}

function row(entity) {
    const el = document.createElement("div");
    const isHardware = entity.kind === "subsystem" || entity.kind === "sensor";
    el.className = isHardware ? "hw-list-item" : `${entity.kind} ${entity.kind}s glass form-card-mb`;
    const name = document.createElement("span");
    name.textContent = entity.name;
    el.append(name);
    const missing = missingReferences(entity, store.get);
    if (missing.length) {
        const warning = document.createElement("span");
        warning.className = "missing-link";
        warning.textContent = "⚠";
        warning.title = `Uses ${missing.join(", ")}`;
        el.append(warning);
    }
    if (entity.kind === "sensor" && entity.deviceType !== "VISION") el.append(portField(entity));
    el.append(
        button("✎", "Rename", () => startInlineRename(name, entity.name, (value) => renameEntity(entity, value))),
        button("×", "Delete", () => {
            for (const node of nodesOf(entity.id)) node.remove();
            store.remove(entity.id);
        }),
    );
    if (!isHardware && !nodesOf(entity.id).length) {
        const add = button("==>", "Add to board", () => {
            new Node(entity);
            store.update(entity.id, {});
        });
        add.classList.add("add-to-board");
        el.append(add);
    }
    return el;
}

export function renderLists() {
    const containers = { state: "statesList", trigger: "triggersList", subsystem: "hwSubsystemsList", sensor: "hwSensorsList" };
    for (const [kind, id] of Object.entries(containers)) byId(id).replaceChildren(...store.list(kind).map(row));
    const problems = conflicts().map((conflict) => `Duplicate ${conflict}`);
    for (const entity of store.list("state", "trigger")) {
        for (const missing of missingReferences(entity, store.get)) problems.push(`${entity.name} uses ${missing}`);
    }
    byId("hwConflictBar").textContent = problems.join(" · ");
    byId("hwConflictBar").classList.toggle("visible", problems.length > 0);
}

export function setupHardwareAdders() {
    byId("hwPresetSelect").replaceChildren(new Option("TalonFxSubsystem"));
    const types = ["DIO_DIGITAL_INPUT", "CANCODER", "PIGEON2", "VISION"];
    byId("hwSensorTypeSelect").replaceChildren(...types.map((type) => new Option(type)));

    function addHardware(kind, inputId, fields) {
        const input = byId(inputId);
        const name = input.value.trim().toUpperCase() || `${kind.toUpperCase()} ${store.list(kind).length + 1}`;
        if (store.isNameTaken(kind, name)) return showBanner(`"${name}" already exists.`);
        const dio = fields.deviceType === "DIO_DIGITAL_INPUT";
        const port = nextPort("rio", dio);
        store.add(kind, { ...fields, name, port });
        input.value = "";
    }
    byId("hwAddSubsystemBtn").addEventListener("click", () =>
        addHardware("subsystem", "hwNewSubsystemName", { classId: "TalonFxSubsystem" }));
    byId("hwAddSensorBtn").addEventListener("click", () =>
        addHardware("sensor", "hwNewSensorName", { deviceType: byId("hwSensorTypeSelect").value }));
}
