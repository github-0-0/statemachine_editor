"""Browser test: odd project files load without breaking a view, or are refused with the board untouched.

Run from the project root: python3 tests/files_test.py [firefox]  (needs Playwright)
"""
import copy
import functools
import http.server
import json
import pathlib
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
HUGE_ID = "node-99999999999999999999"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # keeps connections open, instead of a new one for each of the app's many files

    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128  # with the usual 5, the browser is refused when it asks for many files at once


GOOD = {
    "format": "monophonic-project", "version": 2,
    "items": [
        {"id": "arm", "kind": "subsystem", "name": "ARM", "port": 1, "substates": [
            {"id": "up", "name": "UP", "source": "template", "templateId": "talonfx.position_voltage",
             "params": {"setpoint": 1, "enableFOC": True, "feedforward": 0, "slot": 0}}]},
        {"id": "beam", "kind": "sensor", "name": "BEAM", "port": 0, "deviceType": "DIO_DIGITAL_INPUT"},
        {"id": "idle", "kind": "state", "name": "IDLE", "assignments": {"arm": "up"}},
        {"id": "seen", "kind": "trigger", "name": "SEEN", "source": "custom", "symbol": "isSeen"},
    ],
    "nodes": [
        {"id": "node-1", "itemId": "idle", "position": [100, 100], "notSide": None},
        {"id": "node-2", "itemId": "seen", "position": [100, 300], "notSide": None},
    ],
    "arrows": [{"id": "arrow-3", "startNodeId": "node-1", "endNodeId": "node-2", "waypoints": [[200, 220]]}],
    "notBlocks": [{"id": "not-block-4", "position": [400, 100]}],
}
ARM, BEAM, IDLE, SEEN = range(4)


def changed(index, **fields):
    project = copy.deepcopy(GOOD)
    project["items"][index].update(fields)
    return project


def placed(node, waypoint, not_block):
    project = copy.deepcopy(GOOD)
    project["nodes"][0]["position"] = node
    project["arrows"][0]["waypoints"] = [waypoint]
    project["notBlocks"][0]["position"] = not_block
    return project


server = Server(("localhost", 0), functools.partial(QuietHandler, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()

with sync_playwright() as playwright:
    browser = getattr(playwright, sys.argv[1] if len(sys.argv) > 1 else "chromium").launch()
    page = browser.new_page(viewport={"width": 1400, "height": 900})
    page.set_default_timeout(10000)
    errors, failures = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(f"http://localhost:{server.server_port}/idx.html", timeout=20000)  # the first launch can be slow

    def snapshot():
        return page.evaluate("async () => (await import('./src/core/project.js')).serializeGraph()")

    def tab(name):
        page.click(f"[data-view-tab={name}]")

    def load(project):
        """Imports a project from the Saves tab, where the board is hidden, and returns the message."""
        tab("saves")
        text = project if isinstance(project, str) else json.dumps(project)
        page.evaluate("document.getElementById('statusBannerText').textContent = ''")
        page.set_input_files("#projectImportFile", files=[
            {"name": "odd.mono.json", "mimeType": "application/json", "buffer": text.encode()}])
        page.wait_for_function("""() => document.getElementById('statusBannerText').textContent
            || document.getElementById('confirmDialogue').open""")
        if page.locator("#confirmDialogue[open]").count():
            page.click("#confirmOkBtn")
            page.wait_for_function("() => document.getElementById('statusBannerText').textContent")
        return page.inner_text("#statusBannerText")

    def positions():
        graph = json.loads(snapshot())
        return graph["nodes"][0]["position"], graph["arrows"][0]["waypoints"][0], graph["notBlocks"][0]["position"]

    def check(label, action):
        seen = len(errors)
        try:
            action()
            assert len(errors) == seen, f"page error: {errors[seen]}"
        except Exception as error:
            failures.append(f"{label}: {str(error).splitlines()[0]}")
        del errors[seen:]

    def shows_everywhere(project):
        assert load(project) == 'Loaded "odd".', "it was not loaded"
        tab("fsm")
        assert page.locator("#statesList > *").all_inner_texts()[0].startswith("IDLE"), "the sidebar is not up to date"
        for name in ("IDLE", "SEEN"):
            page.locator("#board .node", has_text=name).click()
        page.keyboard.press("Escape")
        tab("hardware")
        for name in ("BEAM", "ARM"):
            page.locator("#hardwareView .hw-item-name", has_text=name).click()
        assert "null" not in page.inner_text("#hwDetailPane"), "a label shows null"
        tab("preview3d")

    odd = {f"{field} null on item {index}": changed(index, **{field: None}) for index in (ARM, BEAM, IDLE, SEEN)
           for field in ("assignments", "params", "substates", "followers", "config")}
    odd |= {f"unit {unit}": changed(ARM, unitBasis=unit) for unit in ("furlong", "constructor", "__proto__", None)}
    odd |= {"unit object": changed(ARM, unitBasis={"toString": 1, "valueOf": 1}),
            "3D setup as text": changed(ARM, visualization="text"),
            "params on a state": changed(IDLE, params={"sensorId": 5}),
            "empty assignment": changed(IDLE, assignments={"arm": ""})}
    for label, project in odd.items():
        check(label, lambda: shows_everywhere(project))

    def refused_untouched():
        load(GOOD)
        before = snapshot()
        deep = json.dumps(changed(IDLE, extra="HERE")).replace('"HERE"', "[" * 5000 + "]" * 5000)
        substate = {**GOOD["items"][ARM]["substates"][0], "templateId": ["talonfx.position_voltage"]}
        for project, problem in [(deep, "it is nested too deeply"), (changed(ARM, substates=[substate]), "template of UP")]:
            message = load(project)
            assert message == f"That project could not be read. Invalid project: {problem}", message[:200]
            assert snapshot() == before, f"the board changed: {problem}"

    def huge_node_id():
        project = copy.deepcopy(GOOD)
        project["nodes"][0]["id"] = project["arrows"][0]["startNodeId"] = HUGE_ID
        load(project)
        tab("fsm")
        for name in ("ONE", "TWO", "THREE"):
            page.fill("#stateName", name)
            page.click("#addStateBtn")
            assert page.locator("#board .node", has_text=name).count() == 1, f"{name} is not on the board"
        ids = [node["id"] for node in json.loads(snapshot())["nodes"]]
        assert len(set(ids)) == 5 and HUGE_ID in ids, ids

    def off_the_board():
        # The board is 3200 x 3900. A node is at least 40 x 60, a NOT block is 60 x 60.
        for given, expected in [
            (([-5000, -5000], [-260, -20], [-20, 40]), ([0, 0], [0, 0], [0, 40])),
            (([1e308, 1e308], [3300, 4020], [3200, 3900]), ([3160, 3840], [3200, 3900], [3140, 3840])),
            (([1234567, 200], [1e308, 5], [5, -1e308]), ([3160, 200], [3200, 0], [0, 0])),
        ]:
            load(placed(*given))
            assert positions() == expected, f"{given} became {positions()}"

    def on_the_board():
        for given in [([0, 0], [0, 0], [0, 0]), ([3160, 3840], [3200, 3900], [3140, 3840]), ([3100, 60], [3180, 20], [20, 3820])]:
            project = placed(*given)
            project["items"][IDLE]["name"] = "A LONG NAME THAT STICKS OUT"
            for version in (project, {key: value for key, value in project.items() if key not in ("format", "version")}):
                load(version)
                assert positions() == given, f"{given} moved to {positions()}"

    def decisions_and_requests():
        """Broken links are shown, and the project is the same after saving, also when it is loaded again."""
        project = copy.deepcopy(GOOD)
        project["items"] += [
            {"id": "level", "kind": "decision", "name": "LEVEL", "options": [{"id": "l3", "name": "L3"}], "defaultOptionId": "gone"},
            {"id": "score", "kind": "request", "name": "SCORE", "remember": False},
            {"id": "at", "kind": "trigger", "name": "AT L4", "source": "template", "templateId": "decision_is",
             "params": {"decisionId": "level", "optionId": "gone"}},
            {"id": "ask", "kind": "trigger", "name": "ASK", "source": "template", "templateId": "requested",
             "params": {"requestId": "gone"}},
        ]
        project["nodes"] += [{"id": "node-5", "itemId": "at", "position": [400, 300], "notSide": None},
                             {"id": "node-6", "itemId": "ask", "position": [600, 300], "notSide": None}]
        shows_everywhere(project)
        tab("fsm")
        for name in ("AT L4", "ASK"):
            page.locator("#board .node", has_text=name).click()
        page.keyboard.press("Escape")
        titles = page.locator("#triggersList .missing-link").evaluate_all("list => list.map((el) => el.title)")
        assert titles == ["Uses a deleted option of LEVEL", "Uses a deleted request"], titles
        saved = snapshot()
        items = [{key: value for key, value in item.items() if key != "type"} for item in json.loads(saved)["items"]]
        assert items == project["items"], "the items changed"
        load(saved)
        assert snapshot() == saved, "loading it again changed it"

    check("decisions and requests", decisions_and_requests)
    check("refused files leave the board alone", refused_untouched)
    check("a huge number in a node ID", huge_node_id)
    check("positions off the board", off_the_board)
    check("positions at the edge", on_the_board)

    browser.close()
server.shutdown()

for problem in failures + errors:
    print("FAIL", problem)
print(f"{len(failures)} failed checks, {len(errors)} page errors")
raise SystemExit(1 if failures or errors else 0)
