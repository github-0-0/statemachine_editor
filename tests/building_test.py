"""Browser test: building a path on the board, with the menu that adds what comes next. Each check starts on a new page.

Run from the project root: python3 tests/building_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
"""
import json
import sys

sys.dont_write_bytecode = True
from pages import *

menu = lambda: page.is_visible(".add-menu")
is_new = lambda: page.is_disabled("#undoBtn")


def arrows():
    """Every arrow on the board, as 'FROM > TO'."""
    data = json.loads(snapshot())
    name_of = {n["id"]: next(i["name"] for i in data["items"] if i["id"] == n["itemId"]) for n in data["nodes"]}
    return sorted(f"{name_of[a['startNodeId']]} > {name_of[a['endNodeId']]}" for a in data["arrows"])


def type_name(name):
    page.keyboard.type(name)
    page.keyboard.press("Enter")


def choose(text):
    page.locator(".add-menu").get_by_role("button", name=text, exact=True).click()


def pull_from(name, x, y):
    """Drags an arrow from a node to a place in the window."""
    box = node(name).locator(".connect-handle").bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.mouse.move(x, y, steps=6)
    page.mouse.up()


def middle(name):
    box = node(name).bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def with_mouse():
    start()
    page.mouse.dblclick(660, 150)
    type_name("idle")
    pull_from("IDLE", 670, 300)
    choose("Controller button")
    type_name("go")
    page.mouse.click(660, 450)  # the arrow waits at GO
    type_name("run")
    assert names() == {"IDLE", "GO", "RUN"} and arrows() == ["GO > RUN", "IDLE > GO"], f"{names()} {arrows()}"
    assert middle("IDLE")[0] == middle("GO")[0] == middle("RUN")[0], "the path is not straight"
    assert page.inner_text("#inspectorContent h3") == "RUN", "the settings of the new state are not open"
    for left in ({"IDLE", "GO"}, {"IDLE"}, set()):
        page.click("#undoBtn")
        assert names() == left, f"one undo leaves {names()}"
    assert is_new(), "there are more undo steps than nodes"


def with_keyboard():
    start()
    page.locator("#viewport").focus()
    page.keyboard.press("n")
    type_name("idle")
    page.keyboard.press("n")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    page.keyboard.press("Enter")  # keeps the name
    page.keyboard.press("n")
    type_name("run")
    assert arrows() == ["BEAM BREAK > RUN", "IDLE > BEAM BREAK"], arrows()


def between_states():
    start(project(("IDLE", "state", 200, 100), ("RUN", "state", 200, 500)))
    pull_from("IDLE", *middle("RUN"))
    choose("Timer elapsed")
    type_name("wait")
    assert arrows() == ["IDLE > WAIT", "WAIT > RUN"], arrows()
    assert middle("IDLE")[1] < middle("WAIT")[1] < middle("RUN")[1], "the trigger is not between the states"
    page.click("#undoBtn")
    assert arrows() == [] and is_new(), "the trigger and its arrows are not one undo step"


def use_again():
    spare = {"id": "spare", "kind": "state", "name": "SPARE"}
    start(project(("IDLE", "state", 100, 100), ("WAIT", "trigger", 600, 100), items=[spare]))
    pull_from("IDLE", 380, 400)
    choose("WAIT")
    assert node("WAIT").count() == 2 and arrows() == ["IDLE > WAIT"], "the trigger has no second copy"
    page.mouse.click(500, 600)
    choose("SPARE")
    assert arrows() == ["IDLE > WAIT", "WAIT > SPARE"], arrows()


def closing():
    start(project(("IDLE", "state", 100, 100)))
    before = snapshot()
    pull_from("IDLE", 380, 400)
    page.keyboard.press("Escape")
    assert not menu() and snapshot() == before and is_new(), "Escape adds something"
    pull_from("IDLE", 380, 400)
    page.mouse.click(800, 600)
    assert not menu() and page.locator(".pulse").count() == 0 and snapshot() == before, "a click outside does not close the menu"
    page.mouse.dblclick(800, 400)
    type_name("idle")
    assert menu() and page.is_visible("#statusBanner:has-text('already exists')"), "a name that is taken closes the menu"
    page.keyboard.type("run")
    page.mouse.click(800, 700)
    assert names() == {"IDLE", "IDLERUN"} or names() == {"IDLE", "RUN"}, f"the typed name is lost: {names()}"
    page.mouse.dblclick(800, 200)
    page.keyboard.press("ControlOrMeta+z")  # belongs to the empty field
    page.click("#undoBtn")
    assert not menu() and names() == {"IDLE"}, "undo does not work with the menu open"


def to_finish():
    """What is missing is listed and marked, a click goes there, and each thing disappears when it is done."""
    beam = {"id": "beam", "kind": "sensor", "name": "BEAM", "port": 0, "deviceType": "DIO_DIGITAL_INPUT"}
    start(project(items=[beam]))
    texts = lambda: page.locator("#problemsList button").all_text_contents()
    marks = lambda name: node(name).locator(".issue-mark").count()
    assert not page.is_visible("#problems"), "a new project is unfinished"
    pull_from("DEFAULT", 500, 300)
    choose("Beam break")
    type_name("seen")
    page.keyboard.press("Escape")
    assert texts() == ["SEEN: choose a sensor", "SEEN leads nowhere yet"] and marks("SEEN") == 1 and not marks("DEFAULT"), texts()
    before = snapshot()
    page.click("#problemsBtn")
    page.locator("#problemsList button").first.click()
    page.locator("#inspectorContent select:focus").select_option(label="BEAM")
    page.locator("#problemsList button", has_text="leads nowhere").click()
    assert page.evaluate("document.activeElement.getAttribute('aria-label')") == "Connect trigger SEEN", "the dot has no focus"
    page.keyboard.press("n")
    type_name("run")
    assert texts() == ["RUN leads nowhere yet"], texts()
    tab("hardware")
    assert page.is_visible("#problemsBtn") and not page.is_visible("#problemsList"), "the list stays open over another tab"


def default_state():
    """Every state machine has its state DEFAULT on the board. Nothing removes or renames it."""
    start()
    default = node("DEFAULT")
    refused = lambda: page.is_visible("#statusBanner:has-text('DEFAULT stays as it is')")
    assert default.locator(".start-mark").is_visible() and page.is_visible("#boardGuide"), "a new project does not start with DEFAULT and the guide"
    assert page.locator("#statesList button[title=Delete], #statesList button[title=Rename]").count() == 0, "the list offers to change it"
    before = snapshot()
    for attempt in (lambda: page.keyboard.press("Delete"), lambda: page.keyboard.press("F2"),
                    lambda: default.click(button="right"), lambda: default.locator(".node-label").dblclick()):
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")  # closes the message
        default.click()
        attempt()
        assert refused() and snapshot() == before and default.is_visible(), "DEFAULT can be changed, or the editor does not say why not"
    add_state("default")
    assert page.is_visible("#statusBanner:has-text('already exists')"), "there can be two"
    page.fill("#stateName", "")
    add_state("run")
    assert not page.is_visible("#boardGuide"), "the guide stays"
    page.keyboard.press("Escape")
    default.click()
    node("RUN").click(modifiers=["Shift"])
    page.keyboard.press("Delete")
    assert names() == {"RUN"} and page.locator("#board .node").count() == 1 and not page.is_visible("#statusBanner"), "the rest of a selection stays"


def buttons():
    """A button is chosen from a list. A name from an old file stays until another one is chosen."""
    wrong = {"id": "go", "kind": "trigger", "name": "GO", "source": "template", "templateId": "button",
             "params": {"controllerPort": 0, "buttonName": "leftBumpr", "debounceSec": 0}}
    text = json.loads(project(("IDLE", "state", 100, 100), items=[wrong]))
    text["nodes"].append({"id": "go-node", "itemId": "go", "position": [400, 100], "notSide": None})
    start(json.dumps(text))
    node("GO").click()
    dropdown = page.locator("#inspectorContent [data-param=buttonName] select")
    assert dropdown.input_value() == "leftBumpr" and is_new(), "the old name is lost"
    dropdown.select_option(label="Left bumper")
    assert item("GO")["params"]["buttonName"] == "leftBumper" and dropdown.locator("option", has_text="leftBumpr").count() == 0, "the old name stays"


run([
    ("with the mouse", with_mouse),
    ("with the keyboard", with_keyboard),
    ("between states", between_states),
    ("use again", use_again),
    ("closing", closing),
    ("to finish", to_finish),
    ("default state", default_state),
    ("buttons", buttons),
])
