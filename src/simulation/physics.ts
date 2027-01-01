// What the files of the simulated world share about Rapier, the physics engine.
import type RAPIER from "@dimforge/rapier3d-compat";

export type Physics = typeof RAPIER;

const [FIELD, PIECE, FRAME, STATION, STATION_END, WHEEL] = [1, 2, 4, 8, 16, 32];
const group = (own: number, touches: number) => (own << 16) | touches;

// Which things touch each other. The wheels are rays, see drive.ts.
export const GROUPS = {
    field: group(FIELD, PIECE | FRAME | WHEEL),
    station: group(STATION, PIECE | WHEEL),
    stationEnd: group(STATION_END, FRAME),
    piece: group(PIECE, FIELD | PIECE | FRAME | STATION),
    frame: group(FRAME, FIELD | PIECE | STATION_END),
    wheel: group(WHEEL, FIELD | STATION),
};
