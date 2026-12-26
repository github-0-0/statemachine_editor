// The Subsystems tab: the editor of the selected subsystem, with its motors on the left and its substates on the right.
import { usesOf } from "../core/devices.ts";
import { SUBSTATE_TEMPLATES, defaultParams } from "../core/registry.ts";
import * as store from "../core/store.ts";
import { UNIT_BASES, jointOf } from "../preview/pose.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import {
    addOnEnter, button, buttonRow, element, emptyField, field, ignoreHeldKeys, named, select, textInput,
} from "../ui/controls.ts";
import { keyed, redraw } from "../ui/redraw.ts";
import { goToDevice } from "./go-to.ts";
import { paramFields, withLinked } from "./param-fields.ts";
import { followSubstate, previewPanel, previewedSubstate } from "./preview-view.ts";
import { selectSubsystem, selectedSubsystem } from "./selected-subsystem.ts";

const byId = (id) => document.getElementById(id);

// A boxed follower or substate: a header line, then one line per field.
function editorRow(header, fields = []) {
    const box = element("div", "", "substate-editor-row");
    const top = element("div", "", "leftright");
    top.append(...header);
    box.append(top, ...fields);
    return box;
}

// The row to choose a motor from all motors, and to go to its card.
function motorField(label, motorId, onChange) {
    const options = store.list("motor").map(({ id, name }) => {
        const owners = id === motorId ? [] : usesOf(id).map(({ subsystem }) => subsystem.name);
        return [id, owners.length ? `${name} (used by ${owners.join(", ")})` : name];
    });
    const row = field(label, select(withLinked([["", "Choose…"], ...options], motorId, "motor"), motorId, onChange));
    if (store.get(motorId)) row.append(named(`Edit the motor of ${label}`, button("Edit", "Open this motor on the Hardware tab", () => goToDevice(motorId))));
    return keyed("motorId", row);
}

function followerRow(subsystem, follower, number) {
    const change = (next) => store.editItem(subsystem.id, "followers", follower.id, next);
    const name = `Follower ${number}`;
    return keyed(follower.id, editorRow([
        element("strong", name),
        named(`Delete ${name}`, button("×", "Delete follower", () => change(() => null))),
    ], [
        motorField("Motor", follower.motorId, (motorId) => change((current) => ({ ...current, motorId }))),
        field("Direction", select([["Aligned", "Aligned"], ["Opposed", "Opposed"]], follower.motorAlignment,
            (motorAlignment) => change((current) => ({ ...current, motorAlignment })))),
    ]));
}

function motorsCard(subsystem) {
    const card = element("div", "", "subsystem glass no-active");
    const set = (changes) => store.edit(subsystem.id, () => changes);
    const add = button("+ Add follower", "Add a motor that does the same as the leader", () => {
        store.edit(subsystem.id, ({ followers = [] }) =>
            ({ followers: [...followers, { id: crypto.randomUUID(), motorId: "", motorAlignment: "Aligned" }] }));
        clearError();
    });
    card.append(
        element("h3", `${subsystem.name} motors`),
        ...(store.list("motor").length ? [] : [element("p", "Add your motors on the Hardware tab first.", "inspector-hint")]),
        motorField("Leader", subsystem.motorId, (motorId) => set({ motorId })),
        field("Unit basis", select(UNIT_BASES.map((unit) => [unit, unit]), subsystem.unitBasis ?? "rot", (unitBasis) => set({ unitBasis }))),
        ...(subsystem.followers ?? []).map((follower, i) => followerRow(subsystem, follower, i + 1)),
        buttonRow(ignoreHeldKeys(add)),
    );
    return card;
}

function nameInput(subsystemId, { id, name: value }) {
    const input = textInput(value, (text) => {
        const name = text.toUpperCase();
        if (!name) return "A name cannot be empty.";
        if (store.get(subsystemId)?.substates?.some((item) => item.id !== id && item.name === name)) {
            return `"${name}" already exists.`;
        }
        store.editItem(subsystemId, "substates", id, (item) => ({ ...item, name }));
    });
    input.classList.add("hw-name-input");
    return named(`Name of ${value}`, input);
}

function substateLabel(subsystem, [, label]) {
    const { unit, velocityUnit } = jointOf(subsystem);
    return label.replace("(position)", `(${unit})`).replace("(velocity)", `(${velocityUnit})`);
}

// Switching keeps the ID and name, plus any parameter both templates share.
function withTemplate({ id, name, templateId, params }, nextId) {
    if (nextId === "custom") return { id, name, source: "custom", symbol: "" };
    return {
        id, name, source: "template", templateId: nextId,
        params: defaultParams(SUBSTATE_TEMPLATES[nextId], SUBSTATE_TEMPLATES[templateId], params),
    };
}

function substateCard(subsystem) {
    const substates = subsystem.substates ?? [];
    const templates = [...Object.entries(SUBSTATE_TEMPLATES).map(([key, t]) => [key, t.label]), ["custom", "Custom code"]];

    const card = element("div", "", "subsystem glass no-active");
    card.append(element("h3", `${subsystem.name} substates`));
    for (const substate of substates) {
        const change = (next) => store.editItem(subsystem.id, "substates", substate.id, next);
        const edit = (changes) => change((current) => ({ ...current, ...changes }));
        const isCustom = substate.source === "custom";
        const box = editorRow([
            nameInput(subsystem.id, substate),
            named(`Template of ${substate.name}`, select(templates, isCustom ? "custom" : substate.templateId,
                (id) => change((current) => withTemplate(current, id)))),
            named(`Delete ${substate.name}`, button("×", "Delete substate", () => change(() => null))),
        ], isCustom
            ? [field("Java symbol", textInput(substate.symbol, (symbol) => edit({ symbol })))]
            : paramFields(substate, SUBSTATE_TEMPLATES[substate.templateId], (param) => substateLabel(subsystem, param),
                change));
        keyed(substate.id, box).classList.toggle("previewed", previewedSubstate(subsystem) === substate);
        followSubstate(box, substate);
        card.append(box);
    }
    const add = button("+ Add substate", "Add a substate", () => {
        store.edit(subsystem.id, ({ substates: current = [] }) => ({ substates: [...current, {
            id: crypto.randomUUID(), name: store.freeName("SUBSTATE", current.map((s) => s.name)),
            source: "template", templateId: "talonfx.neutral", params: {},
        }] }));
        clearError();
    });
    card.append(buttonRow(ignoreHeldKeys(add)));
    return card;
}

function column(...cards) {
    const el = element("div", "", "hw-column");
    el.append(...cards);
    return el;
}

function columns(subsystem) {
    if (!subsystem) return [column(element("p", "Add a subsystem to start.", "inspector-hint"))];
    return [column(motorsCard(subsystem)), column(previewPanel(), substateCard(subsystem))];
}

export function renderSubsystem() {
    const subsystem = selectedSubsystem();
    redraw(byId("subsystemPane"), subsystem?.id ?? "", () => columns(subsystem));
}

export function setupSubsystemAdder() {
    byId("subsystemTypeSelect").replaceChildren(new Option("TalonFxSubsystem"));
    const input = byId("subsystemName");
    byId("addSubsystemBtn").addEventListener("click", () => {
        const name = input.value.trim().toUpperCase() || store.freeName("SUBSYSTEM", store.list("subsystem").map((e) => e.name));
        if (store.isNameTaken({ kind: "subsystem", name })) return showBanner(`"${name}" already exists.`);
        // A motor of the same name is probably the one for it.
        const motor = store.list("motor").find((other) => other.name === name && !usesOf(other.id).length);
        selectSubsystem(store.add("subsystem", { classId: "TalonFxSubsystem", name, motorId: motor?.id ?? "" }).id);
        emptyField(input);
        clearError();
    });
    addOnEnter(byId("addSubsystemBtn"), input);
}
