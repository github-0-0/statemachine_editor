"""Browser test: gestures on the board end cleanly, and change only what they should.

Run from the project root: python3 tests/board_test.py [firefox]  (needs Playwright)
"""
import functools
import http.server
import json
import pathlib
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # keeps connections open, instead of a new one for each of the app's many files

    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128  # with the usual 5, the browser is refused when it asks for many files at once


# Two states, two triggers, one arrow with a waypoint, and a NOT block, all in view.
START = {"A": [100, 100], "B": [400, 100], "T": [100, 500], "U": [400, 500], "not": [540, 300]}
WAYPOINT = [260, 300]


def project(waypoints=(WAYPOINT,), **moved):
    at = {**START, **moved}
    return json.dumps({
        "format": "monophonic-project", "version": 2,
        "items": [{"id": f"item-{n}", "kind": "state", "name": n * 3} for n in "AB"]
        + [{"id": f"item-{n}", "kind": "trigger", "name": n * 3, "source": "custom"} for n in "TU"],
        "nodes": [{"id": n, "itemId": f"item-{n}", "position": at[n], "notSide": None} for n in "ABTU"],
        "arrows": [{"id": "edge", "startNodeId": "A", "endNodeId": "T", "waypoints": list(waypoints)}],
        "notBlocks": [{"id": "not", "position": at["not"]}],
    })


def large_project(count):
    """States and triggers in turn, each connected to the next."""
    nodes = [f"n{i}" for i in range(count)]
    return json.dumps({
        "format": "monophonic-project", "version": 2,
        "items": [{"id": f"item-{n}", "kind": "trigger" if i % 2 else "state", "name": f"NAME {'W' * (i % 7)} {i}",
                   **({"source": "custom"} if i % 2 else {})} for i, n in enumerate(nodes)],
        "nodes": [{"id": n, "itemId": f"item-{n}", "position": [40 + i % 10 * 300, 40 + i // 10 * 180],
                   "notSide": "left" if i % 10 == 1 else None} for i, n in enumerate(nodes)],
        "arrows": [{"id": f"arrow-{a}", "startNodeId": a, "endNodeId": b, "waypoints": [[200 + i % 10 * 300, 160 + i // 10 * 180]] * (i % 3)}
                   for i, (a, b) in enumerate(zip(nodes, nodes[1:]))],
        "notBlocks": [],
    })


server = Server(("localhost", 0), functools.partial(QuietHandler, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()

with sync_playwright() as playwright:
    browser = getattr(playwright, sys.argv[1] if len(sys.argv) > 1 else "chromium").launch()
    page = browser.new_page(viewport={"width": 1400, "height": 900})
    page.set_default_timeout(10000)
    page.route("**/fonts.g*/**", lambda route: route.abort())  # one test brings its own late font
    errors, failures = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(f"http://localhost:{server.server_port}/idx.html", timeout=20000)  # the first launch can be slow
    mouse = page.mouse

    def load(text):
        page.click("[data-view-tab=saves]")
        page.evaluate("document.getElementById('statusBannerText').textContent = ''")
        page.set_input_files("#projectImportFile", files=[
            {"name": "board.mono.json", "mimeType": "application/json", "buffer": text.encode()}])
        page.wait_for_function("""() => document.getElementById('statusBannerText').textContent
            || document.getElementById('confirmDialogue').open""")
        if page.locator("#confirmDialogue[open]").count():
            page.click("#confirmOkBtn")
            page.wait_for_function("() => document.getElementById('statusBannerText').textContent")
        assert page.inner_text("#statusBannerText") == 'Loaded "board".', page.inner_text("#statusBannerText")
        page.click("[data-view-tab=fsm]")
        page.evaluate("() => { const view = document.getElementById('viewport'); view.scrollLeft = view.scrollTop = 0; }")

    def graph():
        return json.loads(page.evaluate("async () => (await import('./src/core/project.js')).serializeGraph()"))

    def places():
        data = graph()
        return {o["id"]: o["position"] for o in data["nodes"] + data["notBlocks"]} | {
            "waypoints": [w for arrow in data["arrows"] for w in arrow["waypoints"]]}

    def not_sides():
        return {node["id"]: node["notSide"] for node in graph()["nodes"] if node["notSide"]}

    def selected():
        return page.evaluate("""async () => [...(await import('./src/graph/selection.js')).selection].map((o) => o.id).sort()""")

    def center(name):
        """The middle of a node, NOT block or the first waypoint, on screen."""
        return page.evaluate("""async (id) => {
            const el = id === 'waypoint' ? document.querySelector('circle.waypoint')
                : (await import('./src/graph/board.js')).graphObjects.get(id).el;
            const r = el.getBoundingClientRect();
            return [r.left + r.width / 2, r.top + r.height / 2]; }""", name)

    def on_edge(share=0.5):
        return page.evaluate("""(share) => {
            const path = document.querySelector('.edge-hit');
            const point = path.getPointAtLength(path.getTotalLength() * share).matrixTransform(path.getScreenCTM());
            return [point.x, point.y]; }""", share)

    def on_board(x, y):
        return page.evaluate("async ([x, y]) => { const r = document.getElementById('board').getBoundingClientRect();"
                             "const { zoom } = await import('./src/graph/viewport.js'); return [r.left + x * zoom, r.top + y * zoom]; }", [x, y])

    def press(name, dx=0, dy=0, steps=5):
        """Presses on something and drags it, without releasing."""
        x, y = center(name) if isinstance(name, str) else name
        mouse.move(x, y)
        mouse.down()
        if dx or dy:
            mouse.move(x + dx, y + dy, steps=steps)
        return x + dx, y + dy

    def drag(name, dx, dy, steps=5):
        press(name, dx, dy, steps)
        mouse.up()

    def save():
        page.click("[data-view-tab=saves]")
        page.click("#saveProjectBtn")
        if page.locator("#confirmDialogue[open]").count():
            page.click("#confirmOkBtn")
        page.click("[data-view-tab=fsm]")

    def is_unsaved():
        return page.locator("#projectDirtyBadge.visible").count() > 0

    def drag_to(name, x, y):
        """Drags to a point on screen. Past the window's edge, browsers report different positions."""
        start = center(name)
        drag(start, x - start[0], y - start[1], steps=10)

    def click(point, **options):
        mouse.click(*(center(point) if isinstance(point, str) else point), **options)

    def shift_click(point):
        page.keyboard.down("Shift")
        click(point)
        page.keyboard.up("Shift")

    def is_dragging():
        return page.locator(".is-dragging").count() > 0

    def no_undo_step():
        return page.is_disabled("#undoBtn")

    def moved(start, dx, dy):
        return [start[0] + dx, start[1] + dy]

    def check(label, action, text=None):
        seen = len(errors)
        try:
            load(text or project())
            action()
            assert len(errors) == seen, f"page error: {errors[seen]}"
        except Exception as error:
            failures.append(f"{label}: {str(error).splitlines()[0]}")
        finally:
            for button in ("left", "middle", "right"):  # a failed check can leave one down
                mouse.up(button=button)
        del errors[seen:]

    # ---- How gestures end ----
    def lost_capture():
        x, y = press("A", 100, 40)
        page.evaluate("""() => { const el = document.querySelector('#board .is-dragging');
            for (let id = 0; id < 100; id++) if (el.hasPointerCapture(id)) el.releasePointerCapture(id); }""")
        mouse.move(x + 100, y, steps=3)
        assert not is_dragging() and places()["A"] == moved(START["A"], 100, 40), f"the node follows the pointer: {places()['A']}"
        mouse.up()

    def two_buttons():
        for other in ("middle", "right"):
            for first, second in (("left", other), (other, "left")):
                load(project())
                x, y = press("A", 100, 40)
                mouse.down(button=other)
                mouse.up(button=first)
                mouse.move(x + 100, y, steps=3)
                mouse.up(button=second)
                mouse.move(x + 200, y + 100, steps=3)
                assert not is_dragging(), f"{other} held, {first} released first: still dragging"
                after = places()
                assert "A" in after, f"{other} held, {first} released first: the node was deleted"
                # Chromium takes the pointer away when the other button is released, which ends the drag there.
                ends = (100,) if first == "left" else (100, 200)
                assert after["A"] in [moved(START["A"], dx, 40) for dx in ends], f"{other} held, {first} first: {after['A']}"

    def right_click_in_drag():
        for name in ("A", "not", "waypoint"):
            load(project())
            before = graph()
            press(name, 40, 40)
            mouse.down(button="right")
            mouse.up(button="right")
            mouse.up()
            after = graph()
            for key in ("nodes", "arrows", "notBlocks"):
                assert len(after[key]) == len(before[key]), f"{name}: {key} deleted"
            assert len(after["arrows"][0]["waypoints"]) == 1, "the waypoint was deleted"
        click("A", button="right")
        assert "A" not in places(), "a right-click after the drag does nothing"

    def middle_button():
        x, y = center("A")
        mouse.move(x, y)
        mouse.down(button="middle")
        mouse.move(x + 100, y, steps=3)
        mouse.up(button="middle")
        assert places()["A"] == START["A"], "the middle button drags"

    def deleted_in_drag():
        press("A", 60, 0)
        page.keyboard.press("Delete")
        mouse.move(*on_board(600, 700), steps=3)
        page.mouse.wheel(0, 40)
        page.wait_for_timeout(50)
        mouse.up()
        assert "A" not in places() and page.locator(".edge-hit").count() == 0, "something is left of the deleted node"
        drag("B", 60, 0)
        assert places()["B"] == moved(START["B"], 60, 0), "the next drag does not work"

    check("lost pointer capture", lost_capture)
    check("a second button during a drag", two_buttons)
    check("right-click during a drag", right_click_in_drag)
    check("middle button", middle_button)
    check("delete during a drag", deleted_in_drag)

    # ---- Escape ----
    def escape(name, dx, dy, expected):
        before = graph()
        x, y = press(name, dx, dy)
        page.keyboard.press("Escape")
        assert graph() == before, f"{name} did not go back"
        assert not is_dragging() and page.locator(".marquee, .not-tab, .over-target").count() == 0, "the gesture goes on"
        mouse.move(x + 60, y + 20, steps=3)
        mouse.up()
        assert graph() == before and no_undo_step(), f"{name}: the project changed after Escape"
        assert selected() == expected, f"{name}: {selected()} is selected instead of {expected}"
        assert page.locator(".pulse").count() == 0, "an arrow was started"

    def escape_drag():
        click("U")
        page.keyboard.press("Escape")
        shift_click("B")
        escape("A", 120, 80, ["B"])
        escape("waypoint", 60, 40, ["B"])
        x, y = (a - b for a, b in zip(center("U"), center("not")))
        escape("not", x + 50, y, ["B"])  # beside a trigger, where it shows a preview
        shift_click("A")
        shift_click("T")
        escape("A", 120, 80, ["A", "B", "T"])
        page.keyboard.press("Escape")
        assert selected() == [], "Escape no longer deselects"

    def escape_box():
        shift_click("B")
        escape(on_board(40, 40), 200, 200, ["B"])
        page.keyboard.down("Shift")
        escape(on_board(40, 40), 200, 200, ["B"])
        page.keyboard.up("Shift")

    def escape_then_drag():
        press("A", 100, 0)
        page.keyboard.press("Escape")
        mouse.up()
        drag("A", 60, 0)
        assert places()["A"] == moved(START["A"], 60, 0), "the next drag does not work"
        page.click("#undoBtn")
        assert places()["A"] == START["A"] and no_undo_step(), "the next drag is not one undo step"

    check("Escape during a drag", escape_drag)
    check("Escape during a box selection", escape_box)
    check("a drag after Escape", escape_then_drag)

    # ---- The board's edges ----
    def waypoint_at_edge():
        drag_to("waypoint", 5, center("waypoint")[1])
        assert places()["waypoints"] == [[0, WAYPOINT[1]]], f"the waypoint left the board: {places()['waypoints']}"
        drag_to("waypoint", center("waypoint")[0] + 60, 5)
        assert places()["waypoints"] == [[60, 0]], f"the waypoint left the board: {places()['waypoints']}"

    def group_at_edge():
        shift_click("A")
        shift_click("T")
        drag("A", 120, 60)
        after = places()
        assert after["A"] == moved(START["A"], 120, 60) and after["T"] == moved(START["T"], 120, 60), "the group did not move"
        assert after["waypoints"] == [[180, 360], [400, 360]], f"the arrow changed shape: {after['waypoints']}"
        drag_to("A", 5, center("A")[1])
        after = places()
        assert after["waypoints"] == [[0, 360], [220, 360]], f"the arrow changed shape at the edge: {after['waypoints']}"
        assert after["A"][0] == after["T"][0] == 40, "the group did not stop when its waypoint reached the edge"

    def one_end():
        drag("A", 120, 40)
        assert places()["waypoints"] == [moved(WAYPOINT, 60, 20)], f"the waypoint did not follow halfway: {places()['waypoints']}"

    def one_end_at_edge():
        drag_to("A", 5, center("A")[1])
        after = places()
        assert after["A"] == [0, 100] and after["waypoints"] == [[0, 300]], f"left the board or stopped early: {after}"

    def past_edge():
        drag_to("A", 5, 5)
        assert places()["A"] == [0, 0], f"the node is at {places()['A']}"

    def exact_undo():
        """Loading moves things onto the board, but undo, redo and Escape restore what was there."""
        off_board = [[-260, 240]]
        page.evaluate("""async (points) => {
            (await import('./src/graph/board.js')).graphObjects.get('edge').setWaypoints(points);
            (await import('./src/core/changes.js')).changed(); }""", off_board)
        save()
        before = graph()
        assert places()["waypoints"] == off_board and not is_unsaved(), "the test did not start as planned"
        page.fill("#stateName", "extra")
        page.click("#addStateBtn")
        after = graph()
        for _ in range(2):
            page.click("#undoBtn")
            assert graph() == before, f"undo changed something else: {places()['waypoints']}"
            assert not is_unsaved(), "the badge is on after undoing to the saved project"
            page.click("#redoBtn")
            assert graph() == after and is_unsaved(), "redo is not exact"
        page.click("#undoBtn")
        press("A", 100, 40)
        page.keyboard.press("Escape")
        mouse.up()
        assert graph() == before and not is_unsaved(), f"Escape changed something else: {places()['waypoints']}"
        shift_click("A")
        shift_click("T")
        drag("A", 60, 40)
        assert places()["waypoints"] == [[-200, 280]], f"a group drag changed the arrow's shape: {places()['waypoints']}"

    check("undo is exact", exact_undo)
    check("waypoint at the edge", waypoint_at_edge)
    check("group drag", group_at_edge, project([[60, 300], [280, 300]]))
    check("dragging one end of an arrow", one_end)
    check("dragging one end at the edge", one_end_at_edge, project([[20, 300]]))
    check("drag past the edge", past_edge)

    # ---- Scrolling and zoom ----
    def scroll_in_drag():
        x, y = press("A", 100, 40)
        offset = [a - b for a, b in zip(center("A"), (x, y))]
        page.mouse.wheel(0, 200)
        page.wait_for_function("document.getElementById('viewport').scrollTop > 190")
        page.wait_for_timeout(100)
        now = [a - b for a, b in zip(center("A"), (x, y))]
        assert all(abs(a - b) <= 11 for a, b in zip(now, offset)), f"the node is {now} from the pointer"
        mouse.up()
        assert places()["A"] == moved(START["A"], 100, 240), places()["A"]

    def layers():
        press("B", 60, 40)
        result = page.evaluate("getComputedStyle(document.querySelector('#board .node')).willChange")
        page.keyboard.press("Escape")
        mouse.up()
        return result

    def zoomed():
        assert layers() == "auto", "labels are drawn less sharp during a drag at 100%"
        for _ in range(4):
            page.click("#zoomOutBtn")
        assert page.inner_text("#zoomLabel") == "50%", page.inner_text("#zoomLabel")
        assert layers() == "transform", "a drag redraws every node when zoomed out"
        drag("B", 60, 40)
        assert places()["B"] == moved(START["B"], 120, 80), f"a drag at 50% went to {places()['B']}"
        x, y = on_board(60, 60)
        drag((x, y), 60, 60)  # 120 x 120 on the board: only A
        assert selected() == ["A"], f"a box at 50% selects {selected()}"
        x, y = center("U")
        mouse.move(x, y)
        page.keyboard.down("Control")
        page.mouse.wheel(0, -100)
        page.wait_for_function("document.getElementById('zoomLabel').textContent !== '50%'")
        page.keyboard.up("Control")
        now = center("U")
        assert abs(now[0] - x) <= 8 and abs(now[1] - y) <= 8, f"zooming moved the point from {(x, y)} to {now}"
        page.click("#zoomLabel")
        assert page.inner_text("#zoomLabel") == "100%", page.inner_text("#zoomLabel")
        assert layers() == "auto", "labels are drawn less sharp during a drag after zooming back in"

    check("scrolling during a drag", scroll_in_drag)
    check("half size", zoomed)
    page.click("#zoomLabel")

    # ---- Selecting and connecting ----
    def edge_modifier():
        click("B")
        page.keyboard.press("Escape")
        shift_click("B")
        shift_click(on_edge(0.3))
        assert selected() == ["B", "edge"], f"Shift-click on an edge gives {selected()}"
        shift_click(on_edge(0.3))
        assert selected() == ["B"], f"a second Shift-click gives {selected()}"
        assert len(places()["waypoints"]) == 1, "Shift-click added a waypoint"

    def connections():
        click("A")
        assert selected() == ["A"] and page.locator(".pulse").count() == 1, "a click does not both select and start an arrow"
        click("B")
        assert len(graph()["arrows"]) == 1, "two states were connected"
        click("A")
        click("T")
        assert len(graph()["arrows"]) == 1, "the same arrow was added twice"
        page.keyboard.press("Escape")
        shift_click("B")
        shift_click("U")
        assert len(graph()["arrows"]) == 1 and page.locator(".pulse").count() == 0, "Shift-clicks started an arrow"
        assert selected() == ["B", "U"], selected()
        shift_click("B")
        assert selected() == ["U"], f"Shift-click does not deselect: {selected()}"
        page.keyboard.press("Escape")
        click("B")
        click("U")
        assert len(graph()["arrows"]) == 2, "a state and a trigger were not connected"

    def press_elsewhere():
        click("B")
        page.keyboard.press("Escape")
        for start in (on_edge(0.3), on_board(330, 40)):
            mouse.move(*start)
            mouse.down()
            mouse.move(*center("B"))
            mouse.up()
            assert page.locator(".pulse").count() == 0, "an arrow was started by a press that began elsewhere"

    def wobble():
        x, y = press("B")
        mouse.move(x + 2, y + 1)
        mouse.up()
        assert page.locator(".pulse").count() == 1 and places()["B"] == START["B"], "a click with a small wobble is not a click"

    def boxes():
        drag(on_board(40, 40), 180, 180)
        assert selected() == ["A"], f"a box around A selects {selected()}"
        page.keyboard.down("Shift")
        drag(on_board(330, 40), 200, 180)
        page.keyboard.up("Shift")
        assert selected() == ["A", "B"], f"Shift and a box around B gives {selected()}"
        drag(on_board(40, 440), 180, 180)
        assert selected() == ["T"], f"a box around T selects {selected()}"
        assert no_undo_step() and page.locator(".marquee").count() == 0, "selecting left something behind"
        click(on_board(330, 40))
        assert selected() == [], "a click on the empty board does not deselect"

    check("Shift-click on an edge", edge_modifier)
    check("connecting", connections)
    check("a press that began elsewhere", press_elsewhere)
    check("a click with a wobble", wobble)
    check("box selection", boxes)

    # ---- Edges ----
    def second_waypoint():
        for share, index in ((0.85, 1), (0.15, 0)):
            load(project())
            click(on_edge(0.3))
            click(on_edge(share))
            points = places()["waypoints"]
            assert len(points) == 2 and points[1 - index] == WAYPOINT, f"a waypoint at {share} of the edge went to the wrong leg: {points}"

    def delete_edges():
        click(on_edge(0.3), button="right")
        assert graph()["arrows"] == [], "right-click does not delete an edge"
        page.click("#undoBtn")
        click(on_edge(0.3))
        page.click("text=Delete edge")
        assert graph()["arrows"] == [], '"Delete edge" does nothing'
        page.click("#undoBtn")
        click("T", button="right")
        after = graph()
        assert after["arrows"] == [] and "T" not in places(), "right-click does not delete a node and its edge"
        page.click("#undoBtn")
        assert "T" in places() and len(graph()["arrows"]) == 1, "one undo does not bring them back"

    def touch_action():
        for name in (".waypoint", ".node", ".not-tile"):
            style = page.evaluate("(name) => getComputedStyle(document.querySelector(name)).touchAction", name)
            assert style == "none", f"touching a {name} scrolls the board"

    check("a second waypoint", second_waypoint)
    check("deleting edges", delete_edges)
    check("touch", touch_action)

    # ---- NOT blocks ----
    def docking():
        """Dropped while still moving fast, from both directions."""
        wrong = []
        for start in ([540, 300], [20, 300]):
            for side in ("left", "right") * 3:
                load(project(**{"not": start}))
                tx, ty = center("U")
                half = page.evaluate("async () => (await import('./src/graph/board.js')).graphObjects.get('U').el.offsetWidth / 2")
                x, y = center("not")
                end_x = tx + (half + 20) * (-1 if side == "left" else 1)
                press("not", end_x - x, ty - y, steps=max(2, int(abs(end_x - x) + abs(ty - y)) // 60))
                ghost = page.evaluate("[...document.querySelectorAll('.not-tab.ghost')].map((el) => el.classList.contains('left') ? 'left' : 'right')")
                mouse.up()
                if ghost != [side] or not_sides() != {"U": side} or "not" in places():
                    wrong.append((start, side, ghost, not_sides()))
        assert not wrong, f"{len(wrong)} of 12 wrong: {wrong[0]}"

    def no_docking():
        x, y = (a - b for a, b in zip(center("B"), center("not")))
        drag("not", x + 50, y)
        assert not_sides() == {} and "not" in places(), "a NOT block docked on a state"

    check("NOT blocks dock where they are dropped", docking)
    check("NOT blocks and states", no_docking)

    # ---- Large projects ----
    def is_drawn_right(when):
        """Compares every node and arrow with sizes measured here, independently of the app."""
        wrong = page.evaluate("""async () => {
            const { graphObjects } = await import('./src/graph/board.js');
            const snap = (n) => Math.round(n / 20) * 20;
            const wrong = [];
            for (const { id, el, name, points, startNodeId, endNodeId, visiblePath } of graphObjects.values()) {
                if (!points) {
                    if (!el.matches('.node')) continue;
                    const copy = el.cloneNode(true);
                    copy.style.width = 'max-content';
                    copy.querySelector('.node-label').textContent = name;
                    el.after(copy);
                    const width = Math.max(40, Math.ceil(copy.offsetWidth / 40) * 40);
                    copy.remove();
                    if (el.offsetWidth !== width) wrong.push(`${id} is ${el.offsetWidth} wide instead of ${width}`);
                    continue;
                }
                const [from, to] = [startNodeId, endNodeId].map((node) => graphObjects.get(node).el);
                const middle = (node) => snap(Math.round(node.offsetLeft + node.offsetWidth / 2));
                const ends = [[middle(from), snap(from.offsetTop + from.offsetHeight)], [middle(to), snap(to.offsetTop)]];
                const path = visiblePath.getAttribute('d').slice(1).split('L').map((point) => point.split(' ').map(Number));
                if (JSON.stringify([path[0], path.at(-1)]) !== JSON.stringify(ends)) wrong.push(`${id} runs ${path[0]} to ${path.at(-1)} instead of ${ends.join(' to ')}`);
            }
            return wrong; }""")
        assert not wrong, f"{when}: {len(wrong)} drawn wrong: {wrong[0]}"

    def drawing():
        return page.evaluate("""async () => [...(await import('./src/graph/board.js')).graphObjects.values()].map((o) =>
            [o.id, o.points ? o.visiblePath.getAttribute('d') : [o.el.offsetLeft, o.el.offsetTop, o.el.offsetWidth, o.el.offsetHeight]]).sort()""")

    def drawings():
        is_drawn_right("after loading")
        first = drawing()
        page.fill("#stateName", "extra")
        page.click("#addStateBtn")
        is_drawn_right("after adding a node")
        page.evaluate("async () => (await import('./src/graph/board.js')).graphObjects.get('n1').rename()")
        page.fill(".inline-rename-input", "a much longer name than before")
        page.press(".inline-rename-input", "Enter")
        is_drawn_right("after a rename")
        last = drawing()
        for _ in range(2):
            page.click("#undoBtn")
        is_drawn_right("after undo")
        assert drawing() == first, "undo draws the board differently"
        for _ in range(2):
            page.click("#redoBtn")
        is_drawn_right("after redo")
        assert drawing() == last, "redo draws the board differently"
        page.click("[data-view-tab=hardware]")
        for _ in range(2):
            page.keyboard.press("ControlOrMeta+z")
        page.click("[data-view-tab=fsm]")
        is_drawn_right("after undo on another tab")
        assert drawing() == first, "undo on another tab draws the board differently"
        for toggle in ("style-toggle", "theme-toggle") * 2:
            page.evaluate("(id) => document.getElementById(id).click()", toggle)
            is_drawn_right(f"after {toggle}")
            drag("n0", 40, 0)
            is_drawn_right(f"after {toggle} and a drag")

    def layouts():
        """Counts how often a size is read after the page changed, which makes the browser lay it out."""
        page.evaluate("""() => {
            let changed = false;
            let count = 0;
            const observer = new MutationObserver(() => { changed = true; });
            observer.observe(document.getElementById('board'), { subtree: true, childList: true, attributes: true, characterData: true });
            const undo = [];
            const reading = () => {
                if (observer.takeRecords().length || changed) count++;
                changed = false;
            };
            const watch = (owner, name) => {
                const old = Object.getOwnPropertyDescriptor(owner, name);
                const read = old.get ?? old.value;
                const counted = function (...args) { reading(); return read.apply(this, args); };
                Object.defineProperty(owner, name, old.get ? { ...old, get: counted } : { ...old, value: counted });
                undo.push(() => Object.defineProperty(owner, name, old));
            };
            for (const name of ['offsetWidth', 'offsetHeight', 'offsetLeft', 'offsetTop']) watch(HTMLElement.prototype, name);
            for (const name of ['clientWidth', 'clientHeight', 'scrollLeft', 'scrollTop', 'getBoundingClientRect']) watch(Element.prototype, name);
            watch(window, 'getComputedStyle');
            window.layoutCount = () => { const result = count; count = 0; observer.takeRecords(); changed = false; return result; };
            window.stopCounting = () => { observer.disconnect(); undo.forEach((restore) => restore()); };
        }""")

        def count(action):
            page.evaluate("layoutCount()")
            action()
            page.wait_for_timeout(50)
            return page.evaluate("layoutCount()")

        try:
            drag("n0", 40, 0)
            counts = {
                "undo": count(lambda: page.evaluate("document.getElementById('undoBtn').click()")),
                "redo": count(lambda: page.evaluate("document.getElementById('redoBtn').click()")),
                "leaving the tab": count(lambda: page.evaluate("document.querySelector('[data-view-tab=saves]').click()")),
                "opening the tab": count(lambda: page.evaluate("document.querySelector('[data-view-tab=fsm]').click()")),
            }
            page.evaluate("""async () => {
                const { graphObjects } = await import('./src/graph/board.js');
                const { isSelectable, setSelected } = await import('./src/graph/selection.js');
                for (const object of graphObjects.values()) if (isSelectable(object)) setSelected(object, object.id !== 'n5');
            }""")
            x, y = press("n0", 20, 0)
            counts["one move of a drag"] = count(lambda: mouse.move(x + 40, y))
            mouse.up()
        finally:
            page.evaluate("stopCounting()")
        assert max(counts.values()) <= 5, f"the board of 100 nodes was laid out too often: {counts}"
        assert counts["undo"] and counts["opening the tab"], f"the test counts nothing: {counts}"

    def font_in_rename():
        """The rename field is wider than the name, so the node must not be measured with it."""
        def rename(key):
            page.evaluate("async () => (await import('./src/graph/board.js')).graphObjects.get('A').rename()")
            before = drawing()
            page.evaluate("() => document.fonts.dispatchEvent(new Event('loadingdone'))")
            assert drawing() == before, "the node changed size while it was being renamed"
            page.fill(".inline-rename-input", "a much longer name")
            page.press(".inline-rename-input", key)

        first = drawing()
        rename("Escape")
        assert drawing() == first, "the node kept another size after the rename was cancelled"
        is_drawn_right("after a cancelled rename")
        # Names that change width during a rename are measured when it ends.
        page.evaluate("async () => (await import('./src/graph/board.js')).graphObjects.get('A').rename()")
        page.evaluate("""() => {
            const style = document.createElement('style');
            style.id = 'wideNames';
            style.textContent = '.node-label { letter-spacing: 20px; }';
            document.head.append(style);
            document.fonts.dispatchEvent(new Event('loadingdone')); }""")
        page.press(".inline-rename-input", "Escape")
        is_drawn_right("after a cancelled rename with a new font")
        page.evaluate("document.getElementById('wideNames').remove()")
        page.evaluate("() => document.fonts.dispatchEvent(new Event('loadingdone'))")
        rename("Enter")
        assert drawing() != first, "the new name has the old size"
        is_drawn_right("after a rename")
        page.evaluate("async () => (await import('./src/graph/board.js')).graphObjects.get('A').rename()")
        page.evaluate("async () => (await import('./src/graph/board.js')).graphObjects.get('A').remove()")
        assert "A" not in places(), "a node being renamed was not removed"

    check("fonts that arrive during a rename", font_in_rename)
    check("drawings of a large project", drawings, large_project(100))
    check("layouts of a large project", layouts, large_project(100))

    # ---- Late fonts ----
    def late_font():
        save()
        look = """() => [...document.querySelectorAll('#board .node')].map((el) => el.offsetWidth)
            .concat([...document.querySelectorAll('.edge')].map((el) => el.getAttribute('d')))"""
        before, data = page.evaluate(look), graph()
        assert not is_unsaved(), "the project is not saved"
        page.evaluate("""async () => {
            const style = document.createElement('style');
            style.textContent = `@font-face { font-family: Montserrat; font-weight: 100 900; size-adjust: 300%;
                src: local('Arial'), local('Liberation Sans'), local('DejaVu Sans'), local('Helvetica'); }`;
            document.head.append(style);
            await document.fonts.load('16px Montserrat');
            await document.fonts.ready;
        }""")
        page.wait_for_timeout(200)
        late = page.evaluate(look)
        is_drawn_right("after the font arrived")
        page.click("[data-view-tab=saves]")
        page.click("[data-view-tab=fsm]")  # showing the board measures it again
        expected = page.evaluate(look)
        assert expected != before, "the test's font makes no difference"
        assert late == expected, f"measured before the font arrived: {late} instead of {expected}"
        assert graph() == data and no_undo_step(), "the font changed the project"
        assert not is_unsaved(), "the font marked the project as changed"

    check("fonts that arrive late", late_font)  # last, because the font stays

    browser.close()
server.shutdown()

for problem in failures + errors:
    print("FAIL", problem)
print(f"{len(failures)} failed checks, {len(errors)} page errors")
raise SystemExit(1 if failures or errors else 0)
