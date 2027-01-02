// What the files of the simulated world share about Rapier, the physics engine.
import type RAPIER from "@dimforge/rapier3d-compat";

export type Physics = typeof RAPIER;

export const GRAVITY = 9.81;
// Meters. The engine looks this far ahead for what a fast body will hit, so that it does not pass through thin things.
export const LOOK_AHEAD = 0.04;

const [FIELD, PIECE, FRAME, STATION, STATION_END, WHEEL, ARM, PROBE] = [1, 2, 4, 8, 16, 32, 64, 128];
const group = (own: number, touches: number) => (own << 16) | touches;

// Which things touch each other. Parts of the robot do not touch each other, and its wheels are rays, see drive.ts.
export const GROUPS = {
    field: group(FIELD, PIECE | FRAME | WHEEL | ARM | PROBE),
    station: group(STATION, PIECE | WHEEL | ARM | PROBE),
    stationEnd: group(STATION_END, FRAME),
    piece: group(PIECE, FIELD | PIECE | FRAME | STATION | ARM | PROBE),
    frame: group(FRAME, FIELD | PIECE | STATION_END),
    arm: group(ARM, FIELD | PIECE | STATION),
    roller: group(ARM, FIELD | STATION), // pieces feel its soft surface instead, see rollers.ts
    wheel: group(WHEEL, FIELD | STATION),
    beam: group(PROBE, PIECE), // of a sensor that looks for pieces
    sight: group(PROBE, FIELD | PIECE | STATION), // of a camera. Its own robot never hides anything
};
