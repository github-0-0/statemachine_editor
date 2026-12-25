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
        "format": "monophonic-project", "version": 3,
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
        "format": "monophonic-project", "version": 3,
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
        page.click("#addStateBtn")
        page.fill(".add-menu input", "extra")
        page.keyboard.press("Enter")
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

    def grip(name):
        """The handle where a node's arrows start, on screen."""
        return page.evaluate("""async (id) => {
            const r = (await import('./src/graph/board.js')).graphObjects.get(id).handle.getBoundingClientRect();
            return [r.left + r.width / 2, r.top + r.height / 2]; }""", name)

    def ends():
        """The arrows besides the one of the project."""
        return [arrow["startNodeId"] + arrow["endNodeId"] for arrow in graph()["arrows"] if arrow["id"] != "edge"]

    def waiting():
        """The nodes where an arrow waits."""
        return page.evaluate("""async () => [...(await import('./src/graph/board.js')).graphObjects.values()]
            .filter(({ el }) => el.matches('.pulse')).map(({ id }) => id)""")

    def marked():
        """The nodes marked as able to take the arrow."""
        return page.evaluate("""async () => [...(await import('./src/graph/board.js')).graphObjects.values()]
            .filter(({ el }) => el.matches('.connect-target')).map(({ id }) => id)""")

    def line():
        """Both ends of the line to the pointer, on screen, or None."""
        return page.evaluate("""() => {
            const path = document.getElementById('waitingEdge');
            if (!path.getAttribute('d')) return null;
            return [0, path.getTotalLength()].map((at) => {
                const { x, y } = path.getPointAtLength(at).matrixTransform(path.getScreenCTM());
                return [x, y]; }).flat(); }""")

    def assert_line(start, end):
        found = line()
        assert found and all(abs(a - b) < 1.5 for a, b in zip(found, [*start, *end])), f"the line is {found}, not {[*start, *end]}"

    def message():
        return page.inner_text("#statusBannerText")

    def click_selects():
        before = graph()
        for name in "BUAT":
            click(name)
            assert selected() == [name] and not waiting(), f"a click on {name} does more than select it"
        assert graph() == before and no_undo_step(), "clicking nodes changed the project"
        click(grip("B"))
        assert waiting() == ["B"] and selected() == ["T"], "a click on a handle does not only start an arrow"
        shift_click("U")
        shift_click(grip("A"))
        assert selected() == ["A", "T", "U"] and waiting() == ["B"] and ends() == [], "Shift-clicks do more than select"

    def chain():
        click(grip("A"))
        click("U")
        assert ends() == ["AU"] and waiting() == ["U"] and selected() == ["U"], f"{ends()} made, {waiting()} waits"
        click(grip("B"))
        click("T")
        assert ends() == ["AU", "UB", "BT"] and waiting() == ["T"], f"{ends()} made, {waiting()} waits"
        page.keyboard.press("Escape")
        assert waiting() == [] and line() is None, "Escape does not end the chain"
        for left in (["AU", "UB"], ["AU"], []):
            page.click("#undoBtn")
            assert ends() == left, f"an arrow is not one undo step: {ends()}"
        assert no_undo_step(), "the chain left another undo step"
        click(grip("A"))
        click("T")  # this arrow is there already
        assert ends() == [] and waiting() == ["T"] and no_undo_step(), "an existing arrow does not carry the chain on"
        click("B")
        assert ends() == ["TB"], "the chain does not go on after an existing arrow"

    def chain_ends():
        for name, end in (("its node", lambda: click("U")),
                          ("its handle", lambda: click(grip("U"))), ("an edge", lambda: click(on_edge(0.3))),
                          ("Escape", lambda: page.keyboard.press("Escape")), ("deleting its node", lambda: click("U", button="right")),
                          ("undo", lambda: page.keyboard.press("ControlOrMeta+z"))):
            load(project())
            click(grip("B"))
            click("U")
            assert waiting() == ["U"], "the chain does not go on"
            mouse.move(*on_board(300, 400))
            assert line(), "no line runs to the pointer"
            end()
            mouse.move(*on_board(320, 400))
            assert waiting() == [] and line() is None, f"{name} does not end the chain"
            count = len(ends())
            if name != "deleting its node":
                click("T")
                assert len(ends()) == count, f"a click after {name} still connects"
        load(project())
        click(on_edge(0.3))
        before = graph()
        click(grip("B"))
        click(on_edge(0.3))
        assert waiting() == [] and graph() == before, "clicking an edge that is selected already does more than end the chain"
        click(grip("B"))
        load(project())
        assert waiting() == [] and line() is None, "loading does not end the chain"

    def two_states():
        for connect in (lambda: click("B"), lambda: drag(grip("A"), *(b - a for a, b in zip(grip("A"), center("B"))))):
            load(project())
            before = graph()
            click(grip("A"))
            connect()
            assert graph() == before and no_undo_step(), "two states were connected"
            assert page.is_visible(".add-menu"), "no menu offers the trigger between them"
            page.keyboard.press("Escape")
            assert waiting() == [] and not page.is_visible(".add-menu") and graph() == before, "Escape does not close the menu"

    def drag_connect():
        def pull(name, to):
            x, y = grip(name)
            return press((x, y), to[0] - x, to[1] - y)

        end = pull("A", center("U"))
        assert_line(grip("A"), end)
        assert marked() == ["U"] and waiting() == ["A"], f"{marked()} is marked"
        mouse.up()
        assert ends() == ["AU"] and waiting() == [] and marked() == [] and line() is None, "the drag does not connect, or goes on"
        assert places()["A"] == START["A"], "the drag moved the node"
        page.click("#undoBtn")
        assert ends() == [] and no_undo_step(), "the arrow is not one undo step"
        before = graph()
        for name, to in (("its own node", center("A")), ("a NOT block", center("not")),
                         ("a connected node", center("T"))):
            pull("A", to)
            assert marked() == [], f"{name} is marked"
            mouse.up()
            assert graph() == before and no_undo_step() and waiting() == [], f"a release over {name} does something"
        x, y = pull("A", center("U"))
        page.keyboard.press("Escape")
        assert line() is None and marked() == [], "the line stays after Escape"
        mouse.move(x + 5, y)
        mouse.up()
        assert graph() == before and waiting() == [], "Escape does not cancel the drag"
        click(grip("B"))
        pull("A", center("U"))
        mouse.up()
        click("T")
        assert ends() == ["AU"], "a drag leaves an earlier arrow waiting"

    def zoomed_line():
        """The line, the marks and the targets are right when the board is zoomed and scrolled."""
        start, step = "() => { const v = document.getElementById('viewport'); v.scrollTo(%d, %d); }", 40
        for button, scroll in (("#zoomOutBtn", (0, 0)), ("#zoomInBtn", (60, 120))):
            load(project((), A=[100, 140], B=[400, 140], T=[100, 280], U=[400, 280]))
            page.click("#zoomLabel")
            for _ in range(3):
                page.click(button)
            page.evaluate(start % scroll)
            click(grip("A"))
            to = center("U")
            mouse.move(*to, steps=3)
            assert_line(grip("A"), to)
            assert marked() == ["U"], f"{marked()} is marked"
            page.mouse.wheel(0, step)
            page.wait_for_timeout(100)
            assert_line(grip("A"), to)
            page.keyboard.down("Control")
            page.mouse.wheel(0, -100)
            page.keyboard.up("Control")
            page.wait_for_timeout(100)
            assert_line(grip("A"), to)
            click("U")
            page.keyboard.press("Escape")
            drag(grip("T"), *(b - a for a, b in zip(grip("T"), center("B"))))
            assert ends() == ["AU", "TB"], f"connecting when zoomed gives {ends()}"

    def double_clicks():
        def twice(point):
            click(point, click_count=2, delay=20)

        def tab(name):
            return page.evaluate("""async (id) => { const r = (await import('./src/graph/board.js')).graphObjects.get(id)
                .notTabEl.getBoundingClientRect(); return [r.left + 12, r.top + r.height / 2]; }""", name)

        before = graph()
        for find, sides in ((lambda: center("U"), {"U": "left"}), (lambda: tab("U"), {})):
            earlier = graph()
            click(grip("A"))
            twice(find())
            assert ends() == [] and not_sides() == sides, f"a double-click gives {ends()} and {not_sides()}"
            assert waiting() == [], "an arrow still waits after a double-click"
            after = graph()
            page.click("#undoBtn")
            assert graph() == earlier, "one undo does not go back to before the double-click"
            page.click("#redoBtn")
            assert graph() == after, "redo is not exact"
        page.click("#undoBtn")
        page.click("#undoBtn")
        assert graph() == before and no_undo_step(), "double-clicks left another undo step"

        # A rename that is cancelled leaves nothing, and what could be redone still can.
        click(grip("T"))
        twice(center("B"))
        page.press(".inline-rename-input", "Escape")
        assert graph() == before and no_undo_step() and waiting() == [], "a cancelled rename left something"
        assert page.is_enabled("#redoBtn"), "a cancelled rename removed what could be redone"
        click(grip("T"))
        twice(center("B"))
        page.fill(".inline-rename-input", "ready")
        page.press(".inline-rename-input", "Enter")
        assert ends() == [] and graph() != before, "the rename did not work"
        page.click("#undoBtn")
        assert graph() == before and no_undo_step(), "a rename is not one undo step"

        # An arrow from an earlier click is not part of the double-click.
        click(grip("A"))
        click("U")
        page.wait_for_timeout(700)
        twice(center("U"))
        assert ends() == ["AU"] and not_sides() == {"U": "left"}, f"a later double-click gives {ends()} and {not_sides()}"
        page.click("#undoBtn")
        assert ends() == ["AU"] and not_sides() == {}, "the double-click is not one undo step"

        twice(grip("T"))
        assert not_sides() == {} and waiting() == [], "a double-click on a handle toggles NOT"
        twice(grip("A"))
        assert page.locator(".inline-rename-row").count() == 0, "a double-click on a handle renames"

    def second_press(name, dx):
        """Clicks something, then presses it again at once and moves dx. The browser may call that a double-click."""
        x, y = center(name)
        click((x, y))
        mouse.down(click_count=2)
        mouse.move(x + dx, y, steps=2)
        mouse.up(click_count=2)
        page.wait_for_timeout(50)

    def moved_second_press():
        """If the second press moves the node, it is a drag, not a double-click."""
        for zoom_out, dx in ((0, 12), (4, 5)):
            load(project())
            page.click("#zoomLabel")
            for _ in range(zoom_out):
                page.click("#zoomOutBtn")
            where = f"{dx} px at {page.inner_text('#zoomLabel')}"
            before = graph()
            click(grip("A"))
            second_press("U", dx)
            assert ends() == ["AU"] and not_sides() == {} and waiting() == ["U"], f"{where}: {ends()}, {not_sides()}, {waiting()} waits"
            assert places()["U"] != START["U"], f"{where}: the node did not move"
            page.click("#undoBtn")
            assert ends() == ["AU"] and places()["U"] == START["U"], f"{where}: the move is not one undo step"
            page.click("#undoBtn")
            assert graph() == before and no_undo_step(), f"{where}: the arrow is not one undo step"
            second_press("U", dx)
            assert not_sides() == {}, f"{where}: a drag toggles NOT"
            second_press("B", dx)
            assert page.locator(".inline-rename-row").count() == 0, f"{where}: a drag opens a rename"
            page.keyboard.press("Escape")
            second_press("U", 2)
            assert not_sides() == {"U": "left"}, f"{where}: a double-click with a small wobble does nothing"
        page.click("#zoomLabel")

    def modifier_double_click():
        before = graph()
        click(grip("A"))
        for key in ("Shift", "ControlOrMeta"):
            for name in "UB":
                page.keyboard.down(key)
                click(name, click_count=2, delay=20)
                page.keyboard.up(key)
                assert waiting() == ["A"], f"{key} and a double-click on {name} ends the waiting arrow"
                assert page.locator(".inline-rename-row").count() == 0, f"{key} and a double-click renames"
        assert graph() == before and no_undo_step(), "a double-click with a modifier changed the project"

    def handles():
        """Large enough to hit, on the bottom edge, and pressing one does not press the node."""
        for name in "AT":
            size = page.evaluate("""async (id) => { const { el, handle } = (await import('./src/graph/board.js')).graphObjects.get(id);
                const [r, n] = [handle, el].map((e) => e.getBoundingClientRect());
                return [r.width, r.height, r.left + r.width / 2 - n.left - n.width / 2, r.top + r.height / 2 - n.bottom]; }""", name)
            assert size == [24, 24, 0, 0], f"the handle's size and distance from the edge are {size}"
            look = """async (id) => { const { transform, backgroundImage, filter } =
                getComputedStyle((await import('./src/graph/board.js')).graphObjects.get(id).el);
                return [transform, backgroundImage, filter]; }"""
            before = page.evaluate(look, name)
            press(grip(name))
            page.wait_for_timeout(100)
            assert page.evaluate(look, name) == before, "pressing the handle presses the node"
            mouse.up()
            page.keyboard.press("Escape")

    def press_elsewhere():
        for start in (on_edge(0.3), on_board(330, 40)):
            mouse.move(*start)
            mouse.down()
            mouse.move(*grip("B"))
            mouse.up()
            assert waiting() == [], "an arrow was started by a press that began elsewhere"

    def wobble():
        x, y = press(grip("B"))
        mouse.move(x + 2, y + 1)
        mouse.up()
        assert waiting() == ["B"] and places()["B"] == START["B"], "a click with a small wobble is not a click"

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
    check("a click only selects", click_selects)
    check("a chain of clicks", chain)
    check("what ends a chain", chain_ends)
    check("connecting two states", two_states)
    check("connecting with a drag", drag_connect)
    check("connecting when zoomed", zoomed_line)
    page.click("#zoomLabel")
    check("double-clicks while an arrow waits", double_clicks)
    check("a second press that moves", moved_second_press)
    page.click("#zoomLabel")
    check("double-clicks with a modifier", modifier_double_click)
    check("handles", handles)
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
        for name in (".waypoint", ".node", ".not-tile", ".connect-handle"):
            style = page.evaluate("(name) => getComputedStyle(document.querySelector(name)).touchAction", name)
            assert style == "none", f"touching a {name} scrolls the board"

    check("a second waypoint", second_waypoint)
    check("deleting edges", delete_edges)
    check("touch", touch_action)

    # ---- Two-way arrows ----
    def two_way(waypoints=(), a_to_t=(), **moved):
        text = json.loads(project(a_to_t, **moved))
        text["arrows"].append({"id": "back", "startNodeId": "T", "endNodeId": "A", "waypoints": list(waypoints)})
        return json.dumps(text)

    def points(name):
        return page.evaluate("""async (id) => (await import('./src/graph/board.js')).graphObjects.get(id).visiblePath
            .getAttribute('d').slice(1).split('L').map((point) => point.split(' ').map(Number))""", name)

    def distance(one="edge", other="back"):
        """The shortest distance between two drawn arrows."""
        return page.evaluate("""async (ids) => {
            const { graphObjects } = await import('./src/graph/board.js');
            const [one, other] = ids.map((id) => {
                const path = graphObjects.get(id).visiblePath;
                return Array.from({ length: Math.ceil(path.getTotalLength() / 2) + 1 }, (_, i) => path.getPointAtLength(i * 2));
            });
            return Math.min(...one.map((p) => Math.min(...other.map((q) => Math.hypot(p.x - q.x, p.y - q.y)))));
        }""", [one, other])

    def size(name):
        return page.evaluate("async (id) => { const { width, height } = (await import('./src/graph/board.js')).graphObjects.get(id).box;"
                             "return [width, height]; }", name)

    def set_place(name, x, y):
        """Moves a node with a drag."""
        now = places()[name]
        drag(name, x - now[0], y - now[1])
        assert places()[name] == [x, y], f"{name} is at {places()[name]}"

    def apart():
        """One arrow is drawn as if it were alone, the other around both nodes, wherever the nodes are."""
        width = size("A")[0]
        far = 3200 - width  # the right edge of the board
        for a, t in (([400, 100], [400, 400]), ([400, 100], [480, 400]), ([400, 100], [300, 400]), ([400, 400], [400, 100]),
                     ([200, 200], [500, 200]), ([500, 200], [200, 200]), ([200, 200], [500, 220]), ([400, 100], [400, 180]),
                     ([200, 200], [200 + width, 240]), ([0, 100], [0, 400]), ([20, 400], [40, 100]), ([far, 100], [far, 400]),
                     ([far, 400], [far - 100, 100]), ([far, 400], [60, 100])):
            where = f"A at {a}, T at {t}"
            load(two_way(A=a, T=t))
            one_way = {}
            for name, other in (("edge", "back"), ("back", "edge")):
                page.evaluate("async (id) => (await import('./src/graph/board.js')).graphObjects.get(id).remove()", other)
                one_way[name] = points(name)
                page.click("#undoBtn")
            returning = "edge" if (a[1], a[0]) > (t[1], t[0]) else "back"
            direct = "edge" if returning == "back" else "back"
            assert points(direct) == one_way[direct], f"{where}: the direct arrow changed"
            path = points(returning)
            assert path != one_way[returning] and [path[0], path[-1]] == [one_way[returning][0], one_way[returning][-1]], f"{where}: {path}"
            assert distance() >= 15, f"{where}: the arrows are {distance()} px apart"
            assert all(value % 20 == 0 for point in path for value in point), f"{where}: off the grid: {path}"
            lane = max(((abs(p[1] - q[1]), p[0]) for p, q in zip(path, path[1:]) if p[0] == q[0]))[1]
            left, right = min(a[0], t[0]), max(a[0], t[0]) + width
            outside = left - lane if lane < left else lane - right
            assert 32 < outside <= 40 and 0 <= lane <= 3200, f"{where}: the lane is {outside} px outside the nodes, at {lane}"
            (sx, ex) = (a[0], t[0]) if returning == "edge" else (t[0], a[0])
            has_room = right + 40 <= 3200 if sx >= ex else left - 40 >= 0
            assert (lane > right) == (has_room if sx >= ex else not has_room), f"{where}: the lane is on the wrong side"

    def lane_follows():
        """The lane comes and goes with the reverse arrow, and follows the nodes."""
        def fresh():
            """What is drawn is what loading the project again would draw."""
            shown = points("edge"), points("back")
            page.evaluate("""async (json) => (await import('./src/core/project.js')).restoreGraph(json, { exact: true })""", json.dumps(graph()))
            assert shown == (points("edge"), points("back")), f"drawn differently than after loading: {shown}"

        saved = graph()
        assert all(arrow["waypoints"] == [] for arrow in saved["arrows"]) and no_undo_step(), "the lane was saved"
        lane = points("back")
        for name in ("edge", "back"):
            page.evaluate("async (id) => (await import('./src/graph/board.js')).graphObjects.get(id).remove()", name)
            assert len(points("edge" if name == "back" else "back")) < len(lane), "the lane stays without the other arrow"
            page.click("#undoBtn")
            assert points("back") == lane and graph() == saved, "undo does not bring the lane back"
        for x, y in ((300, 480), (100, 300), (60, 40), (300, 100), (20, 100)):
            set_place("T", x, y)
            fresh()
        set_place("A", 300, 400)
        fresh()
        before = points("edge"), points("back")
        press("A", -100, -180)
        page.keyboard.press("Escape")
        mouse.up()
        assert (points("edge"), points("back")) == before, "Escape does not put the lane back"
        page.evaluate("async () => (await import('./src/graph/board.js')).graphObjects.get('T').rename()")
        page.fill(".inline-rename-input", "a much longer name than before")
        page.press(".inline-rename-input", "Enter")
        assert (points("edge"), points("back")) != before, "a wider node does not move the lane"
        fresh()

    def make_two_way():
        """Connecting back draws the lane at once, and says so in the inspector."""
        click(grip("T"))
        click("A")
        page.keyboard.press("Escape")
        assert distance("edge", next(a["id"] for a in graph()["arrows"] if a["id"] != "edge")) >= 15, "the new arrow lies on the old one"

    def lane_waypoint():
        def lane_point():
            """In the middle of the longest straight part of the lane, on screen."""
            path = points("back")
            _, x, y = max((abs(p[1] - q[1]), p[0], (p[1] + q[1]) / 2) for p, q in zip(path, path[1:]) if p[0] == q[0])
            return on_board(x + 4, y + 4)

        before, lane = graph(), points("back")
        click(lane_point())
        assert selected() == ["back"] and graph() == before, "the first click does not only select"
        assert "Drawn around both nodes" in page.inner_text("#inspectorContent"), "the inspector does not explain the lane"
        click(lane_point())
        added = graph()["arrows"][1]["waypoints"]
        assert len(added) == 3 and added[0][0] == added[1][0] == added[2][0], f"the waypoints are {added}"
        on_screen = [p for p in points("back") if p != added[1]]
        assert on_screen == lane, f"the route changed from {lane} to {on_screen}"
        page.click("#undoBtn")
        assert graph() == before and points("back") == lane and no_undo_step(), "the waypoint is not one undo step"

    def own_waypoints():
        """An arrow with waypoints is drawn along them, also when it returns."""
        assert [60, 300] in points("back") and len(points("back")) <= 7, f"it is drawn along {points('back')}"
        page.evaluate("async () => (await import('./src/graph/board.js')).graphObjects.get('back').removeWaypoint(0)")
        assert distance() >= 15, "without its waypoint it does not take the lane"

    check("two-way arrows are drawn apart", apart)
    check("the lane follows the nodes", lane_follows, two_way(A=[300, 100], T=[300, 400]))
    check("making a two-way arrow", make_two_way, project((), T=[100, 400]))
    check("a waypoint on a lane", lane_waypoint, two_way(A=[300, 100], T=[300, 400]))
    check("a return arrow with waypoints", own_waypoints, two_way([[60, 300]], A=[300, 100], T=[300, 500]))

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
        page.click("#addStateBtn")
        page.fill(".add-menu input", "extra")
        page.keyboard.press("Enter")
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

    # ---- Adding ----
    def add(*what):
        """Adds states and triggers by name, and a NOT block for "!"."""
        for name in what:
            if name == "!":
                page.click("#addTriggerBtn")
                page.click(".add-menu >> text=NOT block")
                continue
            if name.startswith("S"):
                page.click("#addStateBtn")
            else:
                page.click("#addTriggerBtn")
                page.click(".add-menu >> text=Controller button")
            page.fill(".add-menu input", name)
            page.keyboard.press("Enter")

    def boxes_on_screen():
        return page.locator("#board .node, #board .not-tile").evaluate_all("""els => els.map((el) => {
            const { left, top, right, bottom } = el.getBoundingClientRect();
            return [left, top, right, bottom]; })""")

    def assert_placed(when, count, zoom=1):
        """All are on the grid and apart, and the last `count` are in view."""
        everything = boxes_on_screen()
        for i, a in enumerate(everything):
            for b in everything[:i]:
                assert (a[0] - b[2] >= 20 * zoom - 1 or b[0] - a[2] >= 20 * zoom - 1
                        or a[1] - b[3] >= 40 * zoom - 1 or b[1] - a[3] >= 40 * zoom - 1), f"{when}: {a} is too close to {b}"
        left, top, right, bottom = page.evaluate("""() => {
            const viewport = document.getElementById('viewport');
            const { left, top } = viewport.getBoundingClientRect();
            return [left, top, left + viewport.clientWidth, top + viewport.clientHeight]; }""")
        for box in everything[-count:]:
            assert box[0] >= left and box[1] >= top and box[2] <= right and box[3] <= bottom, f"{when}: {box} is out of view"
        positions = [o["position"] for o in graph()["nodes"] + graph()["notBlocks"]]
        assert all(side % 20 == 0 for position in positions for side in position), f"{when}: not on the grid: {positions}"

    def adding():
        loop = [f"{kind}{n}" for kind in "ST" for n in range(1, 6)]
        add(*loop)
        assert_placed("a loop of five states", 10)
        add("!", "!")
        assert_placed("NOT blocks", 2)
        page.evaluate("document.getElementById('viewport').scrollTo(613, 1207)")
        add("S6", "T6", "!")
        assert_placed("scrolled", 3)
        for button, zoom in (("#zoomOutBtn", 0.5), ("#zoomInBtn", 1.75)):
            page.click("#zoomLabel")
            while page.inner_text("#zoomLabel") != f"{zoom:.0%}":
                page.click(button)
            add(f"S {zoom}", f"T {zoom}", "!")
            assert_placed(f"zoom {zoom}", 3, zoom)

    def full_view():
        """The places in view run out, and each further node is scrolled into view."""
        page.click("#zoomLabel")  # back to 100%
        for n in range(1, 26):
            add(f"S{n}")
            assert_placed(f"state {n}", 1)
            if n == 8:  # more than one column
                add("T1", "T2", "T3")
                kinds = {item["id"]: item["kind"] for item in graph()["items"]}
                states, triggers = ({n["position"][0] for n in graph()["nodes"] if kinds[n["itemId"]] == kind} for kind in ("state", "trigger"))
                assert len(states) == 2 and min(states) < min(triggers) <= max(triggers) < max(states), \
                    f"states are in the columns {states}, and triggers in {triggers}"
        assert page.locator("#viewport").evaluate("el => el.scrollLeft + el.scrollTop") > 0, "the view was never full"

    empty = json.dumps({**json.loads(project()), "items": [], "nodes": [], "arrows": [], "notBlocks": []})
    check("adding in free places", adding, empty)
    check("adding when the view is full", full_view, empty)

    # ---- Fit to screen ----
    def drawn_in_view():
        """How far the drawing is from each side of the view, and the zoom."""
        return page.evaluate("""() => {
            const boxes = [...document.querySelectorAll('#board :is(.node, .not-tab, .not-tile, .edge, .start-mark)')].map((el) => el.getBoundingClientRect());
            const viewport = document.getElementById('viewport');
            const { left, top } = viewport.getBoundingClientRect();
            return [Math.min(...boxes.map((b) => b.left)) - left, Math.min(...boxes.map((b) => b.top)) - top,
                left + viewport.clientWidth - Math.max(...boxes.map((b) => b.right)),
                top + viewport.clientHeight - Math.max(...boxes.map((b) => b.bottom)),
                parseInt(document.getElementById('zoomLabel').textContent)]; }""")

    def fit():
        far = json.loads(project())
        far["nodes"][0]["position"] = [1500, 800]
        far["arrows"][0]["waypoints"] = [[3000, 900]]
        load(json.dumps(far))
        before = graph()
        page.focus("#fitBtn")
        page.keyboard.press("h")
        page.keyboard.press("f")  # the panels are still sliding
        page.wait_for_timeout(400)
        *gaps, zoom = drawn_in_view()
        assert min(gaps) >= 20 and min(gaps[0] + gaps[2], gaps[1] + gaps[3]) <= 100, f"after F the graph is {gaps} px from the sides at {zoom}%"
        assert zoom < 100, f"it fits at {zoom}%"
        page.keyboard.press("h")
        page.wait_for_timeout(400)
        page.click("#fitBtn")  # the view cannot go past the edge of the board, which is close to the START label
        *gaps, narrower = drawn_in_view()
        assert min(gaps) >= 10 and narrower < zoom, f"with the panels the graph is {gaps} px from the sides at {narrower}%"
        assert graph() == before and no_undo_step(), "fitting changed the project"

        drag("B", 60, 40)
        dx, dy = (b - a for a, b in zip(START["B"], places()["B"]))
        assert abs(dx - 6000 / narrower) <= 12 and abs(dy - 4000 / narrower) <= 12, f"a drag at {narrower}% moved the node by {(dx, dy)}"

    def fit_small():
        page.click("#zoomInBtn")
        page.evaluate("document.getElementById('viewport').scrollTo(2000, 2000)")
        page.keyboard.press("f")
        *gaps, zoom = drawn_in_view()
        assert zoom == 100 and min(gaps) >= 20, f"a small graph is {gaps} px from the sides at {zoom}%"

    def fit_empty():
        page.click("#zoomOutBtn")
        page.keyboard.press("f")
        assert page.inner_text("#zoomLabel") == "100%", f"an empty board fits at {page.inner_text('#zoomLabel')}"

    check("fit a large graph", fit)
    check("fit a small graph", fit_small)
    check("fit an empty board", fit_empty, empty)

    # ---- Organizing ----
    def organize():
        before = graph()
        page.click("#organizeBtn")
        tidy = places()
        a, t = tidy["A"], tidy["T"]
        assert t[1] - a[1] == 100, f"the next node is {t[1] - a[1]} px lower"
        assert tidy["waypoints"] == [] and page.locator(".waypoint").count() == 0, "a straight arrow has waypoints"
        for n in "ATBU":
            x, y = tidy[n]
            assert not (abs(tidy["not"][0] - x) < 100 and abs(tidy["not"][1] - y) < 100), f"the NOT block is at {n}"
        page.keyboard.press("o")  # the same again is no edit
        page.click("#undoBtn")
        assert graph() == before and no_undo_step(), "organizing is not one undo step"

    def organize_loop():
        looped = json.loads(project())
        looped["arrows"] += [{"id": f"{a}{b}", "startNodeId": a, "endNodeId": b, "waypoints": []} for a, b in ("TB", "BU", "UA")]
        load(json.dumps(looped))
        page.keyboard.press("o")
        after = graph()
        assert len(after["arrows"][3]["waypoints"]) == 2, f"the way back has {after['arrows'][3]['waypoints']}"
        assert page.locator(".waypoint").count() == 2, "the handles differ from the waypoints"
        box = page.locator(".waypoint").first.bounding_box()
        drag((box["x"] + box["width"] / 2, box["y"] + box["height"] / 2), 40, 0)
        assert graph() != after, "a new waypoint cannot be dragged"

    check("organize", organize)
    check("organize a loop", organize_loop)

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
