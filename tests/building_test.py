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


def connect_to(name, x, y):
    """Clicks a node and then a place in the window."""
    node(name).click()
    page.mouse.click(x, y)


def middle(name):
    box = node(name).bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def with_mouse():
    start()
    page.mouse.dblclick(660, 150)
    type_name("idle")
    connect_to("IDLE", 670, 300)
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
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    page.keyboard.press("Enter")  # keeps the name
    page.keyboard.press("n")
    type_name("run")
    assert arrows() == ["BEAM BREAK > RUN", "IDLE > BEAM BREAK"], arrows()


def between_states():
    start(project(("IDLE", "state", 200, 100), ("RUN", "state", 200, 500)))
    connect_to("IDLE", *middle("RUN"))
    choose("Timer elapsed")
    type_name("wait")
    assert arrows() == ["IDLE > WAIT", "WAIT > RUN"], arrows()
    assert middle("IDLE")[1] < middle("WAIT")[1] < middle("RUN")[1], "the trigger is not between the states"
    page.click("#undoBtn")
    assert arrows() == [] and is_new(), "the trigger and its arrows are not one undo step"


def without_trigger():
    """An arrow straight from state to state, which waits for nothing but the end of the first one."""
    start(project(("IDLE", "state", 200, 100), ("RUN", "state", 200, 500)))
    offers = lambda name: page.locator(".add-menu").get_by_role("button", name=name, exact=True).count() == 1
    connect_to("IDLE", *middle("RUN"))
    assert offers("IDLE is finished") and not offers("Finished"), "the menu does not offer it once"
    page.keyboard.press("Enter")  # the first entry
    assert arrows() == ["IDLE > RUN"] and not menu() and page.locator(".pulse").count() == 0, arrows()
    connect_to("IDLE", *middle("RUN"))
    assert not offers("IDLE is finished"), "the same arrow is offered twice"
    choose("Timer elapsed")
    type_name("wait")
    assert arrows() == ["IDLE > RUN", "IDLE > WAIT", "WAIT > RUN"], arrows()
    for left in (["IDLE > RUN"], []):
        page.click("#undoBtn")
        assert arrows() == left, arrows()
    page.click("#redoBtn")
    before = snapshot()
    page.evaluate("async (json) => (await import('./src/core/project.ts')).restoreGraph(json)", before)
    assert arrows() == ["IDLE > RUN"], "it is not in the project that is loaded again"
    page.evaluate("document.querySelector('.edge-hit').dispatchEvent(new MouseEvent('click', { bubbles: true }))")
    assert "Waits until IDLE is finished." in page.inner_text("#inspectorContent"), repr(page.inner_text("#inspectorContent"))

    start(project(("IDLE", "state", 200, 100)))
    node("IDLE").click()
    page.keyboard.press("n")
    page.keyboard.press("Enter")
    assert "IDLE leads to a new state" in page.inner_text(".add-menu") and not offers("Another trigger…"), page.inner_text(".add-menu")
    type_name("run")
    assert arrows() == ["IDLE > RUN"], arrows()
    page.click("#undoBtn")
    assert arrows() == [] and names() == {"IDLE"} and is_new(), "the state and its arrow are not one undo step"


def use_again():
    spare = {"id": "spare", "kind": "state", "name": "SPARE"}
    start(project(("IDLE", "state", 100, 100), ("WAIT", "trigger", 600, 100), items=[spare]))
    connect_to("IDLE", 380, 400)
    choose("WAIT")
    assert node("WAIT").count() == 2 and arrows() == ["IDLE > WAIT"], "the trigger has no second copy"
    page.mouse.click(500, 600)
    choose("SPARE")
    assert arrows() == ["IDLE > WAIT", "WAIT > SPARE"], arrows()


def closing():
    start(project(("IDLE", "state", 100, 100)))
    before = snapshot()
    connect_to("IDLE", 380, 400)
    page.keyboard.press("Escape")
    assert not menu() and snapshot() == before and is_new(), "Escape adds something"
    connect_to("IDLE", 380, 400)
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
    """+ State and + Trigger add a loose node or NOT block. Each is one undo step, and the focus stays for the next one."""
    start(project(("IDLE", "state", 100, 100)))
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
               ("#addTriggerBtn", "WAIT", None, lambda: title() == "WAIT" and node("WAIT").count() == 2))
    for opener, entry, name, is_added in entries:
        before = snapshot()
        node("IDLE").click()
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
    connect_to("IDLE", 380, 700)
    assert page.locator(".add-menu button", has_text="NOT block").count() == 0, "a NOT block is offered after an arrow"


def assert_closed_by_undo(opener):
    assert not menu(), "undo leaves the menu open with an outdated list"
    assert page.get_attribute(opener, "aria-expanded") == "false", f"{opener} still says that its menu is open"
    assert page.evaluate("'#' + document.activeElement.id") == opener, "undo loses the focus"


def undo_a_removal():
    """Undo puts a state back on the board and closes the menu that still offers it."""
    start(project(("IDLE", "state", 100, 100), ("WAIT", "trigger", 100, 300)))
    before = snapshot()
    delete_node(node("IDLE"))
    right_click(node("WAIT"), "Add what comes next…")
    page.keyboard.type("typed")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    assert page.evaluate("document.activeElement.textContent") == "IDLE", "IDLE is not offered"
    page.keyboard.press("ControlOrMeta+z")
    assert snapshot() == before and not menu(), "undo does more than putting IDLE back, or leaves the menu open"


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


def panel_button():
    """+ Trigger opens its menu beside it. A second click, Escape, scrolling the list or another tab closes it."""
    start(project(*[(f"S{i}", "state", 300 * (i % 5), 150 * (i // 5)) for i in range(8)],
                  *[(f"T{i}", "trigger", 300 * (i % 5), 1000 + 150 * (i // 5)) for i in range(20)]))
    focused = lambda: page.evaluate("document.activeElement.id")
    expanded = lambda: page.get_attribute("#addTriggerBtn", "aria-expanded")
    closed = lambda: not menu() and expanded() == "false"
    assert closed(), "the menu is open at first"
    page.click("#addTriggerBtn")
    assert page.locator(".add-menu-heading").first.text_content() == "New trigger" and expanded() == "true", expanded()
    box = page.locator(".add-menu").bounding_box()
    button = page.locator("#addTriggerBtn").bounding_box()
    assert box["x"] >= button["x"] + button["width"] and box["y"] >= 0 and box["y"] + box["height"] <= 900, f"the menu is at {box}"
    page.locator("#leftSide .side-content").evaluate("el => el.scrollBy(0, 100)")
    wait_until(closed, "the menu stays where its button was after scrolling")
    page.click("#addTriggerBtn")
    page.set_viewport_size({"width": 1024, "height": 600})
    wait_until(closed, "the menu stays where its button was after a resize")
    page.click("#addTriggerBtn")
    page.click("#addTriggerBtn")
    assert closed(), "a second click does not close it"
    page.click("#addTriggerBtn")
    page.keyboard.press("Escape")
    assert closed() and focused() == "addTriggerBtn", f"Escape leaves the focus at {focused()}"
    page.keyboard.down("Enter")
    page.keyboard.down("Enter")  # held down
    page.keyboard.up("Enter")
    assert page.locator(".add-menu-heading").first.text_content() == "New trigger", "holding Enter chooses something"
    tab("hardware")
    assert closed(), "the menu stays open over another tab"
    tab("fsm")
    assert is_new(), "opening and closing the menu changes the project"

    page.click("#addTriggerBtn")
    choose("Custom code")
    page.keyboard.press("ControlOrMeta+a")
    page.keyboard.type("typed")
    page.locator("#triggersList .scrolling-name").first.click()
    assert item("TYPED") and closed(), "a press outside loses the typed name"
    assert page.inner_text("#inspectorContent h3") == "T0" and focused() != "addTriggerBtn", "adding takes the click from the row"


def to_finish():
    """What is missing is listed and marked, a click goes there, and each thing disappears when it is done."""
    beam = {"id": "beam", "kind": "sensor", "name": "BEAM", "port": 0, "deviceType": "DIO_DIGITAL_INPUT"}
    start(project(items=[beam]))
    texts = lambda: page.locator("#problemsList button").all_text_contents()
    marks = lambda name: node(name).locator(".issue-mark").count()
    badge = page.locator("#problemsBadge")
    assert badge.inner_text() == "✓" and "Nothing to fix" in page.text_content("#problemsList"), "a new project is unfinished"
    connect_to("DEFAULT", 500, 300)
    choose("Beam break")
    type_name("seen")
    page.keyboard.press("Escape")
    assert texts() == ["SEEN: choose a sensor", "SEEN leads nowhere yet"] and marks("SEEN") == 1 and not marks("DEFAULT"), texts()
    assert badge.inner_text() == "2" and "is-unfinished" in badge.get_attribute("class"), "the tab does not show that something is missing"
    tab("problems")
    page.locator("#problemsList button").first.click()
    page.locator("#inspectorContent select:focus").select_option(label="BEAM")
    tab("problems")
    page.locator("#problemsList button", has_text="leads nowhere").click()
    assert page.evaluate("document.activeElement.getAttribute('aria-label')") == "Connect trigger SEEN", "the node has no focus"
    page.keyboard.press("n")
    type_name("run")
    assert texts() == ["RUN leads nowhere yet"], texts()


def default_state():
    """Every state machine has its state DEFAULT on the board. Nothing removes or renames it."""
    start()
    default = node("DEFAULT")
    refused = lambda: page.is_visible("#statusBanner:has-text('DEFAULT stays as it is')")
    assert default.is_visible() and page.is_visible("#boardGuide"), "a new project does not start with DEFAULT and the guide"
    assert page.locator("#statesList button[title=Delete], #statesList button[title=Rename]").count() == 0, "the list offers to change it"
    before = snapshot()
    for attempt in (lambda: page.keyboard.press("Delete"), lambda: page.keyboard.press("F2"),
                    lambda: default.dblclick()):
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")  # closes the message
        default.click()
        attempt()
        assert refused() and snapshot() == before and default.is_visible(), "DEFAULT can be changed, or the editor does not say why not"
    default.click(button="right")
    assert page.locator("[role=menuitem]").all_inner_texts() == ["Inspect", "Add what comes next…"], "the menu offers to change it"
    page.keyboard.press("Escape")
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
    ("without a trigger", without_trigger),
    ("use again", use_again),
    ("closing", closing),
    ("from the left panel", from_left_panel),
    ("undo of a removal", undo_a_removal),
    ("undo of an addition", undo_an_addition),
    ("panel button", panel_button),
    ("to finish", to_finish),
    ("default state", default_state),
    ("buttons", buttons),
])
