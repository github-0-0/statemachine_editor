// Detail cards for motors, followers, TalonFX settings and sensors.
import * as store from "../core/store.js";
import { changed } from "../core/changes.js";
import { TALON_FX_CONFIG_SCHEMA } from "../core/talonfx-config.js";
import { maxPort, nextPort } from "../core/devices.js";
import { element, field, textInput, numberInput, select, checkbox, button } from "../ui/controls.js";

const openGroups = new Set(); // stays open across re-renders
let copiedConfig = null;
let selectedId = null;

// The subsystem or sensor being edited. Falls back to the first one.
export function selectedHardware() {
    const hardware = store.list("subsystem", "sensor");
    return hardware.find((entity) => entity.id === selectedId) ?? hardware[0];
}

export function selectHardware(id) {
    selectedId = id;
    changed(); // redraws; selecting is not an undo step
}

export function nameInput(value, onChange) {
    const input = textInput(value, (name) => onChange(name.toUpperCase() || value));
    input.classList.add("hw-name-input");
    return input;
}

export function buttonRow(...buttons) {
    const row = element("div", "", "hw-buttons");
    row.append(...buttons);
    return row;
}

// A boxed follower or substate: a header line, then one line per field.
export function editorRow(header, fields) {
    const box = element("div", "", "substate-editor-row");
    const top = element("div", "", "leftright");
    top.append(...header);
    box.append(top, ...fields);
    return box;
}

function followerRows(subsystem) {
    const followers = subsystem.followers ?? [];
    const save = (next) => store.update(subsystem.id, { followers: next });
    const rows = followers.map((follower) => {
        const edit = (changes) => save(followers.map((f) => (f.id === follower.id ? { ...f, ...changes } : f)));
        return editorRow([
            nameInput(follower.name, (name) => edit({ name })),
            button("×", "Delete follower", () => save(followers.filter((f) => f.id !== follower.id))),
        ], [
            field("CAN ID", numberInput(follower.port, { min: 0, max: maxPort(), integer: true }, (port) => edit({ port }))),
            field("Bus", textInput(follower.canBus, (canBus) => edit({ canBus }))),
            field("Direction", select([["Aligned", "Aligned"], ["Opposed", "Opposed"]], follower.motorAlignment,
                (motorAlignment) => edit({ motorAlignment }))),
        ]);
    });
    const add = button("+ Add follower", "Add a follower TalonFX", () => {
        const canBus = subsystem.canBus || "rio";
        save([...followers, {
            id: crypto.randomUUID(), name: `${subsystem.name} FOLLOWER ${followers.length + 1}`,
            port: nextPort(canBus, false), canBus, motorAlignment: "Aligned",
            inheritLeaderConfig: true, configOverrides: {},
        }]);
    });
    return [...rows, buttonRow(add)];
}

// Only values that differ from the default are stored, keyed like "Slot0.kP".
function configGroups(subsystem) {
    const config = subsystem.config ?? {};
    const save = (next) => store.update(subsystem.id, { config: next });
    const without = (keys) => Object.fromEntries(Object.entries(config).filter(([key]) => !keys.includes(key)));

    return Object.entries(TALON_FX_CONFIG_SCHEMA).map(([group, fields]) => {
        const groupId = `${subsystem.id}.${group}`;
        const details = element("details");
        details.open = openGroups.has(groupId);
        details.addEventListener("toggle", () => openGroups[details.open ? "add" : "delete"](groupId));
        details.append(element("summary", group));
        for (const [name, fallback, allowed] of fields) {
            const key = `${group}.${name}`;
            const value = config[key] ?? fallback;
            const set = (next) => save({ ...config, [key]: next });
            const control = Array.isArray(allowed)
                ? select(allowed.map((o) => [o, o]), value, set)
                : numberInput(value, allowed, (next) => (next === value ? store.update(subsystem.id, {}) : set(next)));
            const row = field(name, control);
            row.append(button("↺", `Reset ${name}`, () => save(without([key]))));
            details.append(row);
        }
        details.append(buttonRow(button("Reset group", `Reset ${group}`, () => save(without(fields.map(([n]) => `${group}.${n}`))))));
        return details;
    });
}

export function motorCard(subsystem) {
    const card = element("div", "", "subsystem glass no-active");
    const set = (changes) => store.update(subsystem.id, changes);
    card.append(
        element("h3", `${subsystem.name} motors`),
        field("Leader CAN ID", numberInput(subsystem.port, { min: 0, max: maxPort(), integer: true }, (port) => set({ port }))),
        field("Leader CAN bus", textInput(subsystem.canBus ?? "rio", (canBus) => set({ canBus }))),
        field("Unit basis", select(["m", "cm", "in", "rot", "rot_rpm", "deg"].map((u) => [u, u]), subsystem.unitBasis ?? "rot",
            (unitBasis) => set({ unitBasis }))),
        ...followerRows(subsystem),
    );
    return card;
}

export function configCard(subsystem) {
    const card = element("div", "", "subsystem glass no-active");
    const set = (changes) => store.update(subsystem.id, changes);
    const paste = button("Paste config", "Replace this config with the copied one", () => set({ config: { ...copiedConfig } }));
    paste.disabled = !copiedConfig;
    card.append(
        element("h3", "TalonFX settings"),
        ...configGroups(subsystem),
        buttonRow(button("Copy config", "Copy these TalonFX settings", () => {
            copiedConfig = { ...subsystem.config };
            set({});
        }), paste),
    );
    return card;
}

export function sensorCard(sensor) {
    const card = element("div", "", "sensor-block glass no-active");
    const set = (changes) => store.update(sensor.id, changes);
    card.append(element("h3", sensor.name));
    const isDio = sensor.deviceType === "DIO_DIGITAL_INPUT";
    if (sensor.deviceType === "VISION") {
        card.append(element("p", "Cameras have no settings yet.", "inspector-hint"));
        return card;
    }
    card.append(field(isDio ? "DIO port" : "CAN ID", numberInput(sensor.port,
        { min: 0, max: maxPort(sensor.deviceType), integer: true }, (port) => set({ port }))));
    if (isDio) {
        card.append(field("Inverted", checkbox(sensor.inverted, (inverted) => set({ inverted }))));
    } else {
        card.append(field("CAN bus", textInput(sensor.canBus ?? "rio", (canBus) => set({ canBus }))));
    }
    return card;
}
