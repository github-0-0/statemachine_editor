// The playing fields that paths can be drawn on. Pure: views/field-choice.ts has their pictures and keeps them.
export interface FieldSize {
    readonly length: number; // meters, along X
    readonly margin: number; // room around the field in the picture, on each side, in meters
}
export interface PictureSize {
    readonly pixelsWide: number;
    readonly pixelsHigh: number;
}
export type FieldScale = FieldSize & PictureSize;

// The field of the 2026 season, in the drawing of PathPlanner.
export const FIELD_2026: FieldScale = { length: 16.54, margin: 0.5, pixelsWide: 3508, pixelsHigh: 1814 };

export const pixelsPerMeter = ({ length, margin, pixelsWide }: FieldScale) => pixelsWide / (length + 2 * margin);

// The other side of the field, along Y. The picture has the same scale in both directions.
export const fieldWidth = (field: FieldScale) => field.pixelsHigh / pixelsPerMeter(field) - 2 * field.margin;

// Returns the reason if a field cannot have this size.
export function sizeProblem(field: FieldScale) {
    if (!(field.length > 0)) return "The field must be longer than 0 m.";
    return fieldWidth(field) > 0 ? undefined : "With so much room around it, nothing is left of the field.";
}

// PathPlanner names its own fields like "Practice_200.png", with the pixels per meter. Otherwise, the length of the
// field is still to be entered, so it starts with the usual one.
export function fieldFromFile(fileName: string, picture: PictureSize): FieldScale & { readonly name: string; readonly isSizeKnown: boolean } {
    const name = fileName.replace(/\.[^.]*$/, "");
    const scale = /^(.+)_(\d+(?:\.\d+)?)$/.exec(name);
    const pixels = Number(scale?.[2]);
    if (scale && pixels > 0) return { ...picture, name: scale[1], length: picture.pixelsWide / pixels, margin: 0, isSizeKnown: true };
    return { ...picture, name: name || "Field", length: FIELD_2026.length, margin: 0, isSizeKnown: false };
}
