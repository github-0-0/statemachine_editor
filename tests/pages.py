"""What the tests that open a new page for each check have in common: a server, a browser and shorthands."""
import functools
import http.server
import json
import pathlib
import sys
import threading
import time

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
arguments = sys.argv[1:]
BROWSER = "firefox" if "firefox" in arguments else "chromium"
WORDS = " ".join(a for a in arguments if a not in ("firefox", "chromium") and not a.startswith("--"))
sys.stdout.reconfigure(errors="backslashreplace")


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # keeps connections open, instead of a new one for each of the app's many files

    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128  # with the usual 5, the browser is refused when it asks for many files at once

    def handle_error(self, request, client_address):
        if not isinstance(sys.exc_info()[1], ConnectionError):  # closing a page drops its connections
            super().handle_error(request, client_address)


server = Server(("localhost", 0), functools.partial(QuietHandler, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()


class CurrentPage:
    """Stands for the page that the running check opened last."""
    current = None

    def __getattr__(self, name):
        return getattr(self.current, name)


playwright = sync_playwright().start()
browser = getattr(playwright, BROWSER).launch()
page = CurrentPage()
errors, failures = [], []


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


def right_click(target, entry):
    """Right-clicks something and presses this entry in the menu."""
    target.click(button="right")
    page.get_by_role("menuitem", name=entry, exact=True).click()


def delete_node(target):
    """Selects a node on the board and deletes it with the Delete key."""
    target.click()
    page.keyboard.press("Delete")


def rename_on_board(target):
    """Opens the field for the new name of a node on the board."""
    right_click(target, "Rename")


def choose(text):
    """Presses this entry in the open menu."""
    page.locator(".add-menu").get_by_role("button", name=text, exact=True).click()


def add_state(name):
    page.fill("#stateName", name)
    page.press("#stateName", "Enter")


def add_trigger(preset, name=None):
    """Without a name, it gets the one that the menu suggests."""
    page.click("#addTriggerBtn")
    choose(preset)
    if name:
        page.fill(".add-menu input", name)
    page.keyboard.press("Enter")


def add_not_block():
    page.click("#addTriggerBtn")
    choose("NOT block")


def row_button(row, title):
    """This button of the first such row in the left panel that has it."""
    button = f"button[title='{title}']"
    return page.locator(row, has=page.locator(button)).first.locator(button)


def project(*nodes, items=()):
    """A project with these (name, kind, x, y) nodes. The first node is always node-1."""
    kinds = {"state": {}, "trigger": {"source": "template", "templateId": "timer_elapsed", "params": {"durationSec": 1}}}
    return json.dumps({
        "format": "monophonic-project", "version": 3, "arrows": [], "notBlocks": [],
        "items": [{"id": f"item-{name}", "kind": kind, "name": name, **kinds[kind]} for name, kind, _, _ in nodes] + list(items),
        "nodes": [{"id": f"node-{i}", "itemId": f"item-{name}", "position": [x, y], "notSide": None}
                  for i, (name, _, x, y) in enumerate(nodes, 1)]})


def choose_file(name, text):
    page.set_input_files("#projectImportFile", files=[
        {"name": name, "mimeType": "application/json", "buffer": text.encode()}])


def prepare(new_page):
    # Every new page would fetch the lettering again.
    new_page.route(lambda url: url.startswith("https://fonts."), lambda route: route.abort())
    new_page.set_default_timeout(10000)  # Firefox can be slow when the computer is busy
    new_page.on("pageerror", lambda error: errors.append(str(error)))
    new_page.goto(f"http://localhost:{server.server_port}/idx.html", timeout=60000)
    new_page.wait_for_selector("#inspectorContent p")  # the app has started


def reload_page():
    """Reloads and waits until the app has started. The open tab stays, so the inspector can be hidden."""
    page.reload(timeout=60000)
    page.wait_for_selector("#inspectorContent p", state="attached")


def start(text=None):
    if page.current:
        page.context.close()
    page.current = browser.new_context(viewport={"width": 1400, "height": 900}).new_page()
    prepare(page)
    if text:
        choose_file("start.mono.json", text)
        page.wait_for_selector("#statusBanner.visible:has-text('Loaded')")


def item(name):
    return next((item for item in json.loads(snapshot())["items"] if item["name"] == name), None)


def motor(name):
    return next((item for item in json.loads(snapshot())["items"] if item["kind"] == "motor" and item["name"] == name), None)


def type_unfinished(field, text):
    """Types like a person who has not left the field yet."""
    field.click()
    field.press("ControlOrMeta+a")
    page.keyboard.type(text)


def click_empty_board():
    page.mouse.click(400, 850)



TWO_NODES = project(("WAIT", "trigger", 100, 100), ("IDLE", "state", 100, 300))
SUBSYSTEM = {"id": "arm", "kind": "subsystem", "name": "ARM", "port": 1, "canBus": "rio", "substates": [
    {"id": f"s{i}", "name": f"S{i}", "source": "template", "templateId": "talonfx.position_voltage",
     "params": {"setpoint": 70, "enableFOC": True, "feedforward": 0, "slot": 0}} for i in range(8)]}


badge = lambda: page.is_visible("#projectDirtyBadge")
question = lambda: page.inner_text("#confirmMessage") if page.is_visible("#confirmDialogue") else None


def card(name):
    return page.locator(".save-project-card", has=page.locator(f"strong:text-is('{name}')"))


def banner(text):
    page.wait_for_selector(f"#statusBanner.visible:has-text('{text}')")


def save_as(name):
    tab("saves")
    page.fill("#projectName", name)
    page.click("#saveProjectBtn")


def edit(name):
    tab("fsm")
    add_state(name)
    tab("saves")


def names():
    """The names of everything that was added: not the state machines, nor the state DEFAULT that each of them has."""
    return {item["name"] for item in json.loads(snapshot())["items"] if item["kind"] != "machine" and item["name"] != "DEFAULT"}


def wait_until(condition, message):
    for _ in range(100):
        if condition():
            return
        page.wait_for_timeout(30)
    raise AssertionError(message)


def rename_card(old, new):
    card(old).locator("text=Rename").click()
    page.fill(".inline-rename-input", new)
    page.press(".inline-rename-input", "Enter")


def run(checks):
    """Runs the checks whose name contains the words on the command line, and ends the program."""
    chosen = [check for check in checks if WORDS in check[0]]
    for label, action in chosen:
        started = time.monotonic()
        try:
            action()
        except Exception as error:
            failures.append(f"{label}: {(str(error) or repr(error)).splitlines()[0]}")
        if "--times" in arguments:
            print(f"{time.monotonic() - started:5.1f} s  {label}")
    browser.close()
    playwright.stop()
    server.shutdown()
    for problem in failures + errors:
        print("FAIL", problem)
    print(f"{pathlib.Path(sys.argv[0]).name}: {len(chosen)} checks, {len(failures)} failed, {len(errors)} page errors")
    raise SystemExit(1 if failures or errors or not chosen else 0)
