"""Browser test: every edit must be exactly one undo step.

Run from the project root: python3 tests/browser_test.py  (needs Playwright)
"""
import functools
import http.server
import pathlib
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("localhost", 0), functools.partial(QuietHandler, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()

with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    page = browser.new_page(viewport={"width": 1400, "height": 900})
    page.set_default_timeout(3000)
    errors, failures = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(f"http://localhost:{server.server_port}/idx.html")

    def snapshot():
        return page.evaluate("async () => (await import('./src/core/project.js')).serializeGraph()")

    def tab(name):
        page.click(f"[data-view-tab={name}]")

    def node(name):
        return page.locator("#board .node", has_text=name)

    def drag(locator, dx, dy):
        box = locator.bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + dx, y + dy, steps=8)
        page.mouse.up()

    def type_into(selector, text):
        page.fill(selector, text)
        page.locator(selector).blur()

    def step(label, action):
        """Runs an edit, then checks that one undo reverts it and one redo restores it."""
        try:
            before = snapshot()
            action()
            after = snapshot()
            assert after != before, "nothing changed"
            page.click("#undoBtn")
            assert snapshot() == before, "one undo did not revert it"
            page.click("#redoBtn")
            assert snapshot() == after, "redo did not restore it"
        except Exception as error:
            failures.append(f"{label}: {str(error).splitlines()[0]}")

    def add_state(name):
        page.fill("#stateName", name)
        page.click("#addStateBtn")

    step("add state", lambda: add_state("idle"))
    step("move node", lambda: drag(node("IDLE"), -250, -150))

    def add_trigger():
        page.select_option("#triggerTemplateSelect", "timer_elapsed")
        page.click("#spawnTriggerTemplateBtn")

    step("add template trigger", add_trigger)
    step("move trigger", lambda: drag(node("TIMER"), 200, 100))

    def connect():
        node("IDLE").click()
        node("TIMER").click()

    step("connect nodes", connect)

    def click_edge():
        x, y = page.evaluate("""() => {
            const path = document.querySelector('.edge-hit');
            const point = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM());
            return [point.x, point.y];
        }""")
        page.mouse.click(x, y)

    def add_waypoint():
        click_edge()  # selects the edge
        click_edge()  # adds the waypoint

    step("add waypoint", add_waypoint)
    step("move waypoint", lambda: drag(page.locator("circle.waypoint"), 30, 90))
    step("remove waypoint", lambda: page.locator("circle.waypoint").click(button="right"))
    step("toggle NOT", lambda: node("TIMER").dblclick())

    def rename():
        node("IDLE").dblclick()
        page.fill(".inline-rename-input", "ready")
        page.press(".inline-rename-input", "Enter")

    step("rename state", rename)

    def edit_parameter():
        node("TIMER").click()
        type_into("#inspectorContent input[type=number]", "7")

    step("trigger parameter", edit_parameter)
    step("add NOT block", lambda: page.click("#spawnNotBtn"))

    tab("hardware")
    step("add subsystem", lambda: page.click("#hwAddSubsystemBtn"))
    step("add sensor", lambda: page.click("#hwAddSensorBtn"))
    step("add follower", lambda: page.click("text=+ Add follower"))
    step("unit basis", lambda: page.select_option("#hwDetailPane label:has-text('Unit basis') select", "deg"))
    page.click("summary:text-is('Slot0')")
    step("config value", lambda: type_into("#hwDetailPane label:text-matches('^kP') input", "3"))
    step("add substate", lambda: page.click("text=+ Add substate"))

    tab("fsm")
    node("READY").click()
    step("assign substate", lambda: page.locator("#inspectorContent select").select_option(label="SUBSTATE 1"))

    def delete_node():
        node("TIMER").click()
        page.keyboard.press("Delete")

    step("delete node and its edge", delete_node)

    # Unsaved badge and history across save, load and import.
    badge = page.locator("#projectDirtyBadge")
    try:
        tab("saves")
        page.fill("#projectName", "test")
        page.click("#saveProjectBtn")
        assert not badge.is_visible(), "badge shown after save"
        saved = snapshot()
        tab("fsm")
        add_state("extra")
        tab("saves")
        assert badge.is_visible(), "badge hidden after an edit"
        page.click(".save-project-card >> text=Load")
        assert not badge.is_visible() and snapshot() == saved, "load did not restore a clean project"
        assert page.is_disabled("#undoBtn"), "undo still enabled after load"
        page.set_input_files("#projectImportFile", files=[
            {"name": "bad.mono.json", "mimeType": "application/json", "buffer": b"{}"}])
        page.wait_for_timeout(200)
        assert snapshot() == saved, "a bad import changed the project"
    except Exception as error:
        failures.append(f"save, load, import: {str(error).splitlines()[0]}")

    browser.close()
server.shutdown()

for problem in failures + errors:
    print("FAIL", problem)
print(f"{len(failures)} failed checks, {len(errors)} page errors")
raise SystemExit(1 if failures or errors else 0)
