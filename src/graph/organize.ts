// The Organize button: tidies the board of the open state machine. src/layout/ works out where everything goes.
import * as boards from "../core/boards.ts";
import { changed } from "../core/changes.ts";
import { isDefaultState } from "../core/default-state.ts";
import { layoutNode, layoutNotBlock, organizedPlaces } from "../layout/organize.ts";
import { showBanner } from "../ui/banner.ts";
import { drawnArrows, graphObjects, isNode } from "./board.ts";
import { isSelectable, type Selectable } from "./selection.ts";
import { frameBoard } from "./viewport.ts";
import { cancelConnecting } from "./waiting.ts";

const describe = (object: Selectable) =>
    (isNode(object) ? layoutNode(object.id, object.data.kind, object.size[0], object.notSide) : layoutNotBlock(object.id));

export function organizeBoard() {
    const items = [...graphObjects.values()].filter(isSelectable);
    if (!items.length) return;

    const start = items.find((item) => isNode(item) && isDefaultState(item.data));
    const places = organizedPlaces(items.map(describe), drawnArrows().map((arrow) => arrow.item), start?.id);
    if (!places) return showBanner("There is not enough room on the board to organize this state machine.");

    cancelConnecting(); // the waiting arrow would stay where its node was
    boards.move(places);
    changed();
    frameBoard();
}
