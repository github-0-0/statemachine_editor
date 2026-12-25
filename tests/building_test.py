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


def from_left_panel():
    """+ State and + Trigger add a loose node or NOT block. Each is one undo step, and the button has the focus again."""
    spare = {"id": "spare", "kind": "state", "name": "SPARE"}
    start(project(("IDLE", "state", 100, 100), items=[spare]))
    focused = lambda: page.evaluate("document.activeElement.id")
    title = lambda: page.inner_text("#inspectorContent h3")
    page.focus("#addStateBtn")
    before = snapshot()
    for name in ("one", "two", "three"):
        page.keyboard.press("Enter")
        type_name(name)
        assert title() == name.upper() and focused() == "addStateBtn", f"after adding {name}, {title()} is open and {focused()} has the focus"
    for _ in range(3):
        page.keyboard.press("ControlOrMeta+z")
    assert snapshot() == before and is_new(), "three states are not three undo steps"

    loose = lambda: len(json.loads(snapshot())["notBlocks"])
    entries = (("#addTriggerBtn", "Timer elapsed", "wait", lambda: title() == "WAIT" and item("WAIT")["templateId"] == "timer_elapsed"),
               ("#addTriggerBtn", "Custom code", "", lambda: title() == "CUSTOM" and item("CUSTOM")["source"] == "custom"),
               ("#addTriggerBtn", "NOT block", None, lambda: loose() == 1 and page.locator(".not-tile.selected").count() == 1),
               ("#addTriggerBtn", "WAIT", None, lambda: title() == "WAIT" and node("WAIT").count() == 2),
               ("#addStateBtn", "SPARE", None, lambda: title() == "SPARE" and node("SPARE").count() == 1))
    for opener, entry, name, is_added in entries:
        before = snapshot()
        node("IDLE").locator(".connect-handle").click()
        page.click(opener)
        assert page.locator(".pulse").count() == 0, "an arrow still waits behind the menu"
        choose(entry)
        if name is not None:
            type_name(name)
        assert is_added() and arrows() == [], f"{entry} is not added, selected and loose"
        assert not menu() and "#" + focused() == opener, f"after {entry}, {focused()} has the focus"
        after = snapshot()
        page.click("#undoBtn")
        assert snapshot() == before, f"{entry} is not one undo step"
        page.click("#redoBtn")
        assert snapshot() == after, f"redo does not restore {entry}"
    pull_from("IDLE", 380, 700)
    assert page.locator(".add-menu button", has_text="NOT block").count() == 0, "a NOT block is offered after an arrow"


def assert_closed_by_undo(opener):
    assert not menu(), "undo leaves the menu open with an outdated list"
    assert page.get_attribute(opener, "aria-expanded") == "false", f"{opener} still says that its menu is open"
    assert page.evaluate("'#' + document.activeElement.id") == opener, "undo loses the focus"


def undo_a_removal():
    """Undo puts a state back on the board and closes the menu that still offers it."""
    start(project(("IDLE", "state", 100, 100)))
    before = snapshot()
    node("IDLE").locator(".node-label").click()
    page.keyboard.press("Delete")
    page.focus("#addStateBtn")
    page.keyboard.press("Enter")
    page.keyboard.type("typed")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    assert page.evaluate("document.activeElement.textContent") == "IDLE", "IDLE is not offered"
    page.keyboard.press("ControlOrMeta+z")
    assert snapshot() == before, "undo does more than putting IDLE back"
    assert_closed_by_undo("#addStateBtn")


def undo_an_addition():
    """Undo removes a trigger and closes the menu that still offers it. So does redo."""
    start(project(("IDLE", "state", 100, 100)))
    add_trigger("Decision", "want")
    for key in ("z", "y"):
        page.focus("#addTriggerBtn")
        page.keyboard.press("Enter")
        page.keyboard.press(f"ControlOrMeta+{key}")
        assert node("WANT").count() == (key == "y"), f"Ctrl+{key} does not work in the menu"
        assert_closed_by_undo("#addTriggerBtn")


def panel_buttons():
    """A second click on + State or + Trigger closes its menu, and a click on the other one switches."""
    start(project(*[(f"S{i}", "state", 300 * (i % 5), 150 * (i // 5)) for i in range(40)]))
    focused = lambda: page.evaluate("document.activeElement.id")
    expanded = lambda: [page.get_attribute(button, "aria-expanded") for button in ("#addStateBtn", "#addTriggerBtn")]
    is_open = lambda heading: page.locator(".add-menu-heading").first.text_content() == heading
    place = page.locator("#addStateBtn").bounding_box()
    page.locator("#leftSide .side-content").evaluate("el => el.scrollTo(0, 400)")
    assert page.locator("#leftSide .side-content").evaluate("el => el.scrollTop") == 400, "the list does not scroll"
    assert page.locator("#addStateBtn").bounding_box() == place, "the buttons scroll with the list"
    assert expanded() == ["false", "false"], expanded()
    page.click("#addStateBtn")
    assert is_open("New state") and expanded() == ["true", "false"], expanded()
    page.click("#addTriggerBtn")
    assert is_open("New trigger") and expanded() == ["false", "true"], expanded()
    page.set_viewport_size({"width": 1024, "height": 600})
    wait_until(lambda: not menu(), "the menu stays where its button was")
    assert expanded() == ["false", "false"], expanded()
    page.click("#addTriggerBtn")
    box, button = page.locator(".add-menu").bounding_box(), page.locator("#addTriggerBtn").bounding_box()
    assert button["y"] + button["height"] <= box["y"] and box["y"] + box["height"] <= 600, f"the menu is at {box}"
    page.click("#addTriggerBtn")
    assert not menu() and expanded() == ["false", "false"], "a second click does not close it"
    page.click("#addTriggerBtn")
    page.keyboard.press("Escape")
    assert not menu() and focused() == "addTriggerBtn" and expanded() == ["false", "false"], f"Escape leaves the focus at {focused()}"
    page.keyboard.down("Enter")
    page.keyboard.down("Enter")  # held down
    page.keyboard.up("Enter")
    assert is_open("New trigger"), "holding Enter chooses something"
    tab("hardware")
    assert not menu() and expanded() == ["false", "false"], "the menu stays open over another tab"
    tab("fsm")
    assert is_new(), "opening and closing the menus changes the project"

    for name, press in (("one", lambda: page.click("#addStateBtn")), ("two", lambda: page.click("#addTriggerBtn")),
                        ("three", lambda: page.locator("#statesList .scrolling-name").first.click())):
        page.click("#addStateBtn")
        page.keyboard.type(name)
        press()
        assert item(name.upper()), f"the typed name {name} is lost"
        assert menu() == (name == "two"), f"after {name}, the menu is {'open' if menu() else 'closed'}"
        if menu():
            page.keyboard.press("Escape")
    assert page.inner_text("#inspectorContent h3") == "DEFAULT" and focused() != "addStateBtn", "adding takes the click from the row"
    page.click("#toggleLeftSide")
    assert not page.is_visible("#addStateBtn"), "the collapsed panel shows the buttons"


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
    page.keyboard.press("Escape")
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
    ("from the left panel", from_left_panel),
    ("undo of a removal", undo_a_removal),
    ("undo of an addition", undo_an_addition),
    ("panel buttons", panel_buttons),
    ("to finish", to_finish),
    ("default state", default_state),
    ("buttons", buttons),
])
