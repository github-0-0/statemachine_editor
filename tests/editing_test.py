"""Browser test: fields, shortcuts and redraws never lose work or clicks. Each check starts on a new page.

Run from the project root: python3 tests/editing_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
"""
import json
import sys

sys.dont_write_bytecode = True
from pages import *


def empty_project():
    """Nothing deleted stays on screen when the project becomes empty."""
    def listed():
        return page.locator("#statesList > *, #hwSubsystemsList > *, #hwDetailPane h3").count()

    start()
    tab("hardware")
    page.click("#hwAddSubsystemBtn")
    page.click("#undoBtn")
    assert listed() == 0, "undo left the subsystem on screen"
    assert page.is_disabled("#undoBtn") and page.is_enabled("#redoBtn"), "redrawing added an undo step"
    page.click("#redoBtn")
    choose_file("empty.mono.json", project())
    page.click("#confirmOkBtn")
    page.wait_for_selector("#statusBanner.visible:has-text('Loaded')")
    assert listed() == 0, "loading left the subsystem on screen"
    assert page.is_disabled("#undoBtn"), "loading added an undo step"
    tab("fsm")
    add_state("gone")
    node("GONE").click(button="right")
    page.click("#statesList button[title=Delete]")
    page.click("#undoBtn")
    page.click("#redoBtn")
    assert listed() == 0, "redo left the state on screen"


def missing_entity():
    start()
    added = page.evaluate("""async () => {
        const { Node } = await import('./src/graph/node.js');
        const { graphObjects } = await import('./src/graph/board.js');
        try { new Node({ id: 'gone', type: 'state', name: 'GONE' }); return 'no error'; } catch {}
        return graphObjects.size + document.querySelectorAll('#board .node').length;
    }""")
    assert added == 0, f"a node without an entity was added to the board: {added}"


def unfinished_text():
    """Text still being typed survives a redraw."""
    def connect_and_finish():
        """The press on the handle saves the text, and the next click connects."""
        node("WAIT").locator(".connect-handle").click()
        node("IDLE").click()

    for name, click, steps in (("the board", click_empty_board, 1), ("another node", lambda: node("IDLE").click(), 1),
                               ("a handle and another node", connect_and_finish, 2)):
        start(TWO_NODES)
        node("WAIT").click()
        before = snapshot()
        type_unfinished(page.locator("#inspectorContent input[type=number]"), "7")
        click()
        assert item("WAIT")["params"]["durationSec"] == 7, f"clicking {name} dropped the typed text"
        for _ in range(steps):
            assert snapshot() != before, "the typed text is not an undo step of its own"
            page.click("#undoBtn")
        assert snapshot() == before and page.is_disabled("#undoBtn"), f"{steps} undos did not revert it"


def unfinished_rename():
    start(TWO_NODES)
    field = page.locator("#statesList .inline-rename-input")
    page.click("#statesList button[title=Rename]")
    type_unfinished(field, "ready")
    click_empty_board()
    assert item("READY"), "clicking the board dropped the new name"
    before = snapshot()
    page.click("#statesList button[title=Rename]")
    type_unfinished(field, "other")
    page.keyboard.press("Escape")
    click_empty_board()
    assert snapshot() == before and field.count() == 0, "Escape did not cancel the rename"


def redraw_while_typing():
    """The same for every redrawn area, whatever causes the redraw."""
    start(project(items=[SUBSYSTEM]))

    def redraw():
        page.evaluate("async () => { (await import('./src/core/changes.js')).changed(); }")

    def rename_field():
        page.click("#hwSubsystemsList button[title=Rename]")
        return page.locator("#hwSubsystemsList .inline-rename-input")

    for view, find, text, saved in (
            ("hardware", lambda: page.locator("label:has-text('Leader CAN ID') input"), "12", lambda: item("ARM")["port"] == 12),
            ("preview3d", lambda: page.locator("#previewSetup label:has-text('Offset') input"), "5",
             lambda: item("ARM")["visualization"] == {"offset": 5}),
            ("hardware", rename_field, "lift", lambda: item("LIFT"))):
        tab(view)
        before = snapshot()
        type_unfinished(find(), text)
        assert snapshot() == before, "typing changed the project before it was finished"
        redraw()
        assert snapshot() != before and saved(), f"a redraw dropped {text}"
        after = snapshot()
        page.click("#undoBtn")
        assert snapshot() == before, f"{text} is not one undo step"
        page.click("#redoBtn")
        assert snapshot() == after, f"redo did not restore {text}"


def shortcuts_on_tabs():
    start(TWO_NODES)
    node("IDLE").click()
    before = snapshot()
    for name in ("hardware", "saves", "preview3d"):
        tab(name)
        for key in ("Delete", "Backspace", "F2"):
            page.keyboard.press(key)
            assert snapshot() == before, f"{key} changed the hidden board from {name}"
            assert page.locator(".inline-rename-row").count() == 0, f"{key} renamed on the hidden board from {name}"
    tab("hardware")
    page.click("#hwAddSubsystemBtn")
    after = snapshot()
    page.keyboard.press("ControlOrMeta+z")
    assert snapshot() == before, "undo does not work on the hardware tab"
    page.keyboard.press("ControlOrMeta+y")
    assert snapshot() == after, "redo does not work on the hardware tab"
    tab("fsm")
    page.keyboard.press("F2")
    assert page.locator("#board .inline-rename-input").count() == 1, "F2 does not rename on the board"
    page.keyboard.press("Escape")
    page.keyboard.press("Delete")
    assert node("IDLE").count() == 0, "Delete does not work on the board"


def shortcuts_in_dialogue():
    start(TWO_NODES)
    add_state("extra")
    page.click("#undoBtn")
    add_state("other")
    node("IDLE").click()
    before = snapshot()
    tab("saves")
    choose_file("next.mono.json", project())
    page.wait_for_selector("#confirmDialogue[open]")
    for key in ("ControlOrMeta+z", "ControlOrMeta+y", "Delete", "Backspace", "F2"):
        page.keyboard.press(key)
        assert snapshot() == before, f"{key} acted behind the question"
    page.keyboard.press("Escape")
    assert not page.locator("#confirmDialogue").is_visible(), "Escape did not close the question"
    assert page.locator("#board .node.selected").count() == 1, "Escape also acted on the board"
    page.keyboard.press("ControlOrMeta+z")
    assert snapshot() != before, "undo stays off after the question"


def wheel_over_number():
    start(project(items=[SUBSYSTEM]))
    tab("hardware")
    for typed in ("", "45"):
        column = page.locator("#hwDetailPane .hw-column").nth(1)
        column.evaluate("el => { el.scrollTop = 0; }")
        field = column.locator("[data-param=setpoint] input").first
        field.click()
        if typed:
            type_unfinished(field, typed)
        for _ in range(3):
            page.mouse.wheel(0, 100)
        page.wait_for_function("() => document.querySelectorAll('#hwDetailPane .hw-column')[1].scrollTop > 0")
        value = item("ARM")["substates"][0]["params"]["setpoint"]
        assert value == int(typed or 70) and field.input_value() == str(value), f"the wheel changed the setpoint to {value}"


def selection_after_load():
    start(TWO_NODES)
    selected = page.locator("#board .node.selected")
    node("WAIT").click()
    add_state("extra")
    page.click("#undoBtn")
    assert selected.count() == 1, "undo lost the selection"
    page.click("#redoBtn")
    assert selected.count() == 1, "redo lost the selection"
    choose_file("next.mono.json", project(("OTHER", "state", 100, 100)))
    page.click("#confirmCancelBtn")
    assert selected.count() == 1, "cancelling the load cleared the selection"
    choose_file("next.mono.json", project(("OTHER", "state", 100, 100)))
    page.click("#confirmOkBtn")
    node("OTHER").wait_for()
    assert selected.count() == 0, "a node of the loaded project is selected"
    page.keyboard.press("Delete")
    assert node("OTHER").count() == 1, "Delete removed a node that nobody selected"


def size_after_rename():
    """The rename field stays until the button is released, so the node must not be measured before that."""
    start(TWO_NODES)
    drawn = lambda: page.evaluate("[...document.querySelectorAll('#board .node')].map((el) => el.offsetWidth)")
    before = drawn()
    node("IDLE").dblclick()
    page.fill("#board .inline-rename-input", "a much longer name")
    page.fill("#board .inline-rename-input", "IDLE")
    box = page.locator("#stateName").bounding_box()
    page.mouse.move(box["x"] + 10, box["y"] + 10)
    page.mouse.down()
    page.wait_for_timeout(50)
    page.mouse.up()
    page.wait_for_timeout(50)
    assert page.locator(".inline-rename-row").count() == 0, "the rename did not end"
    assert drawn() == before, f"the nodes are {drawn()} wide after the rename instead of {before}"


def right_click_rename():
    start(TWO_NODES)
    node("IDLE").dblclick()
    field = page.locator("#board .inline-rename-input")
    type_unfinished(field, "ready")
    page.evaluate("addEventListener('contextmenu', (event) => { window.menuEvent = event; }, true)")
    field.click(button="right")
    assert page.locator("#board .node").count() == 2, "right-clicking the rename field removed the node"
    assert page.evaluate("window.menuEvent.defaultPrevented") is False, "the text menu does not open"
    assert field.input_value() == "ready", "right-clicking ended the rename"


def undo_while_dragging():
    start(TWO_NODES)
    add_state("extra")
    page.click("#undoBtn")
    page.click("#redoBtn")
    drag(node("WAIT"), 100, 0)
    page.click("#undoBtn")  # now there is something to undo and to redo
    before = snapshot()
    box = node("IDLE").bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 80, y, steps=4)
    for key in ("ControlOrMeta+z", "ControlOrMeta+y"):
        page.keyboard.press(key)
        assert page.locator("#board .is-dragging").count() == 1, f"{key} ended the drag"
    page.mouse.move(x + 120, y, steps=4)
    page.mouse.up()
    assert snapshot() != before and node("EXTRA").count() == 1, "the drag or the edit before it was lost"
    page.keyboard.press("ControlOrMeta+z")
    assert snapshot() == before, "undo does not revert the drag after it ended"


# Every click counts, and fields keep focus.
ROBOT = project(("WAIT", "trigger", 100, 100), ("IDLE", "state", 100, 300), ("BUSY", "state", 500, 300), items=[
    {**SUBSYSTEM, "followers": [{"id": f"f{i}", "name": f"F{i}", "port": 10 + i, "canBus": "rio", "motorAlignment": "Aligned"} for i in range(3)]},
    {"id": "lift", "kind": "subsystem", "name": "LIFT", "port": 2, "canBus": "rio", "substates": [
        {"id": "up", "name": "UP", "source": "custom", "symbol": "up"}]},
    {"id": "beam", "kind": "sensor", "name": "BEAM", "port": 3, "deviceType": "DIO_DIGITAL_INPUT"}])


def pane(selector):
    return page.locator("#hwDetailPane").locator(selector)


def row(key, inside=""):
    return page.locator(f"[data-key='{key}'] {inside}")


def follower(index, label):
    return row(f"f{index}", f"label:has-text('{label}') input")


def leader(label="Leader CAN ID"):
    return pane(f"label:has-text('{label}') input")


def list_button(name, title):
    return page.locator(f"#fsmView [data-key='item-{name}'] button[title='{title}']")


def focused():
    """Says which control has the focus: its row, its label or title, and its text."""
    return page.evaluate("""() => { const el = document.activeElement;
        const row = el.closest('.substate-editor-row, .hw-list-item, .glass[data-key], .save-project-card');
        return [row?.dataset.key ?? '', el.title && el.matches('button') ? el.title
            : el.closest('label')?.firstChild.data.trim() ?? el.textContent.trim().slice(0, 30)].join(' ').trim(); }""")


def undo_steps():
    """Undoes everything, and returns how many steps that took. Then redoes it."""
    after, steps = snapshot(), 0
    while page.is_enabled("#undoBtn"):
        page.click("#undoBtn")
        steps += 1
    for _ in range(steps):
        page.click("#redoBtn")
    assert snapshot() == after, "redo did not restore everything"
    return steps


def selected():
    return page.locator("#board .node.selected").all_inner_texts()


def click_after_typing():
    """One real click after typing: the text is saved, and the click does its job."""
    def hardware():
        tab("hardware")

    def edited():
        hardware()
        type_unfinished(leader(), "5")
        page.keyboard.press("Enter")

    def config(name):
        return (item("ARM").get("config") or {}).get(name)

    def open_slot():
        hardware()
        pane("summary:text-is('Slot0')").click()
        page.wait_for_timeout(400)  # it opens slowly

    kp = lambda: pane("label:text-matches('^kP') input")
    arm = lambda: item("ARM")
    # The view to open, the field, its text, whether the text is saved, what to click, whether the click worked, undo steps
    cases = {
        # This ID is taken, so a message appears above and moves everything down.
        "a button that moves": (hardware, leader, "10", lambda: arm()["port"] == 10, lambda: pane("text=+ Add follower"),
                                lambda: len(arm()["followers"]) == 4, 2),
        "the same list": (hardware, lambda: follower(1, "CAN ID"), "33", lambda: arm()["followers"][1]["port"] == 33,
                          lambda: pane("text=+ Add follower"), lambda: len(arm()["followers"]) == 4, 2),
        "delete in the same list": (hardware, lambda: follower(1, "CAN ID"), "33", lambda: arm()["followers"][0]["port"] == 33,
                                    lambda: row("f0", "button"), lambda: len(arm()["followers"]) == 2, 2),
        "add a substate": (hardware, lambda: row("s0", ".hw-name-input"), "up", lambda: arm()["substates"][0]["name"] == "UP",
                           lambda: pane("text=+ Add substate"), lambda: len(arm()["substates"]) == 9, 2),
        "a dropdown": (hardware, lambda: follower(1, "CAN ID"), "33", lambda: arm()["followers"][1]["port"] == 33,
                       lambda: row("f1", "select"), lambda: focused() == "f1 Direction", 1),
        "a checkbox": (hardware, lambda: row("s0", "[data-key=setpoint] input"), "45", lambda: arm()["substates"][0]["params"]["setpoint"] == 45,
                       lambda: row("s0", "[data-key=enableFOC] input"), lambda: arm()["substates"][0]["params"]["enableFOC"] is False, 2),
        "a field": (hardware, leader, "12", lambda: arm()["port"] == 12, lambda: leader("Leader CAN bus"),
                    lambda: focused() == "Leader CAN bus", 1),
        "a field in another row": (hardware, leader, "10", lambda: arm()["port"] == 10, lambda: row("s1", ".hw-name-input"),
                                   lambda: focused().startswith("s1") and "previewed" in row("s1").get_attribute("class"), 1),
        "a group": (hardware, leader, "12", lambda: arm()["port"] == 12, lambda: pane("summary:text-is('Slot0')"),
                    lambda: pane("details").nth(3).get_attribute("open") is not None, 1),
        "a hardware row": (hardware, leader, "12", lambda: arm()["port"] == 12, lambda: page.locator(".hw-list-item", has_text="LIFT"),
                           lambda: pane("h3").first.text_content() == "LIFT motors", 1),
        "a list button": (hardware, leader, "12", lambda: arm()["port"] == 12, lambda: page.locator("[data-key=beam] button[title=Delete]"),
                          lambda: item("BEAM") is None, 2),
        "a tab": (hardware, leader, "12", lambda: arm()["port"] == 12, lambda: page.locator("[data-view-tab=saves]"),
                  lambda: page.is_visible("#savesView"), 1),
        "reset the same setting": (open_slot, kp, "7", lambda: True, lambda: pane("button[title='Reset kP']"), lambda: config("Slot0.kP") is None, 2),
        "reset another setting": (open_slot, kp, "7", lambda: config("Slot0.kP") == 7, lambda: pane("button[title='Reset kI']"), lambda: True, 1),
        "undo": (edited, leader, "12", lambda: True, lambda: page.locator("#undoBtn"),
                 lambda: arm()["port"] == 5 and leader().input_value() == "5" and page.is_enabled("#redoBtn"), 1),
        "a board node": (lambda: node("WAIT").click(), lambda: page.locator("#inspectorContent input[type=number]"), "7",
                         lambda: item("WAIT")["params"]["durationSec"] == 7, lambda: node("IDLE"), lambda: selected() == ["IDLE"], 1),
        "a connect handle": (lambda: node("WAIT").click(), lambda: page.locator("#inspectorContent input[type=number]"), "7",
                             lambda: item("WAIT")["params"]["durationSec"] == 7, lambda: node("IDLE").locator(".connect-handle"),
                             lambda: page.locator("#board .pulse").all_text_contents() == ["IDLE"], 1),
        "a list button on the board tab": (lambda: node("WAIT").click(), lambda: page.locator("#inspectorContent input[type=number]"), "7",
                                           lambda: item("WAIT")["params"]["durationSec"] == 7, lambda: list_button("BUSY", "Delete"),
                                           lambda: item("BUSY") is None and node("BUSY").count() == 0, 2),
        "a 3D setup field": (lambda: tab("preview3d"), lambda: row("arm", "label:has-text('Offset') input"), "5",
                             lambda: arm()["visualization"] == {"offset": 5}, lambda: row("lift", "label:has-text('Scale') input"),
                             lambda: focused() == "lift Scale", 1),
    }
    for name, (view, field, text, is_saved, target, is_done, steps) in cases.items():
        start(ROBOT)
        view()
        type_unfinished(field(), text)
        try:
            target().click()
            wait_until(is_done, "the click was lost")
        except Exception as error:
            raise AssertionError(f"{name}: {str(error)[:200]!r}, focus is on '{focused()}'")
        assert is_saved(), f"{name}: the text was lost"
        page.keyboard.press("Escape")  # closes the list of a dropdown
        found = undo_steps()
        assert found == steps, f"{name}: {found} undo steps, not {steps}"


def click_after_rename():
    """The same during a rename in a list."""
    typed = lambda: page.locator(".inline-rename-input")
    cases = {
        "delete another row": ("Delete", "IDLE", lambda: item("BUSY") is None and item("READY"), 2),
        "delete the same row": ("Delete", "BUSY", lambda: item("BUSY") is None and item("READY") is None, 2),
        "rename another row": ("Rename", "IDLE", lambda: item("READY"), 1),
        "rename the same row": ("Rename", "BUSY", lambda: item("READY"), 1),
    }
    for name, (title, renamed, is_done, steps) in cases.items():
        start(ROBOT)
        list_button(renamed, "Rename").click()
        page.keyboard.type("ready")
        list_button("BUSY", title).click()
        wait_until(is_done, f"{name}: the click or the name was lost")
        if title == "Rename":
            page.keyboard.type("later")
            assert typed().count() == 1 and typed().input_value() == "later", f"{name}: the second rename did not open"
            page.keyboard.press("Enter")
            wait_until(lambda: item("LATER"), f"{name}: the second rename was not saved")
            assert node("LATER").count() == 1, f"{name}: the board shows the old name"
            steps += 1
        assert undo_steps() == steps, f"{name}: wrong number of undo steps"
        page.click("#undoBtn")
        assert item("READY") and node("READY").count() == 1, f"{name}: the first rename is not a step of its own"

    start(ROBOT)
    tab("hardware")
    page.click("[data-key=arm] button[title=Rename]")
    page.keyboard.type("wrist")
    page.locator(".hw-list-item", has_text="LIFT").click()
    assert item("WRIST") and pane("h3").first.text_content() == "LIFT motors", "a rename dropped the click on another hardware row"
    page.click("[data-key=arm] button[title=Rename]")
    page.keyboard.type("lift")
    page.click("[data-key=beam] button[title=Delete]")
    banner("already exists")
    assert item("WRIST") and item("BEAM") is None, "a refused name dropped the click"

    for old, action, clicked, expected in (("one", "Duplicate", "two", {"uno", "two", "two copy"}), ("one", "Duplicate", "one", {"uno", "uno copy", "two"}),
                                           ("one", "Rename", "one", {"later", "two"}), ("one", "Rename", "two", {"uno", "later"})):
        start()
        save_as("one")
        save_as("two")
        card(old).locator("text=Rename").click()
        page.keyboard.type("uno")
        page.locator(".save-project-card").nth(0 if clicked == "one" else 1).locator(f"button:text-is('{action}')").click()
        if action == "Rename":
            page.keyboard.type("later")
            page.keyboard.press("Enter")
        stored = lambda: set(json.loads(page.evaluate("localStorage.getItem('monophonic_graph_projects')")))
        wait_until(lambda: stored() == expected, f"{action} on '{clicked}' while renaming: {stored()}")
        listed = lambda: set(page.locator(".save-project-card strong").all_inner_texts())
        wait_until(lambda: listed() == expected, f"the cards show {listed()}")


def keyboard_between_fields():
    start(ROBOT)
    node("IDLE").click()
    tab("hardware")
    before = snapshot()
    type_unfinished(leader(), "12")
    page.keyboard.press("Tab")
    assert focused() == "Leader CAN bus", f"Tab went to '{focused()}'"
    page.keyboard.type("canivore")
    page.keyboard.press("Tab")
    page.keyboard.press("Shift+Tab")
    page.keyboard.press("Shift+Tab")
    assert focused() == "Leader CAN ID", f"Shift+Tab went to '{focused()}'"
    assert (item("ARM")["port"], item("ARM")["canBus"]) == (12, "canivore"), "a value was lost"
    for _ in range(3):
        page.keyboard.press("ArrowUp")
    assert leader().input_value() == "15", f"three presses of Arrow Up gave {leader().input_value()}"
    page.keyboard.press("Tab")
    assert item("ARM")["port"] == 15, "Arrow Up was not saved"

    pane("label:has-text('Unit basis') select").focus()
    for unit in ("rot_rpm", "deg"):
        page.keyboard.press("ArrowDown")
        page.keyboard.press("Enter")  # Firefox may show the list
        wait_until(lambda: item("ARM")["unitBasis"] == unit, f"the dropdown did not reach {unit}")
        assert focused() == "Unit basis", f"the dropdown lost focus to '{focused()}'"
    row("s0", "[data-key=enableFOC] input").focus()
    for expected in (False, True):
        page.keyboard.press("Space")
        assert item("ARM")["substates"][0]["params"]["enableFOC"] is expected, "Space did not change the checkbox"

    row("s0", "select").focus()
    page.keyboard.press("v")  # Velocity (voltage), or Voltage
    page.keyboard.press("Enter")
    assert focused().startswith("s0"), f"changing the control mode lost focus to '{focused()}'"
    assert len(json.loads(snapshot())["nodes"]) == len(json.loads(before)["nodes"]), "a key changed the hidden board"


def keys_after_enter():
    start(ROBOT)
    node("WAIT").click()
    field = page.locator("#inspectorContent input[type=number]")
    type_unfinished(field, "75")
    page.keyboard.press("Enter")
    assert item("WAIT")["params"]["durationSec"] == 75, "Enter did not save"
    page.keyboard.press("Backspace")
    assert field.input_value() == "7" and node("WAIT").count() == 1, "Backspace did not edit the text"
    page.keyboard.press("Enter")
    for key in ("ControlOrMeta+Backspace", "Delete", "F2"):
        page.keyboard.press(key)
    assert node("WAIT").count() == 1, "a key in the field deleted the node"

    # A name is changed to capitals while the field has focus.
    tab("hardware")
    name = row("s0", ".hw-name-input")
    type_unfinished(name, "high")
    page.keyboard.press("Enter")
    page.keyboard.type("er")
    page.keyboard.press("Enter")
    assert name.input_value() == "HIGHER" == item("ARM")["substates"][0]["name"], f"typing on gave {name.input_value()}"


def undo_after_edit():
    """Undo by key right after an edit, whichever way the field was finished."""
    for finish in ("Enter", "Tab"):
        start(ROBOT)
        tab("hardware")
        before = snapshot()
        type_unfinished(leader(), "12")
        page.keyboard.press(finish)
        after = snapshot()
        page.keyboard.press("ControlOrMeta+z")
        assert snapshot() == before and leader().input_value() == "1", f"undo after {finish} did not revert the edit"
        page.keyboard.press("ControlOrMeta+Shift+z")
        assert snapshot() == after and leader().input_value() == "12", f"redo after {finish} did not restore it"
        assert undo_steps() == 1, "one edit is not one step"
    # In the middle of typing, undo is for the text.
    type_unfinished(leader(), "34")
    page.keyboard.press("ControlOrMeta+z")
    assert snapshot() == after, "undo changed the project while typing"
    pane("label:has-text('Unit basis') select").select_option("deg")
    pane("label:has-text('Unit basis') select").focus()
    page.keyboard.press("ControlOrMeta+z")
    assert item("ARM").get("unitBasis") is None, "undo does not work on a dropdown"


def focus_in_lists():
    start(ROBOT)
    list_button("IDLE", "Rename").click()
    page.keyboard.type("ready")
    page.keyboard.press("Enter")
    assert item("READY") and focused() == "item-IDLE Rename", f"after a rename the focus is on '{focused()}'"
    page.keyboard.press("Enter")
    page.keyboard.press("Escape")
    assert page.locator(".inline-rename-row").count() == 0 and focused() == "item-IDLE Rename", f"after Escape the focus is on '{focused()}'"
    list_button("IDLE", "Delete").click()
    assert item("READY") is None and focused() == "item-BUSY Delete", f"after a delete the focus is on '{focused()}'"

    tab("hardware")
    row("f1", "button").click()
    assert focused() == "f2 Delete follower", f"after deleting a follower the focus is on '{focused()}'"
    page.keyboard.press("Enter")
    assert focused() == "f0 Delete follower", f"after deleting the last follower the focus is on '{focused()}'"

    for name in ("one", "two", "three"):
        save_as(name)
    card("one").locator("text=Rename").click()
    page.keyboard.type("uno")
    page.keyboard.press("Enter")
    assert focused() == "uno Rename", f"after renaming a project the focus is on '{focused()}'"
    card("two").locator("text=Delete").click()
    page.click("#confirmOkBtn")
    wait_until(lambda: card("two").count() == 0, "the project was not deleted")
    assert focused() == "three Delete", f"after deleting a project the focus is on '{focused()}'"

    tab("fsm")
    for side in ("Left", "Right"):
        page.click(f"#toggle{side}Side")
        page.click(f"#expand{side}Tab")
        assert page.evaluate("document.activeElement.id") == f"toggle{side}Side", "expanding a sidebar lost focus"


def kept_in_place():
    """Open groups, scroll positions, the previewed substate and the live preview survive an edit."""
    start(ROBOT)
    tab("hardware")
    page.wait_for_selector("#hwDetailPane .preview-host canvas")
    column = pane(".hw-column").nth(1)
    name = row("s6", ".hw-name-input")
    name.scroll_into_view_if_needed()
    scrolled = column.evaluate("el => el.scrollTop")
    assert scrolled > 0, "nothing to scroll"
    type_unfinished(row("s6", "[data-key=setpoint] input"), "33")
    status = lambda: page.inner_text("#hwDetailPane .preview-status")
    assert "S6, 33" in status() and item("ARM")["substates"][6]["params"]["setpoint"] == 70, f"typing is not shown live: {status()}"
    page.keyboard.press("Enter")
    assert "S6, 33" in status() and "previewed" in row("s6").get_attribute("class"), "the previewed substate changed"
    assert abs(column.evaluate("el => el.scrollTop") - scrolled) < 300 and column.evaluate("el => el.scrollTop") > 0, "the edit scrolled the editor"
    place = column.evaluate("el => el.scrollTop")
    type_unfinished(name, "top")
    page.keyboard.press("Enter")
    assert column.evaluate("el => el.scrollTop") == place, "the edit scrolled the editor"
    pane("summary:text-is('Slot0')").click()
    page.wait_for_timeout(400)
    type_unfinished(pane("label:text-matches('^kP') input"), "3")
    page.keyboard.press("Enter")
    is_open = lambda: pane("details").nth(3).get_attribute("open") is not None
    assert is_open(), "an edit closed the group"
    page.locator(".hw-list-item", has_text="LIFT").click()
    page.locator(".hw-list-item", has_text="ARM").click()
    assert is_open() and pane("label:text-matches('^kP') input").input_value() == "3", "the group closed when another subsystem was shown"


def shown_after_undo():
    """Fields that stay on the page show what undo and redo stored."""
    picked = lambda: page.locator("#previewStatePicker select").evaluate("el => el.selectedOptions[0]?.text")
    for others in ([], [("IDLE", "state", 100, 300)]):
        start(project(*others, items=[SUBSYSTEM]))
        name = "BUSY" if others else "SOLO"
        add_state(name)
        tab("preview3d")
        page.locator("#previewStatePicker select").select_option(label=name)
        page.click("#undoBtn")
        assert item(name) is None and picked() != name, f"{name} is still shown"
        page.click("#redoBtn")
        assert item(name) and picked() == name, f"after redo the 3D tab shows {picked()}, not {name}"

    start(ROBOT)
    tab("hardware")
    unit = pane("label:has-text('Unit basis') select")
    unit.select_option("deg")
    page.click("#undoBtn")
    assert unit.input_value() == "rot", f"after undo the dropdown shows {unit.input_value()}"
    page.click("#redoBtn")
    assert unit.input_value() == "deg", f"after redo the dropdown shows {unit.input_value()}"
    foc = row("s0", "[data-key=enableFOC] input")
    foc.click()
    page.click("#undoBtn")
    assert foc.is_checked(), "after undo the checkbox shows the old value"
    page.click("#redoBtn")
    assert not foc.is_checked(), "after redo the checkbox shows the old value"


def preview_after_delete():
    """The substate that gets the focus after a delete is the one that is shown."""
    for use in (lambda button: button.press("Enter"), lambda button: button.click()):
        start(ROBOT)
        tab("hardware")
        use(row("s2", "button[title='Delete substate']"))
        assert focused() == "s3 Delete substate", f"the focus is on '{focused()}'"
        marked = page.locator(".substate-editor-row.previewed").evaluate_all("rows => rows.map((row) => row.dataset.key)")
        assert marked == ["s3"], f"marked: {marked}"
        assert "S3" in page.inner_text("#hwDetailPane .preview-status"), page.inner_text("#hwDetailPane .preview-status")


def lost_release():
    """Whatever happens to the pointer, the views end up showing what is stored."""
    def press(button="left"):
        start(ROBOT)
        tab("hardware")
        type_unfinished(leader(), "10")
        box = pane("text=+ Add follower").bounding_box()
        page.mouse.move(box["x"] + 5, box["y"] + 5)
        page.mouse.down(button=button)

    def outside():
        page.mouse.move(-50, 300, steps=3)
        page.mouse.up()

    def dragged():
        page.mouse.move(700, 500, steps=3)
        page.mouse.up()

    def cancelled():
        page.evaluate("dispatchEvent(new PointerEvent('pointercancel'))")

    is_shown = lambda: "Duplicate CAN ID 10" in page.inner_text("#hwConflictBar")
    for name, end, button in (("released outside", outside, "left"), ("dragged", dragged, "left"), ("cancelled", cancelled, "left"),
                              ("never released", lambda: None, "left"), ("the right button", lambda: page.mouse.up(button="right"), "right")):
        press(button)
        assert item("ARM")["port"] == 10, f"{name}: the text was not saved at once"
        end()
        wait_until(is_shown, f"{name}: the page still shows the old state")
        assert len(item("ARM")["followers"]) == 3, f"{name} counts as a click"


def touch():
    start()
    context = browser.new_context(viewport={"width": 1400, "height": 900}, has_touch=True)
    page.context.close()
    page.current = context.new_page()
    prepare(page)
    choose_file("start.mono.json", ROBOT)
    banner("Loaded")
    page.tap("[data-view-tab=hardware]")
    leader().tap()
    page.keyboard.press("ControlOrMeta+a")
    page.keyboard.type("10")
    pane("text=+ Add follower").tap()
    wait_until(lambda: len(item("ARM")["followers"]) == 4, "the tap was lost")
    assert item("ARM")["port"] == 10 and "Duplicate CAN ID 10" in page.inner_text("#hwConflictBar"), "the text was lost"


def edits_without_effect():
    """Resets and pastes that change nothing are no undo step, and defaults are not stored."""
    start(ROBOT)
    tab("hardware")
    pane("summary:text-is('Slot0')").click()
    page.wait_for_timeout(400)
    kp = pane("label:text-matches('^kP') input")
    before = snapshot()
    type_unfinished(leader(), "12")
    page.keyboard.press("Enter")
    page.click("#undoBtn")
    pane("text=Copy config").click()
    for button in ("button[title='Reset kP']", "button[title='Reset Slot0']", "text=Paste config"):
        pane(button).click()
        assert snapshot() == before and page.is_enabled("#redoBtn"), f"{button} changed the project"
    for text in ("3", "0"):
        type_unfinished(kp, text)
        page.keyboard.press("Enter")
    assert snapshot() == before, "the default is stored"
    gravity = pane("label:has-text('GravityType') select")
    gravity.select_option("Arm_Cosine")
    gravity.select_option("Elevator_Static")
    assert snapshot() == before, "the default of a dropdown is stored"
    type_unfinished(kp, "3")
    page.keyboard.press("Enter")
    pane("button[title='Reset kP']").click()
    assert snapshot() == before, "a reset left an empty config"


def several_items():
    """An edit of one item leaves the others alone."""
    start(ROBOT)
    node("IDLE").click()
    for name, substate in (("ARM", "S1"), ("LIFT", "UP")):
        page.locator(f"#inspectorContent label:has-text('{name}') select").select_option(label=substate)
    assert item("IDLE")["assignments"] == {"arm": "s1", "lift": "up"}, f"wrong assignments: {item('IDLE')['assignments']}"

    tab("hardware")
    row("f1", "button").click()
    assert [f["id"] for f in item("ARM")["followers"]] == ["f0", "f2"], "the wrong followers were deleted"
    params = lambda: item("ARM")["substates"][0]["params"]
    for key, value in (("setpoint", "45"), ("slot", "2"), ("feedforward", "1.5")):
        type_unfinished(row("s0", f"[data-key={key}] input"), value)
        page.keyboard.press("Tab")
    row("s0", "select").select_option("talonfx.position_motion_magic")
    assert params() == {"setpoint": 45, "enableFOC": True, "slot": 2, "feedforward": 1.5}, f"the control mode reset {params()}"
    type_unfinished(row("s0", "[data-key=setpoint] input"), "50")
    page.keyboard.press("Enter")
    assert params()["setpoint"] == 50, "a field that stayed after changing the control mode does not save"

    for group, name in (("Slot0", "kP"), ("Slot0", "kI"), ("MotionMagic", "MotionMagicJerk")):
        if not pane(f"summary:text-is('{group}')").evaluate("el => el.parentElement.open"):
            pane(f"summary:text-is('{group}')").click()
            page.wait_for_timeout(400)
        type_unfinished(pane(f"label:text-matches('^{name}') input"), "5")
        page.keyboard.press("Enter")
    config = lambda: item("ARM").get("config")
    pane("button[title='Reset kP']").click()
    assert config() == {"Slot0.kI": 5, "MotionMagic.MotionMagicJerk": 5}, f"after resetting kP: {config()}"
    pane("button[title='Reset Slot0']").click()
    assert config() == {"MotionMagic.MotionMagicJerk": 5}, f"after resetting Slot0: {config()}"


def refused_values():
    start(ROBOT)
    tab("hardware")
    before = snapshot()
    name = row("s0", ".hw-name-input")
    name.click()
    page.keyboard.press("ControlOrMeta+a")
    page.keyboard.press("Backspace")
    page.keyboard.press("Enter")
    assert snapshot() == before and name.input_value() == "S0", "an emptied name did not come back"
    page.locator(".hw-list-item", has_text="BEAM").click()
    port = pane("label:has-text('DIO port') input")
    type_unfinished(port, "26")
    page.keyboard.press("Enter")
    assert snapshot() == before and port.input_value() == "3", "DIO port 26 was accepted"
    type_unfinished(port, "25")
    page.keyboard.press("Enter")
    assert item("BEAM")["port"] == 25, "DIO port 25 was refused"

    tab("fsm")
    before = snapshot()
    add_state("idle")
    banner('"IDLE" already exists')
    page.click("#closeBannerBtn")
    list_button("BUSY", "Rename").click()
    page.keyboard.type("idle")
    page.keyboard.press("Enter")
    banner('"IDLE" already exists')
    assert snapshot() == before, "a taken name was accepted"


def names_in_use():
    """Followers and substates of one subsystem need different names, and default names are always free."""
    start(ROBOT)
    tab("hardware")
    before = snapshot()
    for key, own, other in (("s0", "S0", "s1"), ("f0", "F0", "f1")):
        name = row(key, ".hw-name-input")
        type_unfinished(name, other)
        page.keyboard.press("Enter")
        banner(f'"{other.upper()}" already exists')
        page.click("#closeBannerBtn")
        assert snapshot() == before and name.input_value() == own, f"{other} was accepted twice"
        type_unfinished(name, own.lower())
        page.keyboard.press("Enter")
        assert snapshot() == before and not page.is_visible("#statusBanner"), f"{own} counts as taken by itself"
    type_unfinished(row("s0", ".hw-name-input"), "f1")
    page.keyboard.press("Enter")
    assert item("ARM")["substates"][0]["name"] == "F1", "a follower's name is taken for a substate"

    for field, add, default in (("substates", "+ Add substate", "SUBSTATE"), ("followers", "+ Add follower", "ARM FOLLOWER")):
        added = lambda: [entry["name"] for entry in item("ARM")[field] if entry["name"].startswith(default)]
        for _ in range(3):
            pane(f"text={add}").click()
        keys = [entry["id"] for entry in item("ARM")[field] if entry["name"] in (f"{default} 1", f"{default} 2")]
        for key in keys:
            row(key, "button[title^=Delete]").click()
        for _ in range(2):
            pane(f"text={add}").click()
        assert sorted(added()) == [f"{default} {n}" for n in (1, 2, 3)], f"default names: {added()}"

    start(INPUTS)
    tab("hardware")
    open_hardware("LEVEL")
    before = snapshot()
    name = row("l3", ".hw-name-input")
    enter(name, "l4")
    banner('"L4" already exists')
    assert snapshot() == before and name.input_value() == "L3", "an option name was accepted twice"
    enter(name, "left")
    assert item("LEVEL")["options"][0]["name"] == "LEFT", "an option name of another decision is taken"
    page.click("#closeBannerBtn") if page.is_visible("#statusBanner") else None
    for kind, name in (("decision", "side"), ("request", "score")):
        before = snapshot()
        add_input(kind, name)
        banner(f'"{name.upper()}" already exists')
        page.click("#closeBannerBtn")
        assert snapshot() == before, f"a {kind} name was accepted twice"


def default_hardware_names():
    start()
    tab("hardware")
    adders = {"Subsystem": lambda: page.click("#hwAddSubsystemBtn"), "Sensor": lambda: page.click("#hwAddSensorBtn"),
              "Decision": lambda: add_input("decision"), "Request": lambda: add_input("request")}
    for kind, add in adders.items():
        first = f"{kind.upper()} 1"
        for _ in range(2):
            add()
        page.locator(".hw-list-item", has_text=first).locator("button[title=Delete]").click()
        for _ in range(2):
            add()
        assert item(first) and item(f"{kind.upper()} 3"), f"no free default name for a {kind}: {names()}"


def same_name():
    """Renaming to the same name in other letters is no conflict and no edit."""
    start(ROBOT)
    before = snapshot()
    list_button("IDLE", "Rename").click()
    page.keyboard.type("idle")
    page.keyboard.press("Enter")
    page.wait_for_timeout(50)
    assert not page.locator("#statusBanner.visible:has-text('exists')").count(), "IDLE collides with itself"
    assert snapshot() == before and page.is_disabled("#undoBtn"), "it changed the project"


def gain_limits():
    start(ROBOT)
    tab("hardware")
    for group in ("Feedback", "Slot0"):
        pane(f"summary:text-is('{group}')").click()
    page.wait_for_timeout(400)
    before = snapshot()
    ratio = pane("label:has-text('SensorToMechanismRatio') input")
    type_unfinished(ratio, "0")
    page.keyboard.press("Enter")
    banner("SensorToMechanismRatio must be a number from -1000 to 1000, but not 0.")
    assert snapshot() == before and ratio.input_value() == "1", "a ratio of 0 was accepted"
    kp = pane("label:text-matches('^kP') input")
    type_unfinished(kp, "1e39")
    page.keyboard.press("Enter")
    assert snapshot() == before and kp.input_value() == "0", "1e39 was accepted"


def fitting_sensors():
    """A trigger offers the sensors that fit it. A stored link to another one stays, with a warning."""
    sensors = [{"id": name, "kind": "sensor", "name": name.upper(), "port": 0, "deviceType": kind} for name, kind in (
        ("beam", "DIO_DIGITAL_INPUT"), ("coder", "CANCODER"), ("gyro", "PIGEON2"), ("camera", "VISION"))]
    robot = json.loads(project(("SEEN", "trigger", 100, 100), ("AIMED", "trigger", 500, 100), items=sensors))
    robot["items"][0].update(templateId="beam_break", params={"sensorId": "camera", "inverted": False})
    robot["items"][1].update(templateId="vision_aligned", params={"sensorId": "", "maxDistM": 3, "yawTolDeg": 2})
    start(json.dumps(robot))
    sensor = page.locator("#inspectorContent [data-key=sensorId] select")
    offered = lambda: sensor.locator("option").all_inner_texts()
    warnings = lambda: page.locator("#triggersList .missing-link").count()
    problem = "SEEN uses CAMERA, which is not a DIO_DIGITAL_INPUT sensor"
    node("AIMED").click()
    assert offered() == ["Choose…", "CAMERA"], f"offered for a camera: {offered()}"
    page.keyboard.press("Escape")
    node("SEEN").click()
    assert offered() == ["Choose…", "BEAM", "⚠ CAMERA does not fit"], f"offered for a beam break: {offered()}"
    assert sensor.input_value() == "camera" and item("SEEN")["params"]["sensorId"] == "camera", "the link was changed"
    assert warnings() == 1 and problem in page.text_content("#hwConflictBar"), "no warning"
    before = snapshot()
    sensor.select_option("beam")
    assert warnings() == 0 and offered() == ["Choose…", "BEAM"], "the warning stays"
    page.click("#undoBtn")
    assert snapshot() == before and sensor.input_value() == "camera", "one undo does not bring the link back"


def follower_bus():
    start(ROBOT)
    tab("hardware")
    type_unfinished(follower(0, "Bus"), "canivore")
    page.keyboard.press("Enter")
    assert "F0 is on canivore, but its leader ARM is on rio" in page.inner_text("#hwConflictBar"), "no warning"
    type_unfinished(follower(0, "Bus"), "RIO")
    page.keyboard.press("Enter")
    assert not page.is_visible("#hwConflictBar"), page.inner_text("#hwConflictBar")


def no_follower_list():
    """A file can have null instead of a list of followers."""
    start(project(items=[{**SUBSYSTEM, "followers": None}]))
    tab("hardware")
    pane("text=+ Add follower").click()
    assert [f["name"] for f in item("ARM")["followers"]] == ["ARM FOLLOWER 1"], "no follower was added"


def rename_twice():
    """A second rename that starts by ending the first, and then changes nothing, still shows the new name."""
    field = lambda: page.locator(".inline-rename-input")
    robot = json.loads(ROBOT)
    next(entity for entity in robot["items"] if entity["name"] == "IDLE")["assignments"] = {"gone": "x"}  # shows a warning sign
    in_list = lambda key: page.locator(f"[data-key='{key}'] > span").first.text_content()

    def first_on_board():
        node("IDLE").dblclick()

    def first_in_list():
        list_button("IDLE", "Rename").click()

    for key in ("Escape", "Enter"):
        for first in (first_on_board, first_in_list):
            start(json.dumps(robot))
            first()
            page.keyboard.type("score")
            list_button("IDLE", "Rename").click()
            assert field().count() == 1 and field().input_value() == "SCORE", "the second rename does not start with the new name"
            page.keyboard.press(key)
            assert field().count() == 0 and item("SCORE"), f"{key} did not end the rename"
            assert in_list("item-IDLE") == "SCORE", f"after {key} the list shows {in_list('item-IDLE')}"
            assert node("SCORE").count() == 1, f"after {key} the board shows the old name"
            assert page.locator("[data-key=item-IDLE] .missing-link").count() == 1, "the warning sign is gone"
            assert undo_steps() == 1, "the rename is not one undo step"
            page.click("#undoBtn")
            assert in_list("item-IDLE") == "IDLE" and node("IDLE").count() == 1, "undo does not show the old name"

        tab("hardware")
        page.click("[data-key=arm] button[title=Rename]")
        page.keyboard.type("wrist")
        page.click("[data-key=arm] button[title=Rename]")
        page.keyboard.press(key)
        assert item("WRIST") and in_list("arm") == "WRIST", f"after {key} the hardware list shows {in_list('arm')}"

        start()
        save_as("one")
        card("one").locator("text=Rename").click()
        page.keyboard.type("uno")
        page.locator(".save-project-card button:text-is('Rename')").click()
        assert field().input_value() == "uno", "the second rename of a project does not start with the new name"
        page.keyboard.press(key)
        titles = page.locator(".save-project-card strong").all_text_contents()
        assert titles == ["uno"], f"after {key} the cards show {titles}"


def list_and_board():
    """What is done in the lists shows on the board at once."""
    start(ROBOT)
    list_button("IDLE", "Rename").click()
    page.keyboard.type("a much longer name")
    page.keyboard.press("Enter")
    renamed = node("A MUCH LONGER NAME")
    assert renamed.count() == 1, "the board shows the old name"
    assert renamed.evaluate("el => el.offsetWidth >= el.querySelector('.node-label').offsetWidth"), "the node is too small for its name"
    list_button("IDLE", "Delete").click()
    assert renamed.count() == 0, "the deleted state is still on the board"
    node("BUSY").click(button="right")
    before = snapshot()
    list_button("BUSY", "Add to board").click()
    assert node("BUSY").count() == 1 and list_button("BUSY", "Add to board").count() == 0, "it was not added to the board"
    after = snapshot()
    page.keyboard.press("ControlOrMeta+z")
    assert snapshot() == before and node("BUSY").count() == 0, "adding to the board is not an undo step"
    page.keyboard.press("ControlOrMeta+y")
    assert snapshot() == after, "redo did not add it again"



def several_kinds_selected():
    """With more than one object selected, whatever their kinds, the inspector shows the hint."""
    text = json.loads(project(("IDLE", "state", 100, 100), ("WAIT", "trigger", 100, 300), items=[SUBSYSTEM]))
    text["notBlocks"] = [{"id": "not", "position": [500, 100]}]
    text["arrows"] = [{"id": "edge", "startNodeId": "node-1", "endNodeId": "node-2", "waypoints": []}]
    objects = {"a state": lambda **how: node("IDLE").click(**how), "a trigger": lambda **how: node("WAIT").click(**how),
               "a NOT block": lambda **how: page.click(".not-tile", **how),
               "an edge": lambda: page.mouse.click(*page.evaluate("""() => {
                   const path = document.querySelector('.edge-hit');
                   const { x, y } = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM());
                   return [x, y]; }"""))}
    for first, second in (("a state", "a trigger"), ("a state", "a NOT block"), ("a NOT block", "a trigger"), ("an edge", "a state"), ("an edge", "a NOT block")):
        start(json.dumps(text))
        objects[first]()
        objects[second](modifiers=["Shift"])
        assert page.evaluate("async () => (await import('./src/graph/selection.js')).selection.size") == 2, f"{first} and {second} are not both selected"
        shown = page.inner_text("#inspectorContent")
        assert shown == "Select one state or trigger.", f"{first} and {second}: the inspector shows {shown[:60]!r}"


def tolerance_unit():
    """The tolerance is for a position or a velocity, so its label shows both units."""
    trigger = {"id": "at", "kind": "trigger", "name": "AT", "source": "template", "templateId": "at_setpoint",
               "params": {"subsystemId": "arm", "tolerance": 1, "holdTimeSec": 0}}
    for basis, expected in ((None, "rot, or rot/s for velocity"), ("rot_rpm", "rot, or rpm for velocity"), ("m", "m, or m/s for velocity"),
                            ("deg", "deg, or deg/s for velocity")):
        text = json.loads(project(items=[{**SUBSYSTEM, **({"unitBasis": basis} if basis else {})}, trigger]))
        text["nodes"] = [{"id": "node-1", "itemId": "at", "position": [100, 100], "notSide": None}]
        start(json.dumps(text))
        node("AT").click()
        label = page.locator("#inspectorContent [data-key=tolerance]")
        assert label.text_content().strip() == f"Tolerance ({expected})", f"{basis}: the label is '{label.text_content()}'"
        page.select_option("#inspectorContent [data-key=subsystemId] select", "")
        wait_until(lambda: label.text_content().strip() == "Tolerance", "there is a unit without a subsystem")


def old_errors():
    """An error goes when a later add or rename succeeds, except one that stays until it is closed."""
    def rename(row):
        def action():
            page.click(f"{row} button[title=Rename]")
            page.keyboard.type("renamed")
            page.keyboard.press("Enter")
        return action

    def rename_substate():
        page.locator("#hwDetailPane .hw-name-input").last.fill("renamed")
        page.keyboard.press("Enter")

    actions = {
        "a state": ("fsm", lambda: add_state("new")), "a trigger": ("fsm", lambda: page.click("#spawnTriggerTemplateBtn")),
        "a NOT block": ("fsm", lambda: page.click("#spawnNotBtn")), "a renamed state": ("fsm", rename("#statesList")),
        "a subsystem": ("hardware", lambda: page.click("#hwAddSubsystemBtn")), "a follower": ("hardware", lambda: page.click("text=+ Add follower")),
        "a substate": ("hardware", lambda: page.click("text=+ Add substate")), "a renamed substate": ("hardware", rename_substate),
        "a decision": ("hardware", lambda: add_input("decision")), "a request": ("hardware", lambda: add_input("request")),
        "an option": ("hardware", lambda: (open_hardware("LEVEL"), page.click("text=+ Add option"))),
        "a renamed option": ("hardware", lambda: (open_hardware("LEVEL"), rename_substate())),
        "a renamed decision": ("hardware", rename("#hwInputsList")),
        "a renamed project": ("saves", lambda: rename_card("robot", "renamed")),
        "a duplicated project": ("saves", lambda: card("robot").locator("text=Duplicate").click()),
        "a state put back on the board": ("fsm", lambda: page.click("#statesList button[title='Add to board']")),
    }
    message = lambda: page.is_visible("#statusBanner")
    for name, (view, action) in actions.items():
        start(project(("IDLE", "state", 100, 100), items=[SUBSYSTEM, {"id": "spare", "kind": "state", "name": "SPARE"},
            {"id": "level", "kind": "decision", "name": "LEVEL", "options": [{"id": "l3", "name": "L3"}]}]))
        save_as("robot")
        tab("fsm")
        add_state("idle")
        banner("already exists")
        tab(view)
        assert message(), "changing the tab closed the message"
        action()
        page.wait_for_timeout(100)  # not long enough for it to go by itself
        assert not message(), f"{name}: the message is still shown"

    start(TWO_NODES)
    page.evaluate("() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; }")
    save_as("robot")
    banner("storage is full")
    tab("fsm")
    add_state("new")
    page.wait_for_timeout(50)
    assert item("NEW") and message(), "adding a state closed the message that stays"
    page.click("#closeBannerBtn")

    # One click refuses a name and adds a state: the refusal must be seen.
    page.fill("#stateName", "other")
    page.click("#statesList [data-key=item-IDLE] button[title=Rename]")
    page.keyboard.type("new")
    page.click("#addStateBtn")
    assert item("OTHER") and item("IDLE"), "the state was not added"
    banner("already exists")


# Decisions and requests.
INPUTS = json.loads(project(("AT", "trigger", 100, 100), ("ASK", "trigger", 500, 100), items=[
    SUBSYSTEM, {"id": "beam", "kind": "sensor", "name": "BEAM", "port": 3, "deviceType": "DIO_DIGITAL_INPUT"},
    {"id": "level", "kind": "decision", "name": "LEVEL", "options": [{"id": "l3", "name": "L3"}, {"id": "l4", "name": "L4"}], "defaultOptionId": "l3"},
    {"id": "side", "kind": "decision", "name": "SIDE", "options": [{"id": "left", "name": "LEFT"}]},
    {"id": "score", "kind": "request", "name": "SCORE", "remember": True}]))
INPUTS["items"][0].update(templateId="decision_is", params={"decisionId": "level", "optionId": "l4"})
INPUTS["items"][1].update(templateId="requested", params={"requestId": "score"})
INPUTS = json.dumps(INPUTS)


def one_step(action):
    """Runs an edit, and checks that one undo reverts it and one redo restores it."""
    before = snapshot()
    action()
    after = snapshot()
    assert after != before, "nothing changed"
    page.click("#undoBtn")
    assert snapshot() == before, "one undo did not revert it"
    page.click("#redoBtn")
    assert snapshot() == after, "redo did not restore it"


def add_input(kind, name=""):
    page.select_option("#hwInputTypeSelect", kind)
    page.fill("#hwNewInputName", name)
    page.click("#hwAddInputBtn")


def open_hardware(name):
    page.locator(f".hw-list-item[data-key='{item(name)['id']}'] .hw-item-name").click()


def enter(field, text):
    type_unfinished(field, text)
    page.keyboard.press("Enter")


def param(key):
    return page.locator(f"#inspectorContent [data-key={key}] select")


def offered(dropdown):
    return dropdown.locator("option").all_inner_texts()


def shown(dropdown):
    return dropdown.evaluate("el => el.selectedOptions[0]?.text")


starting = lambda: pane("label:has-text('Starting option') select")
remembers = lambda: pane("label:has-text('Remember early press') input")


def one_confirm_for_two_paths():
    """The L3 and L4 paths check one decision and wait for one request, made through the interface, saved and loaded."""
    start()
    tab("hardware")
    one_step(lambda: add_input("decision", "target level"))
    assert pane("h3").all_text_contents() == ["TARGET LEVEL"], "a new decision is not opened"
    assert not item("TARGET LEVEL").get("options") and shown(starting()) == "None", "a new decision has options"
    for name in ("l3", "l4"):
        one_step(lambda: pane("text=+ Add option").click())
        one_step(lambda: enter(pane(".hw-name-input").last, name))
    one_step(lambda: starting().select_option(label="L3"))
    one_step(lambda: add_input("request", "confirm score"))
    assert pane("h3").all_text_contents() == ["CONFIRM SCORE"] and remembers().is_checked(), "a new request forgets early presses"
    assert not {"port", "deviceType"} & {*item("TARGET LEVEL"), *item("CONFIRM SCORE")}, "they have a port"

    def place(name, x, y):
        box = node(name).bounding_box()
        drag(node(name), x - box["x"], y - box["y"])

    tab("fsm")
    add_state("ready")
    place("READY", 600, 150)
    paths = (("L3", 380), ("L4", 800))
    for level, x in paths:
        for name, template, y in ((f"WANT {level}", "decision_is", 300), (f"CONFIRM {level}", "requested", 450)):
            page.select_option("#triggerTemplateSelect", template)
            page.fill("#triggerTemplateName", name)
            page.click("#spawnTriggerTemplateBtn")
            place(name, x, y)
        add_state(f"score {level}")
        place(f"SCORE {level}", x, 600)
    for level, _ in paths:
        page.keyboard.press("Escape")
        node(f"WANT {level}").click()
        assert offered(param("optionId")) == ["Choose…"], "options are offered before a decision is chosen"
        one_step(lambda: param("decisionId").select_option(label="TARGET LEVEL"))
        assert offered(param("optionId")) == ["Choose…", "L3", "L4"], offered(param("optionId"))
        one_step(lambda: param("optionId").select_option(label=level))
        page.keyboard.press("Escape")
        node(f"CONFIRM {level}").click()
        assert offered(param("requestId")) == ["Choose…", "CONFIRM SCORE"], offered(param("requestId"))
        one_step(lambda: param("requestId").select_option(label="CONFIRM SCORE"))
        chain = ("READY", f"WANT {level}", f"CONFIRM {level}", f"SCORE {level}")
        node(chain[0]).locator(".connect-handle").click()
        for name in chain[1:]:
            one_step(lambda: node(name).click()) if name == chain[-1] else node(name).click()
        page.keyboard.press("Escape")

    def check_all():
        stored = json.loads(snapshot())
        entities, nodes = ({entry["id"]: entry for entry in stored[key]} for key in ("items", "nodes"))
        name = lambda node_id: entities[nodes[node_id]["itemId"]]["name"]
        arrows = {(name(arrow["startNodeId"]), name(arrow["endNodeId"])) for arrow in stored["arrows"]}
        assert arrows == {pair for level, _ in paths for pair in (
            ("READY", f"WANT {level}"), (f"WANT {level}", f"CONFIRM {level}"), (f"CONFIRM {level}", f"SCORE {level}"))}, arrows
        decision, request = item("TARGET LEVEL"), item("CONFIRM SCORE")
        ids = {option["name"]: option["id"] for option in decision["options"]}
        assert [*ids] == ["L3", "L4"] and decision["defaultOptionId"] == ids["L3"] and request["remember"] is True, "wrong hardware"
        for level, _ in paths:
            assert item(f"WANT {level}")["params"] == {"decisionId": decision["id"], "optionId": ids[level]}, f"wrong option for {level}"
            assert item(f"CONFIRM {level}")["params"] == {"requestId": request["id"]}, f"wrong request for {level}"
        assert not page.locator(".missing-link").count() and not page.text_content("#hwConflictBar"), "there is a warning"

    check_all()
    save_as("robot")
    counts = lambda: card("robot").locator("small").text_content()
    assert counts().endswith("0 sensors · 1 decisions · 1 requests"), counts()
    before = snapshot()
    page.reload()
    page.wait_for_selector("#inspectorContent p")
    tab("saves")
    card("robot").locator("text=Load").click()
    banner("Loaded")
    assert snapshot() == before, "saving and loading changed the project"
    check_all()
    tab("hardware")
    for name, users in (("TARGET LEVEL", "WANT L3, WANT L4"), ("CONFIRM SCORE", "CONFIRM L3, CONFIRM L4")):
        open_hardware(name)
        text = pane(".hw-column").text_content()
        assert users in text and "Robot code sets this" in text, f"{name} is described as {text}"


def edits_of_inputs():
    start(INPUTS)
    tab("hardware")
    rows = page.locator("#hwInputsList .hw-list-item")
    texts = [" ".join(row.text_content().replace("✎", " ").split()) for row in rows.all()]
    assert [text.replace(" ×", "").upper() for text in texts] == ["LEVELDECISION", "SIDEDECISION", "SCOREREQUEST"], f"the list shows {texts}"
    assert not rows.locator(".add-to-board").count(), "they can be added to the board"
    open_hardware("LEVEL")
    one_step(lambda: enter(row("l4", ".hw-name-input"), "top"))
    one_step(lambda: starting().select_option(label="TOP"))
    one_step(lambda: starting().select_option(label="None"))
    assert not item("LEVEL").get("defaultOptionId"), "None is not stored as none"
    one_step(lambda: row("l3", "button").click())
    open_hardware("SCORE")
    one_step(lambda: remembers().click())
    assert item("SCORE")["remember"] is False, "unchecking it is not stored"

    def rename():
        page.click("[data-key=score] button[title=Rename]")
        page.keyboard.type("level")  # a decision's name is free for a request
        page.keyboard.press("Enter")

    one_step(rename)
    one_step(lambda: page.click("[data-key=side] button[title=Delete]"))
    assert item("SIDE") is None, "the wrong row was deleted"

    tab("fsm")
    node("ASK").click()
    one_step(lambda: param("requestId").select_option(""))
    tab("hardware")
    assert "No trigger uses" in pane(".hw-column").text_content(), "it does not say that no trigger uses it"


def change_decision():
    """The option belongs to the decision, so another decision clears it in the same undo step."""
    start(INPUTS)
    node("AT").click()
    before = snapshot()
    param("decisionId").select_option("level")
    assert snapshot() == before and page.is_disabled("#undoBtn"), "choosing the same decision changed something"
    one_step(lambda: param("decisionId").select_option("side"))
    assert item("AT")["params"] == {"decisionId": "side", "optionId": ""}, item("AT")["params"]
    assert offered(param("optionId")) == ["Choose…", "LEFT"] and shown(param("optionId")) == "Choose…", "the old option is still shown"
    param("optionId").select_option("left")
    one_step(lambda: param("decisionId").select_option(""))
    assert item("AT")["params"] == {"decisionId": "", "optionId": ""}, item("AT")["params"]
    assert offered(param("optionId")) == ["Choose…"], "options are offered without a decision"
    for _ in range(3):
        page.click("#undoBtn")
    assert snapshot() == before and shown(param("optionId")) == "L4", "undo does not bring the option back"


def deleted_inputs():
    """Links to a deleted decision, option or request stay, with a warning."""
    def warnings(area):
        return page.locator(f"{area} .missing-link").evaluate_all("list => list.map((el) => el.title)")

    problems = lambda: page.locator("#hwConflictBar button").all_text_contents()
    start(INPUTS)
    tab("hardware")
    open_hardware("LEVEL")
    for key in ("l3", "l4"):
        one_step(lambda: row(key, "button").click())
    assert shown(starting()) == "⚠ Deleted option" and item("LEVEL")["defaultOptionId"] == "l3", "the starting option was changed"
    assert warnings("#hwInputsList") == ["Uses a deleted starting option"], warnings("#hwInputsList")
    assert problems() == ["trigger AT uses a deleted option of LEVEL", "decision LEVEL uses a deleted starting option"], problems()
    tab("fsm")
    node("AT").click()
    assert (shown(param("decisionId")), shown(param("optionId"))) == ("LEVEL", "⚠ Deleted option"), "the deleted option is not shown"
    tab("hardware")
    for key in ("level", "score"):
        one_step(lambda: page.click(f"[data-key={key}] button[title=Delete]"))
    assert problems() == ["trigger AT uses a deleted decision", "trigger ASK uses a deleted request"], problems()
    assert warnings("#triggersList") == ["Uses a deleted decision", "Uses a deleted request"], warnings("#triggersList")
    tab("fsm")
    assert (shown(param("decisionId")), shown(param("optionId"))) == ("⚠ Deleted decision", "⚠ Deleted option"), "the deleted decision is not shown"
    page.keyboard.press("Escape")
    node("ASK").click()
    assert shown(param("requestId")) == "⚠ Deleted request", "the deleted request is not shown"
    assert item("AT")["params"] == {"decisionId": "level", "optionId": "l4"} and item("ASK")["params"] == {"requestId": "score"}, "a link was changed"


def four_kinds_of_hardware():
    """Every kind opens its own editor. Only a subsystem has a preview."""
    start(INPUTS)
    tab("hardware")
    assert pane("h3").first.text_content() == "ARM motors", "a subsystem is not opened first"
    before = snapshot()
    kinds = {"ARM": "+ Add substate", "BEAM": "DIO port", "LEVEL": "+ Add option", "SCORE": "Remember early press"}
    for first in kinds:
        for name in kinds:
            for opened in (first, name):
                open_hardware(opened)
                text = page.text_content("#hwDetailPane")
                assert [kind for kind, sign in kinds.items() if sign in text] == [opened], f"{opened} shows {text[:80]}"
                assert page.locator(".hw-list-item.active").get_attribute("data-key") == item(opened)["id"], f"{opened} is not marked"
                assert pane(".preview-panel").count() == (opened == "ARM"), f"wrong preview for {opened}"
    assert snapshot() == before and page.is_disabled("#undoBtn"), "selecting changed the project"
    page.locator("[data-key=side] .hw-item-name").press("Enter")
    assert pane("h3").all_text_contents() == ["SIDE"], "Enter does not open a decision"

    # The first subsystem or sensor is open at the start, or else the first decision or request.
    entries = json.loads(INPUTS)["items"]
    for kinds_left, title in ((("request", "decision", "sensor"), "BEAM"), (("request", "decision"), "LEVEL")):
        entries = [entry for entry in reversed(entries) if entry["kind"] in kinds_left]
        start(project(items=entries))
        tab("hardware")
        assert pane("h3").all_text_contents() == [title] and not pane(".preview-panel").count(), f"{title} is not open"


def focus_while_adding_options():
    start()
    tab("hardware")
    add_input("decision")
    pane("text=+ Add option").focus()
    for count in range(1, 5):
        page.keyboard.press("Enter")
        added = [option["name"] for option in item("DECISION 1")["options"]]
        assert added == [f"OPTION {n}" for n in range(1, count + 1)], added
        assert page.evaluate("document.activeElement.textContent") == "+ Add option", f"after {count} options the focus is on '{focused()}'"
    type_unfinished(pane(".hw-name-input").first, "left")
    page.keyboard.press("Tab")
    assert page.evaluate("document.activeElement.ariaLabel") == "Delete LEFT", f"after a rename the focus is on '{focused()}'"
    page.keyboard.press("Enter")
    assert page.evaluate("document.activeElement.ariaLabel") == "Delete OPTION 2", "a delete lost the focus"


def enter_adds():
    """Enter in a name field adds, and the next name can be typed at once."""
    def on_board():
        return [node["itemId"] for node in json.loads(snapshot())["nodes"]]

    start()
    page.click("#stateName")
    page.keyboard.type("idle")
    page.keyboard.down("Enter")
    page.keyboard.down("Enter")  # held down
    page.keyboard.up("Enter")
    assert not page.is_visible("#statusBanner"), "holding Enter adds again"
    before = snapshot()
    page.keyboard.type("ready")
    page.keyboard.press("Enter")
    assert item("READY") and len(on_board()) == 2, "the second name was not added"
    after = snapshot()
    page.click("#undoBtn")
    assert snapshot() == before, "adding is not one undo step"
    page.click("#redoBtn")
    assert snapshot() == after, "redo moved the node"
    page.click("#stateName")
    page.keyboard.press("ControlOrMeta+z")
    assert snapshot() == before, "the shortcut does not undo what Enter added"
    page.keyboard.press("ControlOrMeta+y")
    assert snapshot() == after, "the shortcut does not redo it"
    page.keyboard.type("x")
    page.keyboard.press("Backspace")
    page.keyboard.press("ControlOrMeta+z")
    assert snapshot() == after, "undo in a field with its own history changed the project"
    type_unfinished(page.locator("#stateName"), "idle")
    page.keyboard.press("Enter")
    banner("already exists")
    assert page.input_value("#stateName") == "idle" and snapshot() == after, "an error lost the typed name"

    page.click(".tpl-creator-summary")
    page.fill("#customTriggerName", "fast")
    page.fill("#customTriggerSymbol", "isFast")
    page.locator("#customTriggerDesc").dispatch_event("keydown", {"key": "Enter", "isComposing": True})
    assert not item("FAST"), "Enter added while text was being composed"
    page.press("#customTriggerDesc", "Enter")
    assert item("FAST")["symbol"] == "isFast", "Enter in the notes does not add the trigger"
    page.keyboard.type("slow")
    assert page.input_value("#customTriggerName") == "slow", "the next name cannot be typed"

    tab("hardware")
    for name, field in (("ARM", "#hwNewSubsystemName"), ("BEAM", "#hwNewSensorName"), ("LEVEL", "#hwNewInputName")):
        page.fill(field, name)
        page.press(field, "Enter")
        assert item(name) and page.input_value(field) == "", f"Enter does not add {name}"
        assert page.evaluate("'#' + document.activeElement.id") == field, f"adding {name} moved the focus"


def state_and_trigger_names():
    """A state and a trigger can have the same name, however they get it."""
    start()
    page.click(".tpl-creator-summary")
    for name, state_first, field in (("ONE", True, "#triggerTemplateName"), ("TWO", False, "#triggerTemplateName"), ("THREE", False, "#customTriggerName")):
        for selector in ("#stateName", field) if state_first else (field, "#stateName"):
            page.fill(selector, name)
            page.press(selector, "Enter")
    page.locator("#statesList [data-key] button[title=Rename]").first.click()
    page.keyboard.type("four")
    page.keyboard.press("Enter")
    page.locator("#triggersList [data-key] button[title=Rename]").first.click()
    page.keyboard.type("four")
    page.keyboard.press("Enter")
    kinds = lambda: sorted((entry["name"], entry["kind"]) for entry in json.loads(snapshot())["items"])
    assert kinds() == [(name, kind) for name in ("FOUR", "THREE", "TWO") for kind in ("state", "trigger")], kinds()
    page.locator("#board .state", has_text="FOUR").locator(".connect-handle").click()
    page.locator("#board .trigger", has_text="FOUR").click()
    page.keyboard.press("Escape")
    page.evaluate("""async () => { const { graphObjects } = await import('./src/graph/board.js');
        const { setSelected } = await import('./src/graph/selection.js');
        setSelected([...graphObjects.values()].find((o) => o.points), true); }""")
    assert "From state FOUR to trigger FOUR" in page.text_content("#inspectorContent"), page.text_content("#inspectorContent")
    after = snapshot()
    save_as("names")
    page.click(".save-project-card >> text=Load")
    assert snapshot() == after, "it does not load as it was"


def copies():
    """One trigger can be on the board several times, and the copies share its name and settings."""
    start(project(*[(f"L{n}", "state", 40 + 240 * (n - 1), 20) for n in (1, 2, 3)],
                  *[(f"TO L{n}", "state", 40 + 240 * (n - 1), 500) for n in (1, 2, 3)]))
    for _ in range(3):
        page.press("#triggerTemplateName", "Enter")
    names = [entry["name"] for entry in json.loads(snapshot())["items"] if entry["kind"] == "trigger"]
    assert names == ["CONTROLLER BUTTON", "CONTROLLER BUTTON 2", "CONTROLLER BUTTON 3"], names
    for name in names[1:]:
        page.get_by_role("button", name=f"Delete trigger {name}", exact=True).click()

    nodes = lambda: [n for n in json.loads(snapshot())["nodes"] if n["itemId"] == item("CONTROLLER BUTTON")["id"]]
    add = page.locator("#triggersList .add-to-board")
    before = snapshot()
    add.click()
    assert len(nodes()) == 2, "the button does not add a copy"
    after = snapshot()
    page.click("#undoBtn")
    assert snapshot() == before, "adding a copy is not one undo step"
    page.click("#redoBtn")
    assert snapshot() == after, "redo does not add it again"
    node("CONTROLLER").last.click()
    page.keyboard.press("ControlOrMeta+d")
    assert len(nodes()) == 3 and page.locator("#board .node.selected").count() == 1, "the shortcut does not add and select a copy"
    assert "On the board 3 times" in page.text_content("#inspectorContent"), "the inspector does not mention the copies"
    page.get_by_role("button", name="Connect trigger CONTROLLER BUTTON, copy 3 of 3", exact=True).wait_for()

    # Each path runs through its own copy.
    for n in (1, 2, 3):
        page.locator("#board .node", has=page.locator(f".node-label:text-is('L{n}')")).locator(".connect-handle").click()
        node("CONTROLLER").nth(n - 1).click()
        node(f"TO L{n}").click()
        page.keyboard.press("Escape")
    assert len(json.loads(snapshot())["arrows"]) == 6, "the paths are not connected"

    before = snapshot()
    node("CONTROLLER").first.dblclick()
    assert [n["notSide"] for n in nodes()] == ["left", None, None], "NOT is shared"
    page.click("#undoBtn")
    page.locator("#triggersList button[title=Rename]").click()
    page.keyboard.type("score")
    page.keyboard.press("Enter")
    assert page.locator("#board .trigger .node-label").all_text_contents() == ["SCORE"] * 3, "a copy shows another name"
    page.click("#undoBtn")
    node("CONTROLLER").first.click(button="right")
    assert len(nodes()) == 2, "removing a copy removes others"
    page.click("#undoBtn")
    page.locator("#triggersList button[title=Delete]").click()
    assert node("CONTROLLER").count() == 0, "deleting the trigger leaves copies"
    page.click("#undoBtn")
    assert snapshot() == before, "deleting the trigger is not one undo step"
    save_as("copies")
    page.click(".save-project-card >> text=Load")
    assert snapshot() == before, "it does not load as it was"


def substates_table():
    """The Substates tab edits, copies and repairs the assignments of every state."""
    state = lambda name, **assignments: {"id": f"item-{name}", "kind": "state", "name": name, "assignments": assignments}
    lift = {**SUBSYSTEM, "id": "lift", "name": "LIFT", "port": 2, "substates": [{**SUBSYSTEM["substates"][0], "id": "high", "name": "HIGH"}]}
    cell = lambda name: page.get_by_label(name, exact=True)
    assignments = lambda name: item(name).get("assignments", {})

    def is_one_step(action, name, expected):
        before = snapshot()
        action()
        assert assignments(name) == expected, f"{name} has {assignments(name)}, not {expected}"
        page.click("#undoBtn")
        assert snapshot() == before, "it is not one undo step"
        page.click("#redoBtn")
        assert assignments(name) == expected, "redo does not bring it back"

    start(project(items=[SUBSYSTEM, lift, state("IDLE"), state("SCORE", arm="s1", lift="gone"), state("OLD", gone="x", arm="s2")]))
    tab("assign")
    assert page.locator("#assignArea tbody th").count() == 3, "a state that is not on the board is missing"
    is_one_step(lambda: cell("ARM in IDLE").select_option(label="S3"), "IDLE", {"arm": "s3"})
    assert cell("LIFT in SCORE").locator("option:checked").text_content() == "⚠ Deleted substate", "a broken link is not shown"
    copy = cell("Copy to OLD from another state")

    def copy_from(name):
        copy.click()
        page.locator("#choiceDialogue").get_by_role("button", name=name, exact=True).click()
        page.wait_for_selector("#choiceDialogue", state="hidden")

    before = snapshot()
    copy.press("Enter")
    page.wait_for_selector("#choiceDialogue")
    assert page.locator("#choiceList button").all_text_contents() == ["IDLE", "SCORE"], "it does not offer the other states"
    page.keyboard.press("ControlOrMeta+s")
    page.keyboard.press("Escape")
    assert snapshot() == before and not page.is_visible("#choiceDialogue"), "Escape does not cancel"
    assert copy.evaluate("el => el === document.activeElement"), "closing the dialog loses the focus"
    assert page.evaluate("localStorage.getItem('monophonic_graph_projects')") is None, "Ctrl+S works behind the dialog"
    is_one_step(lambda: copy_from("SCORE"), "OLD", {"arm": "s1"})
    assert cell("ARM in OLD").input_value() == "s1", "the row does not show the copy"
    before = snapshot()
    copy_from("SCORE")
    assert snapshot() == before, "copying the same again changes the order"
    page.click("#undoBtn")
    assert assignments("OLD") == {"gone": "x", "arm": "s2"}, "copying the same again is an undo step"
    is_one_step(cell("Remove the deleted subsystem from OLD").click, "OLD", {"arm": "s2"})
    tab("fsm")
    page.click("#statesList [data-key=item-IDLE] .add-to-board")
    node("IDLE").click()
    page.locator("#inspectorContent select").first.select_option(label="S4")
    tab("assign")
    assert cell("ARM in IDLE").input_value() == "s4", "the table and the inspector differ"

    start()
    tab("assign")
    hints = lambda: page.inner_text("#assignArea")
    assert "Add a state" in hints() and "Add a subsystem" in hints(), f"an empty project shows '{hints()}'"


def large_substates_table():
    """In a table larger than the screen, an edit keeps scroll position and focus, and the names stay in view."""
    start(project(items=[*({**SUBSYSTEM, "id": f"sub{n}", "name": f"SUB{n}", "port": n,
                             "substates": [{**SUBSYSTEM["substates"][0], "id": f"high{n}"}]} for n in range(12)),
                         *({"id": f"state{n}", "kind": "state", "name": f"STATE{n}"} for n in range(30))]))
    tab("assign")
    choice = page.get_by_label("SUB8 in STATE25", exact=True)
    choice.focus()
    scrolled = lambda: page.locator("#assignArea").evaluate("el => [el.scrollLeft, el.scrollTop]")
    before = scrolled()
    assert min(before) > 0, f"the table is not scrolled: {before}"
    page.keyboard.press("s")  # chooses the first substate
    wait_until(lambda: item("STATE25").get("assignments") == {"sub8": "high8"}, "the keyboard does not choose a substate")
    assert scrolled() == before, "an edit scrolls the table"
    assert page.evaluate("document.activeElement.ariaLabel") == "SUB8 in STATE25", "an edit moves the focus"
    corner, title, name = (page.locator(f"#assignArea {cell}").bounding_box() for cell in
                           ("thead th >> nth=0", "thead th:text-is('SUB8')", "tbody th:has-text('STATE25')"))
    assert title["y"] == corner["y"] and name["x"] == corner["x"], "the names scroll out of view"
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "the page scrolls sideways"


def scrolling_names():
    """A long name scrolls in its row, beside the buttons, and only such a name is a stop for Tab."""
    long = "SCORE CORAL ON LEVEL FOUR OF THE LEFT SIDE"
    start(project((long, "trigger", 100, 100), ("SEEN", "trigger", 100, 300)))
    rows = page.locator("#triggersList > *")
    for row in rows.all():
        name = row.locator(".scrolling-name").bounding_box()
        for button in row.locator("button").all():
            box = button.bounding_box()
            assert box["x"] >= name["x"] + name["width"] and box["y"] < name["y"] + name["height"], "a button is not beside the name"
    page.focus("#spawnNotBtn")
    stops = []
    for _ in range(5):
        page.keyboard.press("Tab")
        stops.append(page.evaluate("document.activeElement.title"))
    assert stops == [long, "Rename", "Delete", "Add another copy to the board", "Rename"], stops
    name = rows.first.locator(".scrolling-name")
    name.focus()
    page.keyboard.press("ArrowRight")
    page.wait_for_function("document.activeElement.scrollLeft > 0")


def guide():
    """An empty board says how to start, also after an undo or a load."""
    shown = lambda: page.is_visible("#boardGuide")
    start()
    assert shown(), "an empty board shows no guide"
    add_state("idle")
    assert not shown(), "the guide covers a node"
    page.click("#undoBtn")
    assert shown(), "undo does not bring the guide back"
    page.click("#spawnNotBtn")
    assert not shown(), "the guide covers a NOT block"
    start(TWO_NODES)
    assert not shown(), "the guide covers a loaded project"


def hide_sides():
    """H hides both side panels, or shows them again, unless it is typed."""
    def width():
        page.wait_for_function("() => [...document.querySelectorAll('.side')].every((side) => !side.getAnimations().length)")
        return page.locator(".workspace").bounding_box()["width"]

    start(TWO_NODES)
    page.set_viewport_size({"width": 1366, "height": 768})
    assert width() >= 846, f"the board has {width()} px with both panels"
    before = snapshot()
    page.focus("#statesList button")
    page.keyboard.press("h")
    assert width() >= 1290, f"the board has {width()} px without the panels"
    assert page.evaluate("document.activeElement.id") == "toggleLeftSide", "hiding the panel lost focus"
    page.reload()
    page.wait_for_selector("#inspectorContent p", state="attached")
    assert width() >= 1290, "the panels came back after a reload"
    page.keyboard.press("h")
    assert width() < 900, "H does not show the panels"
    page.click("#toggleRightSide")
    page.keyboard.press("h")
    assert width() >= 1290, "H does not hide the other panel"

    page.keyboard.press("h")
    choose_file("start.mono.json", before)
    page.wait_for_selector("#statusBanner.visible:has-text('Loaded')")
    page.click("#stateName")
    page.keyboard.type("hf")
    assert page.input_value("#stateName") == "hf" and width() < 900, "H in a field is not only typed"
    page.focus("#statesList button")
    page.keyboard.press("Control+h")
    tab("saves")
    page.keyboard.press("h")
    tab("fsm")
    assert width() < 900, "H works with Ctrl or on another tab"
    assert snapshot() == before and page.is_disabled("#undoBtn"), "H changed the project"


def go_to_problems():
    """A click on a problem opens the field that has it, and changes nothing."""
    trigger = lambda key, name, sensor_id: {"id": key, "kind": "trigger", "name": name, "source": "template", "templateId": "beam_break",
                                            "params": {"sensorId": sensor_id, "inverted": False}}
    robot = json.loads(project(("IDLE", "state", 100, 100), ("SCORE", "state", 2600, 3000), items=[
        {**SUBSYSTEM, "followers": [{"id": "f", "name": "F1", "port": 1, "canBus": "canivore", "motorAlignment": "Aligned"}]},
        {"id": "level", "kind": "decision", "name": "LEVEL", "options": [], "defaultOptionId": "gone"},
        trigger("seen", "SCORE", "gone"), trigger("spare", "SPARE", "gone")]))
    robot["items"][1]["assignments"] = {"arm": "s1", "old": "x"}
    robot["nodes"] += [{"id": f"copy-{x}", "itemId": "seen", "position": [x, 1500], "notSide": None} for x in (100, 2000)]
    start(json.dumps(robot))
    before = snapshot()
    opener = page.get_by_role("button", name="⚠ 5 problems")
    focused = lambda: page.evaluate("document.activeElement.closest('[data-key]:not(button)')?.dataset.key ?? document.activeElement.id")
    is_open = lambda: opener.get_attribute("aria-expanded") == "true" and page.is_visible("#problemsList")
    selected = lambda: page.locator("#board .node.selected")

    def go(text, where="#problemsList"):
        page.locator(f"{where} button", has_text=text).click()

    def all_in_view():
        view = page.locator("#viewport").bounding_box()
        boxes = [el.bounding_box() for el in selected().all()]
        return all(box["x"] >= view["x"] and box["y"] >= view["y"] and box["x"] + box["width"] <= view["x"] + view["width"]
                   and box["y"] + box["height"] <= view["y"] + view["height"] for box in boxes)

    assert not is_open(), "the list is open at first"
    page.keyboard.press("h")
    opener.focus()
    page.keyboard.press("Enter")
    page.locator("#problemsList button", has_text="state SCORE uses a deleted subsystem").focus()
    for _ in range(2):  # held down, so the key repeats
        page.keyboard.down("Enter")
    page.keyboard.up("Enter")
    assert snapshot() == before, "holding Enter also presses the button it goes to"
    assert focused() == "old" and selected().count() == 1 and all_in_view(), f"a state out of view: focus on {focused()}"
    assert is_open(), "a redraw closed the list"
    go("trigger SCORE")
    assert focused() == "sensorId" and selected().count() == 2 and all_in_view(), f"a trigger with copies: focus on {focused()}"
    page.evaluate("document.getElementById('triggers').open = false")
    go("trigger SPARE")
    assert focused() == "spare" and page.locator("#triggersList [data-key=spare]").is_visible(), f"a trigger off the board: focus on {focused()}"
    go("F1 is on canivore")
    assert focused() == "canBus" and page.is_visible("#hwDetailPane"), f"a follower: focus on {focused()}"
    go("decision LEVEL", "#hwConflictBar")
    assert focused() == "defaultOptionId", f"a decision: focus on {focused()}"
    go("trigger SCORE", "#hwConflictBar")
    assert focused() == "sensorId" and page.is_visible("#board"), f"from the Hardware tab: focus on {focused()}"
    assert snapshot() == before and page.is_disabled("#undoBtn"), "going to a problem changed the project"
    page.locator("#problemsList button").first.focus()
    page.keyboard.press("Escape")
    assert not is_open() and focused() == "problemsBtn" and selected().count() == 2, "Escape does not only close the list"


def errors_stay():
    """An error stays until Escape, unless that Escape is for something else, and covers nothing."""
    start(TWO_NODES)
    message = lambda: page.is_visible("#statusBanner")
    add_state("idle")
    page.wait_for_timeout(4000)  # a success is gone after 3.5 s
    assert page.get_by_role("alert").inner_text().startswith('"IDLE" already exists'), "the error is gone, or is no alert"
    for selector in ("#toggleRightSide", "#fitBtn", "#zoomLabel"):
        page.click(selector, trial=True)
    node("WAIT").click()
    page.keyboard.press("Escape")
    assert message() and not page.locator(".node.selected").count(), "the Escape that deselects closed the error"
    page.keyboard.press("Escape")
    assert not message(), "Escape does not close the error"


run([
    ("empty project", empty_project),
    ("missing entity", missing_entity),
    ("unfinished text", unfinished_text),
    ("unfinished rename", unfinished_rename),
    ("redraw while typing", redraw_while_typing),
    ("shortcuts on other tabs", shortcuts_on_tabs),
    ("shortcuts behind a question", shortcuts_in_dialogue),
    ("wheel over a number", wheel_over_number),
    ("selection after loading", selection_after_load),
    ("size after a rename", size_after_rename),
    ("right-click while renaming", right_click_rename),
    ("undo while dragging", undo_while_dragging),
    ("click after typing", click_after_typing),
    ("click after a rename", click_after_rename),
    ("keyboard between fields", keyboard_between_fields),
    ("keys after Enter", keys_after_enter),
    ("undo after an edit", undo_after_edit),
    ("focus in lists", focus_in_lists),
    ("kept in place", kept_in_place),
    ("shown after undo", shown_after_undo),
    ("preview after a delete", preview_after_delete),
    ("lost release", lost_release),
    ("touch", touch),
    ("edits without effect", edits_without_effect),
    ("several items", several_items),
    ("refused values", refused_values),
    ("names in use", names_in_use),
    ("default hardware names", default_hardware_names),
    ("same name", same_name),
    ("gain limits", gain_limits),
    ("fitting sensors", fitting_sensors),
    ("follower bus", follower_bus),
    ("no follower list", no_follower_list),
    ("rename twice", rename_twice),
    ("list and board", list_and_board),
    ("several kinds selected", several_kinds_selected),
    ("tolerance unit", tolerance_unit),
    ("old errors", old_errors),
    ("one confirm for two paths", one_confirm_for_two_paths),
    ("edits of decisions and requests", edits_of_inputs),
    ("change the decision", change_decision),
    ("deleted decisions and requests", deleted_inputs),
    ("four kinds of hardware", four_kinds_of_hardware),
    ("focus while adding options", focus_while_adding_options),
    ("Enter adds", enter_adds),
    ("guide on an empty board", guide),
    ("a state and a trigger with one name", state_and_trigger_names),
    ("copies of a trigger", copies),
    ("hide the side panels", hide_sides),
    ("substates table", substates_table),
    ("large substates table", large_substates_table),
    ("scrolling names", scrolling_names),
    ("go to problems", go_to_problems),
    ("errors stay", errors_stay),
])
