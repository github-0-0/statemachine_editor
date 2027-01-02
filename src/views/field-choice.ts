// Which field the Paths tab shows, and the user's own fields. The project has the chosen field as a setting of its swerve
// drive, because the Java export needs its size. The pictures of the user's own fields are kept in this browser.
import { databaseStore } from "../core/database.ts";
import { fieldFromFile, fieldWidth, sizeProblem, type FieldScale } from "../core/fields.ts";
import { drives } from "../core/path-substates.ts";
import { SEASON_FIELDS, seasonOf, type SeasonField } from "../core/season-fields.ts";
import { readSetting, writeSetting } from "../core/storage.ts";
import * as store from "../core/store.ts";
import type { SwerveSubsystem } from "../core/swerve.ts";
import type { ChosenField, OwnField } from "../core/types.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import { button, element, field, ignoreHeldKeys, numberInput, select, textInput } from "../ui/controls.ts";
import { confirmAction } from "../ui/modal.ts";
import { keyed, redraw } from "../ui/redraw.ts";
import { showFieldBackground, showFieldPicture } from "./field-view.ts";

interface CustomField extends FieldScale {
    readonly id: string;
    readonly name: string;
    readonly picture: Blob;
}
// The drawings of PathPlanner. Each address is written out, because the build looks for them.
const SEASON_PICTURES: Readonly<Record<number, string>> = {
    2023: new URL("../../vendor/pathplanner/field23.png", import.meta.url).href,
    2024: new URL("../../vendor/pathplanner/field24.png", import.meta.url).href,
    2025: new URL("../../vendor/pathplanner/field25.png", import.meta.url).href,
    2026: new URL("../../vendor/pathplanner/field26.png", import.meta.url).href,
};
const YEAR_WITH_MODEL = 2026; // the 3D preview has a model of this field
const NO_PICTURE = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
const CHOSEN = "monophonic_field"; // the ID of the field that was chosen last, for a project without a swerve drive
const BACKGROUND = "monophonic_field_background";
const BACKGROUNDS = [["", "Like the theme"], ["light", "Light"], ["dark", "Dark"]] as const;
const access = databaseStore("monophonic_fields", "fields");

let fields: readonly CustomField[] = [];
let lastChosenId = readSetting(CHOSEN) ?? "";
let background = readSetting(BACKGROUND) ?? "";
const addresses = new Map<string, string>(); // of the pictures, by the ID of their field
let redrawAll = () => {};

/* ---- Which one is chosen ---- */
function chosenId() {
    const [drive] = drives(); // a robot has only one
    if (!drive) return lastChosenId;
    const { field: chosen } = drive.swerve;
    if (!chosen) return SEASON_FIELDS[0].id;
    return "season" in chosen ? SEASON_FIELDS.find(({ year }) => year === chosen.season)!.id : chosen.id;
}

const ownFieldIn = (drive: SwerveSubsystem | undefined): OwnField | null => {
    const chosen = drive?.swerve.field;
    return chosen && !("season" in chosen) ? chosen : null;
};
const chosenField = () => fields.find(({ id }) => id === chosenId());

// What the project keeps of a field. Undefined for the first one, as in a project that never chose.
function forProject(id: string): ChosenField | undefined {
    const custom = fields.find((other) => other.id === id);
    if (custom) return { id, name: custom.name, length: custom.length, width: fieldWidth(custom) };
    const season = SEASON_FIELDS.find((other) => other.id === id);
    return season && season !== SEASON_FIELDS[0] ? { season: season.year } : undefined;
}
export const fieldForNewDrive = () => forProject(lastChosenId);

// The game whose field is shown, or null for one of the user's own.
export function chosenSeason(): SeasonField | null {
    if (chosenField() || ownFieldIn(drives()[0])) return null;
    return SEASON_FIELDS.find(({ id }) => id === chosenId()) ?? SEASON_FIELDS[0];
}

function addressOf({ id, picture }: CustomField) {
    if (!addresses.has(id)) addresses.set(id, URL.createObjectURL(picture));
    return addresses.get(id)!;
}

function shownField(): { readonly scale: FieldScale; readonly picture: string; readonly season: SeasonField | null } {
    const custom = chosenField();
    if (custom) return { scale: custom, picture: addressOf(custom), season: null };
    const elsewhere = ownFieldIn(drives()[0]);
    if (elsewhere) { // its picture is in another browser
        const { length, width } = elsewhere;
        return { scale: { length, margin: 0, pixelsWide: length * 100, pixelsHigh: width * 100 }, picture: NO_PICTURE, season: null };
    }
    const season = chosenSeason()!;
    return { scale: season.scale, picture: SEASON_PICTURES[season.year], season };
}

// The chosen field for the 3D preview. `picture` is null for the one of which there is a 3D model.
export function chosenFieldFor3d() {
    const { scale: { length, margin, pixelsWide, pixelsHigh }, picture, season } = shownField();
    return { scale: { length, margin, pixelsWide, pixelsHigh }, picture: season?.year === YEAR_WITH_MODEL ? null : picture };
}

let shownKey = ""; // of the picture that is shown, so that it is only replaced by another

// Called on each redraw of the tab, because undo and another project can change the field too.
export function showChosenField() {
    const { scale, picture, season } = shownField();
    const key = JSON.stringify([picture, scale]);
    if (key !== shownKey) showFieldPicture(picture, scale, season ? "season-field" : "");
    shownKey = key;
    showFieldBackground(background);
    redraw(byId("fieldChoice"), chosenId(), draw);
}

function choose(id: string) {
    lastChosenId = id;
    writeSetting(CHOSEN, id);
    clearError();
    const [drive] = drives();
    if (drive) store.edit(drive.id, ({ swerve }: SwerveSubsystem) => ({ swerve: { ...swerve, field: forProject(id) } }));
    redrawAll();
}

// For the Simulation tab, where the field of another year can be chosen.
export const chooseSeason = (year: number) => choose(seasonOf(year)!.id);

function chooseBackground(next: string) {
    background = next;
    writeSetting(BACKGROUND, next);
    showFieldBackground(next);
}

// Shows the field even if the browser cannot keep it.
async function keep(next: CustomField) {
    fields = fields.some(({ id }) => id === next.id) ? fields.map((other) => (other.id === next.id ? next : other)) : [...fields, next];
    redrawAll();
    try {
        await access("readwrite", (values) => values.put(next, next.id));
    } catch (error) {
        console.warn("Fields:", error);
        showBanner(`This browser could not store "${next.name}", so it is gone after a reload.`);
    }
}

/* ---- Adding and removing ---- */
async function sizeOfPicture(file: File) {
    const image = new Image();
    image.src = URL.createObjectURL(file);
    try {
        await image.decode();
        return { pixelsWide: image.naturalWidth, pixelsHigh: image.naturalHeight };
    } finally {
        URL.revokeObjectURL(image.src);
    }
}

async function addField(file: File) {
    const picture = await sizeOfPicture(file).catch(() => null);
    if (!picture?.pixelsWide || !picture.pixelsHigh) return showBanner(`"${file.name}" is not a picture that this browser can show.`);
    const { isSizeKnown, ...found } = fieldFromFile(file.name, picture);
    const next = { ...found, id: crypto.randomUUID(), name: store.nameOrNext(found.name, namesOf(fields)), picture: file };
    const isKept = keep(next);
    choose(next.id);
    showBanner(isSizeKnown ? `Added "${next.name}", with the scale in its file name.` : `Added "${next.name}". Now enter how long the field is.`, true);
    await isKept;
}

async function removeField({ id, name }: CustomField) {
    if (!(await confirmAction(`Remove the field "${name}" from this browser? Your paths and points stay.`))) return;
    try {
        await access("readwrite", (values) => values.delete(id));
    } catch (error) {
        return showBanner(`"${name}" could not be removed. ${(error as Error).message}`);
    }
    fields = fields.filter((other) => other.id !== id);
    choose("");
    URL.revokeObjectURL(addresses.get(id) ?? "");
    addresses.delete(id);
}

/* ---- Drawing ---- */
const namesOf = (list: readonly CustomField[]) => [...SEASON_FIELDS.map(({ name }) => name), ...list.map(({ name }) => name)];
const shorten = (value: number) => Math.round(value * 1000) / 1000;
const sizeText = ({ length, width }: Pick<OwnField, "length" | "width">) => `${shorten(length)} m by ${shorten(width)} m`;

// The size of an own field was changed while another project was open, or the change was undone in this one.
function outdatedSize(custom: CustomField) {
    const inProject = ownFieldIn(drives()[0]);
    const size = { length: custom.length, width: fieldWidth(custom) };
    if (!inProject || sizeText(inProject) === sizeText(size)) return [];
    return [
        element("span", `This project exports it as ${sizeText(inProject)}`),
        ignoreHeldKeys(button("Use its size here", `Change it to ${sizeText(size)} in this project`, () => choose(custom.id))),
    ];
}

function settings(custom: CustomField) {
    // Returns the reason if the change is refused. Asks for the field again, because it can have changed since this was drawn.
    const change = (changes: Partial<CustomField>) => {
        const current = fields.find(({ id }) => id === custom.id);
        const next = current && { ...current, ...changes };
        const problem = next && sizeProblem(next);
        if (problem) return problem;
        if (!next) return;
        keep(next);
        choose(next.id); // the project has its name and size too
    };
    const rename = (name: string) => {
        if (!name) return "A name cannot be empty.";
        if (namesOf(fields.filter(({ id }) => id !== custom.id)).includes(name)) return `"${name}" already exists.`;
        return change({ name });
    };
    return [
        keyed("name", field("Name", textInput(custom.name, rename))),
        keyed("length", field("Field length (m)", numberInput(shorten(custom.length), { min: 0, notZero: true }, (length) => change({ length })))),
        keyed("margin", field("Room around it (m)", numberInput(shorten(custom.margin), { min: 0 }, (margin) => change({ margin })))),
        element("span", `${shorten(fieldWidth(custom))} m wide`),
        ...outdatedSize(custom),
        ignoreHeldKeys(button("Remove field", "Remove this field from this browser", () => removeField(custom))),
    ];
}

function draw() {
    const custom = chosenField();
    const elsewhere = custom ? null : ownFieldIn(drives()[0]);
    const options = [
        ...[...SEASON_FIELDS, ...fields].map(({ id, name }) => [id, name] as const),
        ...(elsewhere ? [[elsewhere.id, `${elsewhere.name} (no picture here)`] as const] : []),
    ];
    return [
        keyed("field", field("Field", select(options, custom?.id ?? elsewhere?.id ?? chosenSeason()!.id, choose))),
        keyed("background", field("Background", select(BACKGROUNDS, background, chooseBackground))),
        button("+ Add field", "Add your own field from a picture of it, seen from above", () => byId("fieldPicture").click()),
        ...(custom ? settings(custom) : []),
    ];
}

// `onChange` draws the paths again, on the field that is chosen now.
export async function setupFieldChoice(onChange: () => void) {
    redrawAll = onChange;
    const input = byId<HTMLInputElement>("fieldPicture");
    input.addEventListener("change", () => {
        const [file] = input.files!;
        input.value = ""; // so the same file can be chosen again
        if (file) addField(file);
    });
    redrawAll();
    try {
        const stored = await access("readonly", (values) => values.getAll()) as CustomField[];
        fields = [...stored, ...fields].sort((a, b) => a.name.localeCompare(b.name));
        redrawAll();
    } catch (error) {
        console.warn("Fields:", error); // those of the seasons still work
    }
}
