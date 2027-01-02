// Which field the Paths tab shows, and the user's own fields. They are kept in this browser and are not part of the
// project, because paths and points are in meters and do not depend on the picture.
import { databaseStore } from "../core/database.ts";
import { fieldFromFile, fieldWidth, sizeProblem, type FieldScale } from "../core/fields.ts";
import { SEASON_FIELDS, type SeasonField } from "../core/season-fields.ts";
import { readSetting, writeSetting } from "../core/storage.ts";
import { nameOrNext } from "../core/store.ts";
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
const CHOSEN = "monophonic_field"; // the ID of the chosen field
const BACKGROUND = "monophonic_field_background";
const BACKGROUNDS = [["", "Like the theme"], ["light", "Light"], ["dark", "Dark"]] as const;
const access = databaseStore("monophonic_fields", "fields");

let fields: readonly CustomField[] = [];
let chosenId = readSetting(CHOSEN) ?? "";
let background = readSetting(BACKGROUND) ?? "";
const addresses = new Map<string, string>(); // of the pictures, by the ID of their field
let redrawPaths = () => {};

const chosenField = () => fields.find(({ id }) => id === chosenId);

// The game whose field is shown, or null for one of the user's own.
export const chosenSeason = (): SeasonField | null =>
    (chosenField() ? null : SEASON_FIELDS.find(({ id }) => id === chosenId) ?? SEASON_FIELDS[0]);

function addressOf({ id, picture }: CustomField) {
    if (!addresses.has(id)) addresses.set(id, URL.createObjectURL(picture));
    return addresses.get(id)!;
}

function shownField(): { readonly scale: FieldScale; readonly picture: string; readonly season: SeasonField | null } {
    const custom = chosenField();
    if (custom) return { scale: custom, picture: addressOf(custom), season: null };
    const season = chosenSeason()!;
    return { scale: season.scale, picture: SEASON_PICTURES[season.year], season };
}

// The chosen field for the 3D preview. `picture` is null for the one of which there is a 3D model.
export function chosenFieldFor3d() {
    const { scale: { length, margin, pixelsWide, pixelsHigh }, picture, season } = shownField();
    return { scale: { length, margin, pixelsWide, pixelsHigh }, picture: season?.year === YEAR_WITH_MODEL ? null : picture };
}

function show() {
    const { scale, picture, season } = shownField();
    showFieldPicture(picture, scale, season ? "season-field" : "");
    showFieldBackground(background);
    redraw(byId("fieldChoice"), chosenId, draw);
    redrawPaths();
}

function choose(id: string) {
    chosenId = id;
    writeSetting(CHOSEN, id);
    clearError();
    show();
}

function chooseBackground(next: string) {
    background = next;
    writeSetting(BACKGROUND, next);
    showFieldBackground(next);
}

// Shows the field even if the browser cannot keep it.
async function keep(next: CustomField) {
    fields = fields.some(({ id }) => id === next.id) ? fields.map((other) => (other.id === next.id ? next : other)) : [...fields, next];
    show();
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
    const next = { ...found, id: crypto.randomUUID(), name: nameOrNext(found.name, namesOf(fields)), picture: file };
    choose(next.id);
    showBanner(isSizeKnown ? `Added "${next.name}", with the scale in its file name.` : `Added "${next.name}". Now enter how long the field is.`, true);
    await keep(next);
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

function settings(custom: CustomField) {
    // Returns the reason if the change is refused. Asks for the field again, because it can have changed since this was drawn.
    const change = (changes: Partial<CustomField>) => {
        const current = fields.find(({ id }) => id === custom.id);
        const next = current && { ...current, ...changes };
        const problem = next && sizeProblem(next);
        if (problem) return problem;
        if (next) keep(next);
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
        ignoreHeldKeys(button("Remove field", "Remove this field from this browser", () => removeField(custom))),
    ];
}

function draw() {
    const custom = chosenField();
    const options = [...SEASON_FIELDS, ...fields].map(({ id, name }) => [id, name]) as [string, string][];
    return [
        keyed("field", field("Field", select(options, custom?.id ?? chosenSeason()!.id, choose))),
        keyed("background", field("Background", select(BACKGROUNDS, background, chooseBackground))),
        button("+ Add field", "Add your own field from a picture of it, seen from above", () => byId("fieldPicture").click()),
        ...(custom ? settings(custom) : []),
    ];
}

// `redrawAll` draws the paths again, on the field that is chosen now.
export async function setupFieldChoice(redrawAll: () => void) {
    redrawPaths = redrawAll;
    const input = byId<HTMLInputElement>("fieldPicture");
    input.addEventListener("change", () => {
        const [file] = input.files!;
        input.value = ""; // so the same file can be chosen again
        if (file) addField(file);
    });
    show();
    try {
        const stored = await access("readonly", (values) => values.getAll()) as CustomField[];
        fields = [...stored, ...fields].sort((a, b) => a.name.localeCompare(b.name));
        show();
    } catch (error) {
        console.warn("Fields:", error); // those of the seasons still work
    }
}
