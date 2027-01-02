// Charged Up, the game of 2023.
import type { Game } from "../game.ts";
import { CHARGE_STATIONS } from "./charge-station.ts";
import { FIELD, HUMAN_STATIONS } from "./field.ts";
import { CONE_KIND, CUBE_KIND, STAGED } from "./pieces.ts";
import { createReferee } from "./referee.ts";

export const CHARGED_UP: Game = {
    id: "2023", name: "Charged Up", year: 2023,
    field: FIELD, kinds: { cone: CONE_KIND, cube: CUBE_KIND }, staged: STAGED, stock: { cone: 23, cube: 18 },
    moving: CHARGE_STATIONS, stations: HUMAN_STATIONS, times: { auto: 15, pause: 3, teleop: 135, endgame: 30 }, createReferee,
};
