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


run([
    ("with the mouse", with_mouse),
    ("with the keyboard", with_keyboard),
    ("between states", between_states),
    ("use again", use_again),
    ("closing", closing),
])
