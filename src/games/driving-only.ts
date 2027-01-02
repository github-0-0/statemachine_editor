// A game of which the editor only knows the field: a robot can drive there and see the AprilTags, but there are no pieces,
// human players or points yet. Its size is the one that the Paths tab and the Java export use.
import { shapeOf } from "../core/season-fields.ts";
import type { Game, MatchTimes } from "./game.ts";
import { tagsFrom, type TagRow } from "./tag-list.ts";
import { wallsAround } from "./walls.ts";

interface KnownField {
    readonly year: number;
    readonly name: string;
    readonly model: string;
    readonly tags: readonly TagRow[];
    readonly times: MatchTimes;
}

export function drivingOnly({ year, name, model, tags, times }: KnownField): Game {
    const { length, width, symmetry } = shapeOf({ season: year });
    return {
        id: String(year), name, year, times,
        field: { length, width, symmetry, model, leftOut: [], solids: [], looks: [], tags: tagsFrom(tags, { length, width }), walls: wallsAround({ length, width }) },
        kinds: {}, staged: [], stock: {}, moving: [], stations: [], createReferee: null,
    };
}
