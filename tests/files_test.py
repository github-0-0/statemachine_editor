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
    "format": "monophonic-project", "version": 3,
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
        assert any(row.startswith("IDLE") for row in page.locator("#statesList > *").all_inner_texts()), "the sidebar is not up to date"
        for name in ("IDLE", "SEEN"):
            page.locator("#board .node", has_text=name).click()
        page.keyboard.press("Escape")
        for view, area in (("hardware", "#hardwareView"), ("subsystems", "#subsystemsView")):
            tab(view)
            assert "null" not in page.inner_text(area), f"a label shows null in {view}"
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
            page.press("#stateName", "Enter")
            assert page.locator("#board .node", has_text=name).count() == 1, f"{name} is not on the board"
        ids = [node["id"] for node in json.loads(snapshot())["nodes"]]
        assert len(set(ids)) == 6 and HUGE_ID in ids, ids

    def broken_links():
        """Broken links are shown, and the project is the same after saving, also when it is loaded again."""
        project = copy.deepcopy(GOOD)
        project["items"] += [
            {"id": key, "kind": "trigger", "name": key.upper(), "source": "template", "templateId": "beam_break",
             "params": {"sensorId": sensor, "inverted": False}} for key, sensor in (("ask", ""), ("lost", "gone"))
        ]
        project["nodes"] += [{"id": "node-5", "itemId": "ask", "position": [400, 300], "notSide": None},
                             {"id": "node-6", "itemId": "lost", "position": [600, 300], "notSide": None}]
        shows_everywhere(project)
        titles = page.locator("#triggersList .missing-link").evaluate_all("list => list.map((el) => el.title)")
        assert titles == ["Uses a deleted sensor"], titles
        saved = snapshot()
        items = [{key: value for key, value in item.items() if key not in ("type", "machineId")}
                 for item in json.loads(saved)["items"] if item["kind"] in ("state", "trigger") and item["name"] != "DEFAULT"]
        assert items == [item for item in project["items"] if item["kind"] in ("state", "trigger")], "the items changed"
        load(saved)
        assert snapshot() == saved, "loading it again changed it"

    check("broken links", broken_links)
    check("refused files leave the board alone", refused_untouched)
    check("a huge number in a node ID", huge_node_id)

    browser.close()
server.shutdown()

for problem in failures + errors:
    print("FAIL", problem)
print(f"{len(failures)} failed checks, {len(errors)} page errors")
raise SystemExit(1 if failures or errors else 0)
