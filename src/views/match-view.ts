// The match in the Simulation tab: the scoreboard above the view, and what the human players do.
import { ALLIANCES, type AllianceScore, type HumanStation, type Period } from "../games/game.ts";
import { gameOf } from "../games/registry.ts";
import { currentSession, driverStation, givePiece, placeRobot, refillShelves, startMatch } from "../simulation/session.ts";
import type { WorldState } from "../simulation/world.ts";
import { button, buttonRow, element, field, select, type SelectOption } from "../ui/controls.ts";
import { keyed } from "../ui/redraw.ts";
import { changeSettings, preloadKind, refillKind, simulatedGame, startPose } from "./field-simulation-settings.ts";

const PERIODS: Readonly<Record<Period, string>> = { practice: "Practice", auto: "Autonomous", pause: "Pause", teleop: "Teleop", over: "Match over" };
const NAMES = { blue: "Blue", red: "Red" };

const capitalized = (text: string) => text[0].toUpperCase() + text.slice(1);
const clockText = (seconds: number) => `${Math.floor(Math.ceil(seconds) / 60)}:${String(Math.ceil(seconds) % 60).padStart(2, "0")}`;

/* ---- The scoreboard ---- */
function totalBox(alliance: "blue" | "red", { total }: AllianceScore) {
    const box = keyed(`total ${alliance}`, element("output", String(total), `score-total score-${alliance}`));
    box.setAttribute("aria-label", `${NAMES[alliance]} alliance`);
    return box;
}

function clockBox({ match: { period, left, isEndgame }, seconds }: WorldState) {
    const box = keyed("clock", element("div", "", "score-clock"));
    box.classList.toggle("is-endgame", isEndgame && period === "teleop");
    const label = isEndgame && period === "teleop" ? "Endgame" : PERIODS[period];
    box.append(element("strong", clockText(left ?? (period === "practice" ? seconds : 0))), element("span", label));
    return box;
}

// Where the points of the own alliance come from.
function detailsOf({ lines, counts }: AllianceScore) {
    const texts = [...counts.map(([label, count]) => `${label}: ${count}`), ...lines.map(([label, points]) => `${label} +${points}`)];
    return keyed("details", element("p", texts.join(" · "), "score-details"));
}

export function scoreboard(state: WorldState) {
    const { score } = state;
    const own = driverStation().alliance;
    const other = ALLIANCES.find((alliance) => alliance !== own)!;
    const top = keyed("totals", element("div", "", "score-totals"));
    if (!score) { // nobody counts the points of this game
        top.append(clockBox(state));
        return [top];
    }
    top.append(totalBox(own, score[own]), clockBox(state), totalBox(other, score[other]));
    return [top, detailsOf(score[own])];
}

/* ---- The side panel ---- */
export function matchButtons() {
    const start = button("Start match", "Put everything back and play a whole match, with autonomous and teleop", () => startMatch(startPose(), preloadKind()));
    const reset = button("Put back", "Put the robot and all pieces back where they started, without a match", () => placeRobot(startPose(), preloadKind()));
    return [keyed("start match", start), keyed("reset", reset)];
}

const ownStations = () => simulatedGame().stations.filter(({ alliance }) => alliance === driverStation().alliance);

function stationRow({ id, label, kinds }: HumanStation) {
    const { kinds: pieces } = simulatedGame();
    const buttons = kinds.map((kind) => {
        const name = capitalized(pieces[kind].label);
        const give = keyed(`give ${kind}`, button(name, `The human player gives a ${pieces[kind].label}. ${label}`, () => givePiece(id, kind)));
        give.dataset.station = id;
        return give;
    });
    return keyed(`station ${id}`, field(label, buttonRow(...buttons)));
}

export function humanPlayerFields() {
    const { kinds, stations } = simulatedGame();
    if (!stations.length) return [];
    const options: SelectOption[] = [...Object.entries(kinds).map(([id, { label }]): SelectOption => [id, `${capitalized(label)}s`]), ["", "Nothing"]];
    const refill = keyed("refill", field("Put on empty shelves", select(options, refillKind() ?? "", (next) => {
        changeSettings({ refill: next });
        refillShelves(refillKind());
    })));
    return [
        keyed("human players", element("h2", "Human players", "hw-section-title")),
        ...(stations.some(({ isShelf }) => isShelf) ? [refill] : []), ...(currentSession() ? ownStations().map(stationRow) : []),
    ];
}

// A station can only give a piece while there is room and something left. Returns what is left, as a text.
export function updateStations(area: HTMLElement, { ready, stock }: WorldState) {
    for (const give of area.querySelectorAll<HTMLButtonElement>("button[data-station]")) give.disabled = !ready.includes(give.dataset.station!);
    return Object.entries(stock).map(([kind, count]) => `${count} ${simulatedGame().kinds[kind].label}s`).join(" and ");
}

// The key for the human player: the first station that is not a shelf, or the first one with room.
export function givePieceByKey() {
    const session = currentSession();
    if (!session?.report) return;
    const { ready } = session.report.state;
    const stations = gameOf(session.game).stations.filter(({ id, alliance }) => alliance === driverStation().alliance && ready.includes(id));
    const station = stations.find(({ isShelf }) => !isShelf) ?? stations[0];
    if (station) givePiece(station.id, refillKind() ?? station.kinds[0]);
}
