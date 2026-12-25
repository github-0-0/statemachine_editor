"""Browser test: every edit is one undo step, and saves never lose work silently.

Run from the project root: python3 tests/browser_test.py [firefox]  (needs Playwright)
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


server = Server(("localhost", 0), functools.partial(QuietHandler, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()

with sync_playwright() as playwright:
    browser = getattr(playwright, sys.argv[1] if len(sys.argv) > 1 else "chromium").launch()
    page = browser.new_page(viewport={"width": 1400, "height": 900})
    page.set_default_timeout(10000)  # Firefox can be slow when the computer is busy
    errors, failures = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    requests = []
    page.on("request", lambda request: requests.append(request.url))
    page.goto(f"http://localhost:{server.server_port}/idx.html", timeout=20000)  # the first launch can be slow

    def snapshot():
        return page.evaluate("async () => (await import('./src/core/project.js')).serializeGraph()")

    def tab(name):
        page.click(f"[data-view-tab={name}]")

    def node(name):
        return page.locator("#board .node", has_text=name)

    def handle(name):
        """The dot on a node where its arrows start."""
        return node(name).locator(".connect-handle")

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

    def check(label, action):
        try:
            action()
        except Exception as error:
            failures.append(f"{label}: {str(error).splitlines()[0]}")

    def add_state(name):
        page.click("#addStateBtn")
        page.fill(".add-menu input", name)
        page.keyboard.press("Enter")

    step("add state", lambda: add_state("idle"))
    step("move node", lambda: drag(node("IDLE"), -250, -150))

    def choose(entry):
        page.locator(".add-menu").get_by_role("button", name=entry, exact=True).click()

    def add_trigger(preset, name=None):
        page.click("#addTriggerBtn")
        choose(preset)
        if name:
            page.fill(".add-menu input", name)
        page.keyboard.press("Enter")

    def add_not_block():
        page.click("#addTriggerBtn")
        choose("NOT block")

    step("add template trigger", lambda: add_trigger("Timer elapsed"))
    step("move trigger", lambda: drag(node("TIMER"), 200, 100))

    def connect():
        handle("IDLE").click()
        node("TIMER").click()

    step("connect nodes", connect)

    def pulses(name):
        return node(name).evaluate("el => getComputedStyle(el).animationName === 'color-pulse'")

    def pulse():
        """A node pulses while an arrow waits there for its other end."""
        def click_board():
            page.mouse.click(400, 850)

        def select_edge():
            click_edge()

        def close_menu():
            click_board()
            page.keyboard.press("Escape")

        for style in ("flat", "original"):
            page.evaluate("style => { document.documentElement.dataset.style = style; }", style)
            for deselect in (close_menu, lambda: page.keyboard.press("Escape"), select_edge):
                for name in ("IDLE", "TIMER"):
                    click_board()
                    node(name).click()
                    assert not pulses(name), f"a click on {name} starts an arrow ({style})"
                    for _ in range(2):  # the second round starts from a deselected node
                        handle(name).click()
                        assert pulses(name), f"{name} does not pulse when its handle is clicked ({style})"
                        deselect()
                        assert not pulses(name), f"{name} still pulses after the arrow was cancelled"
        click_board()

    def click_edge():
        x, y = page.evaluate("""() => {
            const path = document.querySelector('.edge-hit');
            const point = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM());
            return [point.x, point.y];
        }""")
        page.mouse.click(x, y)

    check("pulse", pulse)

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
    step("add NOT block", add_not_block)

    if any("/vendor/three" in url for url in requests):
        failures.append("Three.js was loaded before a preview was needed")
    tab("hardware")
    step("add subsystem", lambda: page.click("#hwAddSubsystemBtn"))
    step("add sensor", lambda: page.click("#hwAddSensorBtn"))

    def open_hardware(name):
        page.locator(".hw-list-item .hw-item-name", has_text=name).click()

    def select_hardware():
        before = snapshot()
        assert page.locator("#hwDetailPane h3").all_inner_texts() == ["SENSOR 1"], "a new sensor is not opened"
        open_hardware("SUBSYSTEM 1")
        assert page.locator("#hwDetailPane .hw-column").count() == 2, "the editor is not split"
        assert page.locator(".hw-list-item.active").inner_text().startswith("SUBSYSTEM 1"), "the open item is not marked"
        page.wait_for_timeout(50)
        assert snapshot() == before and page.is_disabled("#redoBtn"), "selecting changed the project"

    check("select hardware", select_hardware)
    step("add follower", lambda: page.click("text=+ Add follower"))
    step("leader CAN ID", lambda: type_into("label:has-text('Leader CAN ID') input", "12"))
    step("unit basis", lambda: page.select_option("#hwDetailPane label:has-text('Unit basis') select", "deg"))
    page.click("summary:text-is('Slot0')")
    step("config value", lambda: type_into("#hwDetailPane label:text-matches('^kP') input", "3"))
    step("add substate", lambda: page.click("text=+ Add substate"))

    def config_of(name):
        items = json.loads(snapshot())["items"]
        return next(item for item in items if item["name"] == name).get("config", {})

    substates = page.locator("#hwDetailPane .subsystem", has_text="substates").first

    def param(label):
        return substates.locator(f"label:has-text('{label}') input")

    def set_param(label, value):
        param(label).fill(value)
        param(label).blur()

    step("substate template", lambda: substates.locator("select").select_option("talonfx.velocity_voltage"))
    step("substate setpoint", lambda: set_param("Setpoint (deg/s)", "90"))
    step("substate slot", lambda: set_param("Gain slot", "2"))
    step("substate FOC", lambda: param("Enable FOC").click())

    def value_limits():
        before = snapshot()
        set_param("Gain slot", "3")
        assert snapshot() == before and param("Gain slot").input_value() == "2", "slot 3 was accepted"
        type_into("#hwDetailPane label:text-matches('^kV') input", "-1")
        assert snapshot() == before, "a negative kV was accepted"
        assert page.input_value("#hwDetailPane label:text-matches('^kV') input") == "0", "kV still shows -1"

    check("value limits", value_limits)

    def port_limits():
        before = snapshot()
        for item, selector in (("SUBSYSTEM 1", "label:has-text('Leader CAN ID') input"),
                               ("SUBSYSTEM 1", ".substate-editor-row label:has-text('CAN ID') input"),
                               ("SENSOR 1", "label:has-text('DIO port') input")):
            open_hardware(item)
            type_into(selector, "63")
            assert snapshot() == before, f"{selector} accepted 63"
            assert page.input_value(selector) != "63", f"{selector} still shows 63"
        open_hardware("SUBSYSTEM 1")

    check("port limits", port_limits)

    def paste_config():
        kp = "label:text-matches('^kP') input"
        page.fill("#hwNewSubsystemName", "other")
        page.click("#hwAddSubsystemBtn")

        def set_kp(name, value):
            open_hardware(name)
            if not page.locator(kp).is_visible():
                page.click("summary:text-is('Slot0')")
            type_into(kp, value)

        def paste():
            open_hardware("OTHER")
            page.click("text=Paste config")

        open_hardware("SUBSYSTEM 1")
        page.click("text=Copy config")
        paste()
        assert config_of("OTHER") == {"Slot0.kP": 3}, "paste did not copy the config"
        set_kp("OTHER", "5")
        assert config_of("SUBSYSTEM 1") == {"Slot0.kP": 3}, "editing the paste changed the source"
        set_kp("SUBSYSTEM 1", "7")
        assert config_of("OTHER") == {"Slot0.kP": 5}, "editing the source changed the paste"
        paste()
        assert config_of("OTHER") == {"Slot0.kP": 3}, "editing the source changed the copied config"

    check("paste config", paste_config)
    open_hardware("SUBSYSTEM 1")

    tab("fsm")
    node("READY").click()
    step("assign substate", lambda: page.locator("#inspectorContent select").first.select_option(label="SUBSTATE 1"))

    def board_shapes():
        size = page.evaluate("""() => [...document.querySelectorAll('#board .node')]
            .map((el) => [el.offsetWidth % 40, el.offsetHeight, parseFloat(el.style.left) % 20])""")
        assert size and all(entry == [0, 60, 0] for entry in size), f"nodes are not centered on the grid: {size}"
        bevelled = page.evaluate("""() => CSS.supports('corner-shape', 'bevel') || ['.trigger', '.not-tile']
            .every((name) => getComputedStyle(document.querySelector(name), '::before').clipPath.startsWith('polygon'))""")
        assert bevelled, "triggers and NOT blocks have no bevel"

    def add_button():
        page.evaluate("() => { document.querySelector('#triggers').open = true; }")
        page.locator("#triggersList > *").first.hover()
        gaps = page.evaluate("""() => { const row = document.querySelector('#triggersList > *');
            const add = row.querySelector('.add-to-board');
            const boxes = [...row.children].slice([...row.children].indexOf(add)).map((el) => el.getBoundingClientRect());
            return [...boxes.slice(1).map(({ left }, i) => left - boxes[i].right), row.getBoundingClientRect().right - boxes.at(-1).right]; }""")
        assert len(gaps) >= 3 and all(0 < gap <= 17 for gap in gaps), f"the buttons are not side by side at the right edge: {gaps}"

    def arrow_head():
        scales = page.evaluate("() => document.querySelector('#arrow').markerUnits.baseVal !== SVGMarkerElement.SVG_MARKERUNITS_USERSPACEONUSE")
        assert not scales, "the arrowhead grows with the line, so it is huge when selected"

    def layout():
        for name in ("fsm", "hardware", "saves", "preview3d"):
            tab(name)
            page.evaluate("document.querySelectorAll('details').forEach((d) => { d.open = true; })")
            page.wait_for_timeout(300)  # sections animate open
            heights = page.evaluate("""() => [...document.querySelectorAll(
                'button:not(.side-collapsed-tab, .connect-handle), select, input:not([type=checkbox], [type=file])')]
                .filter((el) => el.offsetParent).map((el) => [el.offsetHeight, el.id || el.title || el.textContent])""")
            odd = [entry for entry in heights if entry[0] != 28]
            assert heights and not odd, f"controls in {name} are not 28px high: {odd[:5]}"
        tab("hardware")
        page.evaluate("async () => { await document.fonts.ready; }")
        cards = page.evaluate("""() => [...document.querySelectorAll('#hwDetailPane .glass')]
            .map((card) => {
                const right = card.getBoundingClientRect().right - 14;
                const clipped = [...card.querySelectorAll('button, input, select')]
                    .filter((el) => el.getBoundingClientRect().right > right).map((el) => el.title || el.value);
                return [card.offsetWidth, clipped];
            })""")
        assert cards and all(width <= 520 and not clipped for width, clipped in cards), f"wide or clipped cards: {cards}"
        tab("fsm")

    check("board shapes", board_shapes)
    check("arrow head", arrow_head)
    check("layout", layout)

    def preview():
        """The preview follows states and substates, and never changes the project."""
        def info():
            return page.evaluate("async () => (await import('./src/views/preview-view.js')).previewInfo()")

        def settled(expected):
            for _ in range(60):
                values = info()["values"]
                if values and any(abs(value - expected) < 0.001 for value in values.values()):
                    return True
                page.wait_for_timeout(50)
            return False

        tab("hardware")
        open_hardware("SUBSYSTEM 1")
        page.wait_for_selector("#hwDetailPane .preview-host canvas")
        assert info()["failure"] == "", info()["failure"]
        assert "90 deg/s" in page.inner_text("#hwDetailPane .preview-status"), "the substate is not shown"
        substates.locator("select").select_option("talonfx.position_voltage")
        page.wait_for_timeout(50)
        before = snapshot()
        param("Setpoint").fill("90")
        assert snapshot() == before, "typing changed the project before it was finished"
        assert "90 deg" in page.inner_text("#hwDetailPane .preview-status") and settled(1.5708), "typing did not move the joint"
        param("Setpoint").blur()

        tab("fsm")
        page.keyboard.press("Escape")
        node("READY").click()
        assert page.locator("#inspectorContent .preview-host canvas").count() == 1, "no preview for a state"
        assert "SUBSTATE 1, 90 deg" in page.inner_text("#inspectorContent .preview-status"), "wrong pose for the state"
        assert "OTHER: Unchanged" in page.inner_text("#inspectorContent .preview-status"), "unassigned subsystem not shown"
        page.keyboard.press("Escape")
        assert page.locator("canvas").count() == 0, "the preview stayed after deselecting"

        node("READY").click()
        tab("preview3d")
        assert page.locator("#preview3dView canvas").count() == 1 and settled(1.5708), "no preview in its tab"
        picker = page.locator("#previewStatePicker select")
        assert picker.evaluate("el => el.selectedOptions[0].text") == "READY", "the picker does not match the selected state"
        page.evaluate("document.getElementById('previewSetup').style.height = '60px'")
        page.evaluate("document.getElementById('previewSetup').scrollTop = 40")
        offset = page.locator("#previewSetup input").nth(1)
        offset.evaluate("el => { el.value = '5'; el.dispatchEvent(new Event('change', { bubbles: true })); }")
        page.wait_for_timeout(50)
        assert page.evaluate("document.getElementById('previewSetup').scrollTop") == 40, "an edit scrolled the setup list"
        assert settled(1.6581), "the offset did not move the joint"
        offset.evaluate("el => { el.value = '0'; el.dispatchEvent(new Event('change', { bubbles: true })); }")
        page.evaluate("document.getElementById('previewSetup').style.height = ''")
        before = snapshot()
        page.select_option("#previewStatePicker select", "")
        assert settled(0) and snapshot() == before, "choosing no state did not return to rest"
        tab("fsm")
        node("READY").click()

    check("preview", preview)
    tab("preview3d")
    step("3D setup", lambda: page.locator("#previewSetup select").first.select_option("linear"))
    tab("fsm")

    def deleted_links():
        warning = page.locator("#statesList .missing-link")
        assert warning.count() == 0, "warning shown for a good link"
        tab("hardware")
        page.click("#hwDetailPane button[title='Delete substate']")
        assert "READY uses a deleted substate" in page.text_content("#problemsList"), "not reported in the hardware view"
        tab("fsm")
        assert warning.count() == 1, "no warning in the sidebar"
        assert "Deleted substate" in page.locator("#inspectorContent select").first.text_content(), "not shown in the inspector"
        tab("hardware")
        page.locator("#hwSubsystemsList button[title=Delete]").first.click()
        tab("fsm")
        page.click("#inspectorContent >> text=Remove")
        assert warning.count() == 0, "removing the link left the warning"
        for _ in range(3):
            page.click("#undoBtn")
        assert warning.count() == 0, "undo did not repair the link"

    check("deleted links", deleted_links)

    def delete_node():
        node("TIMER").click()
        page.keyboard.press("Delete")

    step("delete node and its edge", delete_node)

    check("add button", add_button)

    # Unsaved badge and history across save, load, import, rename and delete.
    badge = page.locator("#projectDirtyBadge")
    dialogue = page.locator("#confirmDialogue")

    def edit(name):
        tab("fsm")
        add_state(name)
        tab("saves")

    def import_file(name, text):
        page.set_input_files("#projectImportFile", files=[
            {"name": name, "mimeType": "application/json", "buffer": text.encode()}])
        page.wait_for_timeout(200)

    def save_and_load():
        page.fill("#projectName", "test")
        page.click("#saveProjectBtn")
        assert not badge.is_visible(), "badge shown after save"
        saved = snapshot()
        edit("extra")
        edited = snapshot()
        assert badge.is_visible(), "badge hidden after an edit"
        page.click(".save-project-card >> text=Load")
        assert dialogue.is_visible(), "load did not ask before discarding edits"
        page.click("#confirmCancelBtn")
        assert snapshot() == edited and badge.is_visible(), "cancelling the load changed the project"
        assert page.is_enabled("#undoBtn"), "cancelling the load cleared undo"
        page.click(".save-project-card >> text=Load")
        page.click("#confirmOkBtn")
        assert not badge.is_visible() and snapshot() == saved, "load did not restore a clean project"
        assert page.is_disabled("#undoBtn"), "undo still enabled after load"
        page.click(".save-project-card >> text=Load")
        assert not dialogue.is_visible(), "load asked with nothing to lose"

    def imports():
        saved = snapshot()
        import_file("bad.mono.json", "{}")
        assert snapshot() == saved and not badge.is_visible(), "a bad import changed the project"
        import_file("fresh.mono.json", saved)
        assert page.input_value("#projectName") == "fresh", "import did not load"
        assert badge.is_visible(), "badge hidden for an import that is not stored"
        assert page.is_disabled("#undoBtn"), "undo still enabled after import"
        import_file("again.mono.json", saved)
        assert dialogue.is_visible(), "import did not ask before replacing an unsaved project"
        page.click("#confirmCancelBtn")
        assert page.input_value("#projectName") == "fresh", "cancelling the import changed the project"
        page.click("#saveProjectBtn")
        assert not badge.is_visible(), "badge shown after saving an import"

    def rename_and_delete():
        card = page.locator(".save-project-card", has_text="fresh")

        def rename_card(name):
            card.locator("text=Rename").click()
            page.fill(".inline-rename-input", name)
            page.press(".inline-rename-input", "Enter")

        rename_card("fresh two")
        assert page.input_value("#projectName") == "fresh two" and not badge.is_visible(), "rename left the open project behind"
        page.fill("#projectName", "typed")
        rename_card("fresh three")
        assert page.input_value("#projectName") == "typed", "rename overwrote the typed name"
        assert badge.is_visible(), "badge hidden with an unsaved name"
        page.fill("#projectName", "fresh three")
        assert not badge.is_visible(), "badge shown with the saved name"
        card.locator("text=Delete").click()
        page.click("#confirmOkBtn")
        assert badge.is_visible(), "badge hidden after deleting the open project's save"

    def loaded_layout():
        """Loading happens while the board is hidden, where nothing can be measured."""
        drawn = """() => [...document.querySelectorAll('#board .node, #board .edge')]
            .map((el) => el.getAttribute('d') ?? [el.textContent, el.offsetWidth])"""
        tab("fsm")
        # Start empty, so that nothing covers the new nodes.
        page.evaluate("async () => { const { graphObjects } = await import('./src/graph/board.js');"
                      " for (const o of [...graphObjects.values()]) if (graphObjects.has(o.id)) o.remove(); }")
        add_state("a much longer name")
        drag(node("MUCH LONGER"), -200, -150)
        add_trigger("Controller button", "long trigger name")
        drag(node("LONG TRIGGER"), 250, 200)
        page.keyboard.press("Escape")
        handle("MUCH LONGER").click()
        node("LONG TRIGGER").click()
        tab("saves")
        page.fill("#projectName", "layout")
        page.click("#saveProjectBtn")
        page.click(".save-project-card:has-text('layout') >> text=Load")
        tab("fsm")
        assert page.locator("#board .edge").count() == 1, "the arrow is missing"
        page.wait_for_timeout(100)
        for name, width in (e for e in page.evaluate(drawn) if isinstance(e, list)):
            text = page.evaluate("""name => { const el = [...document.querySelectorAll('#board .node')]
                .find((n) => n.textContent === name); return el.querySelector('.node-label').offsetWidth; }""", name)
            assert width >= text, f"{name} is {width}px wide but its label is {text}px"
        loaded = page.evaluate(drawn)
        page.evaluate("async () => { const { Node } = await import('./src/graph/node.js'); const { graphObjects } = "
                      "await import('./src/graph/board.js'); for (const o of graphObjects.values()) if (o instanceof Node) o.refreshLabel(); }")
        assert page.evaluate(drawn) == loaded, "nodes or arrows were drawn with the wrong size"

    tab("saves")
    check("save and load", save_and_load)
    if dialogue.is_visible():
        page.click("#confirmCancelBtn")
    check("import", imports)
    if dialogue.is_visible():
        page.click("#confirmCancelBtn")
    check("rename and delete saves", rename_and_delete)
    check("layout after loading", loaded_layout)

    def add_and_inspect(preset, name, params):
        add_trigger(preset)
        page.keyboard.press("Escape")
        node(name).click()
        assert page.inner_text("#inspectorContent h3") == name, "the inspector does not show it"
        shown = page.locator("#inspectorContent [data-param]").evaluate_all("rows => rows.map((row) => row.dataset.param)")
        assert shown == params, shown

    tab("fsm")
    step("add decision trigger", lambda: add_and_inspect("Decision", "DECISION", []))
    step("add distance trigger", lambda: add_and_inspect("Object near", "OBJECT NEAR", ["sensorId", "maxDistM", "debounceSec"]))

    browser.close()
server.shutdown()

for problem in failures + errors:
    print("FAIL", problem)
print(f"{len(failures)} failed checks, {len(errors)} page errors")
raise SystemExit(1 if failures or errors else 0)
