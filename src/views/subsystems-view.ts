// The Subsystems tab: the editor of the selected subsystem, with its motors on the left and its substates on the right.
import { usesOf } from "../core/devices.ts";
import { SUBSTATE_TEMPLATES, defaultParams, templatesFor, type Param } from "../core/registry.ts";
import * as store from "../core/store.ts";
import { isSwerve, newSwerve } from "../core/swerve.ts";
import type { CustomCode, Follower, Substate, Subsystem, UnitBasis } from "../core/types.ts";
import { UNIT_BASES, jointOf } from "../preview/pose.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import {
    addOnEnter, button, buttonRow, element, emptyField, field, ignoreHeldKeys, named, numberInput, select, textInput, type SelectOption,
} from "../ui/controls.ts";
import { keyed, redraw } from "../ui/redraw.ts";
import { devicePicture, inMotorColor } from "./device-look.ts";
import { ADD_SUBSTATE, goToDevice } from "./go-to.ts";
import { fieldForNewDrive } from "./field-choice.ts";
import { paramFields, withLinked } from "./param-fields.ts";
import { whereOnField } from "./paths-view.ts";
import { chooseSubstate, chosenSubstate, followSubstate, previewPanel, previewedSubstate } from "./preview-view.ts";
import { selectSubsystem, selectedSubsystem } from "./selected-subsystem.ts";
import { simulationCard } from "./simulation-view.ts";
import { setupTunerFile, swerveCards } from "./swerve-view.ts";


// A boxed follower or substate: a header line, then one line per field.
function editorRow(header: readonly HTMLElement[], fields: readonly HTMLElement[] = []) {
    const box = element("div", "", "substate-editor-row");
    const top = element("div", "", "leftright");
    top.append(...header);
    box.append(top, ...fields);
    return box;
}

// The row to choose a motor from all motors, and to go to its card. It has the color and picture of the motor.
function motorField(label: string, motorId: string | undefined, onChange: (motorId: string) => void) {
    const options = store.list("motor").map(({ id, name }): SelectOption => {
        const owners = id === motorId ? [] : usesOf(id).map(({ subsystem }) => subsystem.name);
        return [id, owners.length ? `${name} (used by ${owners.join(", ")})` : name];
    });
    const row = field(label, select(withLinked([["", "Choose…"], ...options], motorId, "motor"), motorId, onChange));
    const motor = store.getAs("motor", motorId);
    if (motor) {
        row.lastElementChild!.before(devicePicture(motor));
        row.append(named(`Edit the motor of ${label}`, button("Edit", "Open this motor on the Hardware tab", () => goToDevice(motor.id))));
        inMotorColor(motor, row).classList.add("motor-row");
    }
    return keyed("motorId", row);
}

function followerRow(subsystem: Subsystem, follower: Follower, number: number) {
    const change = (next: (current: Follower) => Follower | null) => store.editItem(subsystem.id, "followers", follower.id, next);
    const name = `Follower ${number}`;
    return keyed(follower.id, editorRow([
        element("strong", name),
        named(`Delete ${name}`, button("×", "Delete follower", () => change(() => null))),
    ], [
        motorField("Motor", follower.motorId, (motorId) => change((current) => ({ ...current, motorId }))),
        field("Direction", select([["Aligned", "Aligned"], ["Opposed", "Opposed"]], follower.motorAlignment,
            (motorAlignment) => change((current) => ({ ...current, motorAlignment: motorAlignment as Follower["motorAlignment"] })))),
    ]));
}

function motorsCard(subsystem: Subsystem) {
    const card = element("div", "", "subsystem glass no-active");
    const { unit, velocityUnit } = jointOf(subsystem);
    const set = (changes: Partial<Subsystem>) => store.edit(subsystem.id, () => changes);
    const add = button("+ Add follower", "Add a motor that does the same as the leader", () => {
        store.edit(subsystem.id, ({ followers = [] }: Subsystem): Partial<Subsystem> =>
            ({ followers: [...followers, { id: crypto.randomUUID(), motorId: "", motorAlignment: "Aligned" }] }));
        clearError();
    });
    card.append(
        element("h3", `${subsystem.name} motors`),
        ...(store.list("motor").length ? [] : [element("p", "Add your motors on the Hardware tab first.", "inspector-hint")]),
        motorField("Leader", subsystem.motorId, (motorId) => set({ motorId })),
        keyed("unitBasis", field("Unit basis", select(UNIT_BASES.map((unit) => [unit, unit]), subsystem.unitBasis ?? "rot",
            (unitBasis) => set({ unitBasis: unitBasis as UnitBasis })))),
        keyed("positionTolerance", field(`Position tolerance (${unit})`, numberInput(subsystem.positionTolerance ?? 0, { min: 0 },
            (positionTolerance) => set({ positionTolerance: positionTolerance || undefined })))),
        keyed("velocityTolerance", field(`Velocity tolerance (${velocityUnit})`, numberInput(subsystem.velocityTolerance ?? 0, { min: 0 },
            (velocityTolerance) => set({ velocityTolerance: velocityTolerance || undefined })))),
        ...(subsystem.followers ?? []).map((follower, i) => followerRow(subsystem, follower, i + 1)),
        buttonRow(ignoreHeldKeys(add)),
    );
    return card;
}

function nameInput(subsystemId: string, { id, name: value }: Substate) {
    const input = textInput(value, (text) => {
        const name = text.toUpperCase();
        if (!name) return "A name cannot be empty.";
        if (store.getAs("subsystem", subsystemId)?.substates?.some((item) => item.id !== id && item.name === name)) {
            return `"${name}" already exists.`;
        }
        store.editItem(subsystemId, "substates", id, (item) => ({ ...item, name }));
    });
    input.classList.add("hw-name-input");
    return named(`Name of ${value}`, input);
}

const templateOptions = (subsystem: Subsystem): readonly SelectOption[] => [
    ...Object.entries(templatesFor(subsystem)).map(([key, { label }]) => [key, label] as const), ["custom", "Custom code"],
];

function substateLabel(subsystem: Subsystem, [, label]: Param) {
    const { unit, velocityUnit } = jointOf(subsystem);
    return label.replace("(position)", `(${unit})`).replace("(velocity)", `(${velocityUnit})`);
}

// Switching keeps the ID and name, plus any parameter both templates share.
function withTemplate({ id, name, templateId, params }: Substate, nextId: string): Substate {
    if (nextId === "custom") return { id, name, source: "custom", symbol: "" };
    return {
        id, name, source: "template", templateId: nextId,
        params: defaultParams(SUBSTATE_TEMPLATES[nextId], SUBSTATE_TEMPLATES[templateId!], params),
    };
}

function substateCard(subsystem: Subsystem) {
    const substates = subsystem.substates ?? [];
    const card = element("div", "", "subsystem glass no-active");
    card.append(element("h3", `${subsystem.name} substates`));
    for (const substate of substates) {
        const change = <T extends Substate>(next: (current: T) => Substate | null) =>
            store.editItem(subsystem.id, "substates", substate.id, (current) => next(current as T));
        const edit = (changes: Partial<CustomCode>) => change((current) => ({ ...current, ...changes }) as Substate);
        const box = editorRow([
            nameInput(subsystem.id, substate),
            named(`Template of ${substate.name}`, select(templateOptions(subsystem), substate.source === "custom" ? "custom" : substate.templateId,
                (id) => change((current) => withTemplate(current, id)))),
            named(`Delete ${substate.name}`, button("×", "Delete substate", () => change(() => null))),
        ], substate.source === "custom"
            ? [keyed("symbol", field("Java symbol", textInput(substate.symbol, (symbol) => edit({ symbol }))))]
            : paramFields(substate, SUBSTATE_TEMPLATES[substate.templateId], (param) => substateLabel(subsystem, param),
                change));
        const showOnField = whereOnField(subsystem.id, substate);
        if (showOnField) box.append(buttonRow(named(`Show ${substate.name} on the field`, button("Show on the field", "Open it on the Paths tab", showOnField))));
        keyed(substate.id, box);
        box.classList.toggle("previewed", previewedSubstate(subsystem) === substate);
        followSubstate(box, subsystem.id, substate);
        card.append(box);
    }
    const add = button("+ Add substate", "Add a substate", () => {
        const [[templateId, template]] = Object.entries(templatesFor(subsystem));
        store.edit(subsystem.id, ({ substates: current = [] }: Subsystem): Partial<Subsystem> => ({ substates: [...current, {
            id: crypto.randomUUID(), name: store.freeName("SUBSTATE", current.map((s) => s.name)),
            source: "template", templateId, params: defaultParams(template),
        }] }));
        clearError();
    });
    card.append(keyed(ADD_SUBSTATE, buttonRow(ignoreHeldKeys(add))));
    return card;
}

// Where the other subsystems are in the preview, to see the edited one together with them. Not part of the project.
function othersCard(subsystem: Subsystem) {
    const others = store.list("subsystem").filter((other) => other.id !== subsystem.id && !isSwerve(other) && other.substates?.length);
    if (!others.length) return [];
    const card = keyed("others", element("div", "", "subsystem glass no-active"));
    card.append(
        element("h3", "Other subsystems"),
        element("p", "Choose where they are in the 3D preview. This does not change your project.", "inspector-hint"),
        ...others.map((other) => {
            const options: SelectOption[] = [["", "At rest"], ...other.substates!.map(({ id, name }) => [id, name] as const)];
            return keyed(other.id, field(other.name, select(options, chosenSubstate(other)?.id, (id) => chooseSubstate(other.id, id))));
        }),
    );
    return [card];
}

function column(...cards: HTMLElement[]) {
    const el = element("div", "", "hw-column");
    el.append(...cards);
    return el;
}

function columns(subsystem: Subsystem | undefined) {
    if (!subsystem) return [column(element("p", "Add a subsystem to start.", "inspector-hint"))];
    if (isSwerve(subsystem)) return [column(...swerveCards(subsystem)), column(previewPanel(), substateCard(subsystem))];
    return [column(motorsCard(subsystem), simulationCard(subsystem), ...othersCard(subsystem)), column(previewPanel(), substateCard(subsystem))];
}

export function renderSubsystem() {
    const subsystem = selectedSubsystem();
    redraw(byId("subsystemPane"), subsystem?.id ?? "", () => columns(subsystem));
}

function swerveFields(): Pick<Subsystem, "classId" | "swerve" | "substates"> {
    const templateId = "swerve.drive";
    const drive: Substate = { id: crypto.randomUUID(), name: "DRIVE", source: "template", templateId, params: defaultParams(SUBSTATE_TEMPLATES[templateId]) };
    return { classId: "SwerveDrive", swerve: { ...newSwerve(), field: fieldForNewDrive() }, substates: [drive] };
}

export function setupSubsystemAdder() {
    setupTunerFile();
    const type = byId<HTMLSelectElement>("subsystemTypeSelect");
    type.replaceChildren(new Option("TalonFxSubsystem", "motor"), new Option("Swerve drive", "swerve"));
    const input = byId<HTMLInputElement>("subsystemName");
    byId("addSubsystemBtn").addEventListener("click", () => {
        const isDrive = type.value === "swerve";
        const names = store.list("subsystem").map((e) => e.name);
        const name = input.value.trim().toUpperCase() || (isDrive ? store.nameOrNext("DRIVETRAIN", names) : store.freeName("SUBSYSTEM", names));
        if (store.isNameTaken({ kind: "subsystem", name })) return showBanner(`"${name}" already exists.`);
        // A motor of the same name is probably the one for it.
        const motor = store.list("motor").find((other) => other.name === name && !usesOf(other.id).length);
        selectSubsystem(store.add("subsystem", { name, ...(isDrive ? swerveFields() : { classId: "TalonFxSubsystem", motorId: motor?.id ?? "" }) }).id);
        type.value = "motor"; // a robot has only one drive
        emptyField(input);
        clearError();
    });
    addOnEnter(byId("addSubsystemBtn"), input);
}
