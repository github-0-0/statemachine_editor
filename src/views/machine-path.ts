// The line below the tabs with the open state machine and those above it, such as AUTO › ROBOT › ARMLEVATOR.
import { pathToOpen, usersOf } from "../core/machines.ts";
import { showMachine } from "../core/project.ts";
import * as store from "../core/store.ts";
import type { Machine } from "../core/types.ts";
import { byId } from "../ui/by-id.ts";
import { button, element } from "../ui/controls.ts";
import { keyed, redraw } from "../ui/redraw.ts";

// A machine above the open one, and how many others are above the same one.
function step(machine: Machine, lower: Machine, aboveIds: readonly string[]) {
    const { id, name } = machine;
    const others = usersOf(lower.id).filter((user) => user !== machine);
    const parts: HTMLElement[] = [button(name, `Open ${name}`, () => showMachine(id, aboveIds))];
    if (others.length) {
        const more = element("span", `+${others.length}`);
        more.title = `${lower.name} is also below ${others.map((other) => other.name).join(", ")}`;
        parts.push(more);
    }
    return [...parts, element("span", "›")];
}

function path() {
    const machines = pathToOpen();
    const ids = machines.map(({ id }) => id);
    const open = keyed("open", element("strong", machines.at(-1)!.name));
    open.setAttribute("aria-current", "true");
    return [...machines.slice(0, -1).flatMap((machine, level) => step(machine, machines[level + 1], ids.slice(0, level))), open];
}

export function renderMachinePath() {
    const area = byId("machinePath");
    area.hidden = store.list("machine").length < 2;
    redraw(area, "", path);
}
