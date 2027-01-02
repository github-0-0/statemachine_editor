// The games that the field simulation can play. To add one, see "Add a game" in docs/ARCHITECTURE.md.
import { CHARGED_UP } from "./2023/index.ts";
import type { Game } from "./game.ts";

export const GAMES: readonly Game[] = [CHARGED_UP];

// The first is the default, also if an old setting names a game that is gone.
export const gameOf = (id: string): Game => GAMES.find((game) => game.id === id) ?? GAMES[0];
