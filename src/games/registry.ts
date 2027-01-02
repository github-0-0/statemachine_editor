// The games that the field simulation can play. To add one, see "Add a game" in docs/ARCHITECTURE.md.
import { CHARGED_UP } from "./2023/index.ts";
import { CRESCENDO } from "./2024/index.ts";
import { REEFSCAPE } from "./2025/index.ts";
import { REBUILT } from "./2026/index.ts";
import type { Game } from "./game.ts";

export const GAMES: readonly Game[] = [REBUILT, REEFSCAPE, CRESCENDO, CHARGED_UP];
const DEFAULT = CHARGED_UP; // the only one that can be played so far

// Returns the default if nothing was chosen, or if an old setting names a game that is gone.
export const gameOf = (id: string): Game => GAMES.find((game) => game.id === id) ?? DEFAULT;
