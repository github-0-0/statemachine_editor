// Detail cards for motors, followers, TalonFX settings, sensors, decisions and requests.
import * as store from "../core/store.js";
import { changed } from "../core/changes.js";
import { TALON_FX_CONFIG_SCHEMA, changeConfig } from "../core/talonfx-config.js";
import { maxPort, nextPort } from "../core/devices.js";
import { UNIT_BASES } from "../preview/pose.js";
import { element, field, textInput, numberInput, select, checkbox, button, ignoreHeldKeys, named } from "../ui/controls.js";
import { clearError } from "../ui/banner.js";
import { keyed, on } from "../ui/redraw.js";

const openGroups = new Set(); // stays open across re-renders
let copiedConfig = null;
let selectedId = null;

// The subsystem, sensor, decision or request being edited. Falls back to the first one, hardware before the others.
export function selectedHardware() {
    const entities = [...store.list("subsystem", "sensor"), ...store.list("decision", "request")];
    return entities.find((entity) => entity.id === selectedId) ?? entities[0];
}

export function selectHardware(id) {
    selectedId = id;
    changed(); // redraws; selecting is not an undo step
}

// The name of a follower, substate or option. `list` is the field of the subsystem or decision that it is in.
export function nameInput(entityId, list, { id, name: value }) {
    const input = textInput(value, (text) => {
        const name = text.toUpperCase();
        if (!name) return "A name cannot be empty.";
        if (store.get(entityId)?.[list]?.some((item) => item.id !== id && item.name === name)) {
            return `"${name}" already exists.`;
        }
        store.editItem(entityId, list, id, (item) => ({ ...item, name }));
    });
    input.classList.add("hw-name-input");
    return named(`Name of ${value}`, input);
}

export function buttonRow(...buttons) {
    const row = element("div", "", "hw-buttons");
    row.append(...buttons);
    return row;
}

// A boxed follower, substate or option: a header line, then one line per field.
export function editorRow(header, fields = []) {
    const box = element("div", "", "substate-editor-row");
    const top = element("div", "", "leftright");
    top.append(...header);
    box.append(top, ...fields);
    return box;
}

// Keeps a link to something deleted, or to a sensor that does not fit, visible in its dropdown.
export function withLinked(options, value, kind) {
    if (!value || options.some(([id]) => id === value)) return options;
    const entity = store.get(value);
    return [...options, [value, entity?.kind === kind ? `⚠ ${entity.name} does not fit` : `⚠ Deleted ${kind}`]];
}

function followerRows(subsystem) {
    const rows = (subsystem.followers ?? []).map((follower) => {
        const edit = (changes) => store.editItem(subsystem.id, "followers", follower.id, (f) => ({ ...f, ...changes }));
        return keyed(follower.id, editorRow([
            nameInput(subsystem.id, "followers", follower),
            named(`Delete ${follower.name}`, button("×", "Delete follower",
                () => store.editItem(subsystem.id, "followers", follower.id, () => null))),
        ], [
            keyed("port", field("CAN ID", numberInput(follower.port, { min: 0, max: maxPort(), integer: true }, (port) => edit({ port })))),
            keyed("canBus", field("Bus", textInput(follower.canBus, (canBus) => edit({ canBus })))),
            field("Direction", select([["Aligned", "Aligned"], ["Opposed", "Opposed"]], follower.motorAlignment,
                (motorAlignment) => edit({ motorAlignment }))),
        ]));
    });
    const add = button("+ Add follower", "Add a follower TalonFX", () => {
        store.edit(subsystem.id, ({ name, canBus, followers: current }) => {
            const followers = current ?? [];
            const bus = canBus || "rio";
            return { followers: [...followers, {
                id: crypto.randomUUID(), name: store.freeName(`${name} FOLLOWER`, followers.map((f) => f.name)),
                port: nextPort(bus, false), canBus: bus, motorAlignment: "Aligned",
                inheritLeaderConfig: true, configOverrides: {},
            }] };
        });
        clearError();
    });
    return [...rows, buttonRow(ignoreHeldKeys(add))];
}

function configGroups(subsystem) {
    const config = subsystem.config ?? {};
    const set = (changes) => store.edit(subsystem.id, (current) => changeConfig(current.config, { ...current.config, ...changes }));
    const reset = (keys) => set(Object.fromEntries(keys.map((key) => [key, undefined])));

    return Object.entries(TALON_FX_CONFIG_SCHEMA).map(([group, fields]) => {
        const groupId = `${subsystem.id}.${group}`;
        const details = element("details");
        details.open = openGroups.has(groupId);
        on(details, "toggle", ({ currentTarget }) => openGroups[currentTarget.open ? "add" : "delete"](groupId));
        details.append(element("summary", group));
        for (const [name, fallback, allowed] of fields) {
            const key = `${group}.${name}`;
            const value = config[key] ?? fallback;
            const save = (next) => set({ [key]: next });
            const control = Array.isArray(allowed)
                ? select(allowed.map((o) => [o, o]), value, save)
                : numberInput(value, allowed, save);
            const row = field(name, named(`${group} ${name}`, control));
            row.append(named(`Reset ${group} ${name}`, button("↺", `Reset ${name}`, () => reset([key]))));
            details.append(row);
        }
        details.append(buttonRow(named(`Reset group ${group}`,
            button("Reset group", `Reset ${group}`, () => reset(fields.map(([n]) => `${group}.${n}`))))));
        return details;
    });
}

export function motorCard(subsystem) {
    const card = element("div", "", "subsystem glass no-active");
    const set = (changes) => store.edit(subsystem.id, () => changes);
    card.append(
        element("h3", `${subsystem.name} motors`),
        keyed("port", field("Leader CAN ID", numberInput(subsystem.port, { min: 0, max: maxPort(), integer: true }, (port) => set({ port })))),
        field("Leader CAN bus", textInput(subsystem.canBus ?? "rio", (canBus) => set({ canBus }))),
        field("Unit basis", select(UNIT_BASES.map((u) => [u, u]), subsystem.unitBasis ?? "rot",
            (unitBasis) => set({ unitBasis }))),
        ...followerRows(subsystem),
    );
    return card;
}

export function configCard(subsystem) {
    const card = element("div", "", "subsystem glass no-active");
    const paste = button("Paste config", "Replace this config with the copied one",
        () => store.edit(subsystem.id, ({ config }) => changeConfig(config, copiedConfig)));
    paste.disabled = !copiedConfig;
    card.append(
        element("h3", "TalonFX settings"),
        ...configGroups(subsystem),
        buttonRow(button("Copy config", "Copy these TalonFX settings", () => store.edit(subsystem.id, ({ config }) => {
            copiedConfig = { ...config };
            return {}; // redraws, which turns on "Paste config"
        })), paste),
    );
    return card;
}

export function sensorCard(sensor) {
    const card = element("div", "", "sensor-block glass no-active");
    const set = (changes) => store.edit(sensor.id, () => changes);
    card.append(element("h3", sensor.name));
    const isDio = sensor.deviceType === "DIO_DIGITAL_INPUT";
    if (sensor.deviceType === "VISION") {
        card.append(element("p", "Cameras have no settings yet.", "inspector-hint"));
        return card;
    }
    card.append(keyed("port", field(isDio ? "DIO port" : "CAN ID", numberInput(sensor.port,
        { min: 0, max: maxPort(sensor.deviceType), integer: true }, (port) => set({ port })))));
    if (isDio) {
        card.append(field("Inverted", checkbox(sensor.inverted, (inverted) => set({ inverted }))));
    } else {
        card.append(field("CAN bus", textInput(sensor.canBus ?? "rio", (canBus) => set({ canBus }))));
    }
    return card;
}

// The editor of a decision or request, which robot code sets.
function inputCard(entity, ...content) {
    const card = element("div", "", "input-block glass no-active");
    const users = store.list("trigger").filter(({ params }) => params?.[`${entity.kind}Id`] === entity.id).map(({ name }) => name);
    card.append(
        element("h3", entity.name),
        element("p", "Robot code sets this, from a button or the auto routine.", "inspector-hint"),
        ...content,
        element("p", users.length ? `Used by: ${users.join(", ")}` : "No trigger uses this yet.", "inspector-hint"),
    );
    return card;
}

export function decisionCard(decision) {
    const options = decision.options ?? [];
    const rows = options.map((option) => keyed(option.id, editorRow([
        nameInput(decision.id, "options", option),
        named(`Delete ${option.name}`, button("×", "Delete option", () => store.editItem(decision.id, "options", option.id, () => null))),
    ])));
    const add = button("+ Add option", "Add an option", () => {
        store.edit(decision.id, ({ options: current = [] }) => ({ options: [...current, {
            id: crypto.randomUUID(), name: store.freeName("OPTION", current.map((o) => o.name)),
        }] }));
        clearError();
    });
    const starting = withLinked([["", "None"], ...options.map(({ id, name }) => [id, name])], decision.defaultOptionId, "option");
    return inputCard(decision, ...rows, buttonRow(ignoreHeldKeys(add)), keyed("defaultOptionId", field("Starting option", select(starting, decision.defaultOptionId,
        (id) => store.edit(decision.id, () => ({ defaultOptionId: id || undefined }))))));
}

export function requestCard(request) {
    return inputCard(request,
        field("Remember early press", checkbox(request.remember, (remember) => store.edit(request.id, () => ({ remember })))),
        element("p", "On: a press in a state that waits for it is kept until the other conditions are true. Changing a decision clears it. "
            + "Off: a press counts only if they are true at that moment.", "inspector-hint"),
    );
}
