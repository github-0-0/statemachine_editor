"""Browser test: fields, shortcuts and redraws never lose work or clicks. Each check starts on a new page.

Run from the project root: python3 tests/editing_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
"""
import json
import math
import sys

sys.dont_write_bytecode = True
from pages import *


def empty_project():
    """Nothing deleted stays on screen when the project becomes empty."""
    def listed():
        return page.locator("#statesList > *, #subsystemsList > *, #subsystemPane h3").count() - 1  # DEFAULT stays

    start()
    tab("subsystems")
    page.click("#addSubsystemBtn")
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
    delete_node(node("GONE"))
    row_button("#statesList > *", "Delete").click()
    page.click("#undoBtn")
    page.click("#redoBtn")
    assert listed() == 0, "redo left the state on screen"


def unfinished_text():
    """Text still being typed survives a redraw."""
    def connect_and_finish():
        """The first click saves the text, and the next one connects."""
        node("WAIT").click()
        node("IDLE").click()

    for name, click, steps in (("the board", click_empty_board, 1), ("another node", lambda: node("IDLE").click(), 1),
                               ("both nodes", connect_and_finish, 2)):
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
    row_button("#statesList > *", "Rename").click()
    type_unfinished(field, "ready")
    click_empty_board()
    assert item("READY"), "clicking the board dropped the new name"
    before = snapshot()
    row_button("#statesList > *", "Rename").click()
    type_unfinished(field, "other")
    page.keyboard.press("Escape")
    click_empty_board()
    assert snapshot() == before and field.count() == 0, "Escape did not cancel the rename"


def redraw_while_typing():
    """The same for every redrawn area, whatever causes the redraw."""
    start(project(items=[SUBSYSTEM]))

    def redraw():
        page.evaluate("async () => { (await import('./src/core/changes.ts')).changed(); }")

    def rename_field():
        page.click("#subsystemsList button[title=Rename]")
        return page.locator("#subsystemsList .inline-rename-input")

    for view, find, text, saved in (
            ("hardware", lambda: page.locator("#motorCards label:has-text('CAN ID') input"), "12", lambda: motor("ARM")["port"] == 12),
            ("preview3d", lambda: page.locator("#previewSetup label:has-text('Offset') input"), "5",
             lambda: item("ARM")["visualization"] == {"offset": 5}),
            ("subsystems", rename_field, "lift", lambda: item("LIFT"))):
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
    for name in ("hardware", "subsystems", "saves", "preview3d"):
        tab(name)
        for key in ("Delete", "Backspace", "F2"):
            page.keyboard.press(key)
            assert snapshot() == before, f"{key} changed the hidden board from {name}"
            assert page.locator(".inline-rename-row").count() == 0, f"{key} renamed on the hidden board from {name}"
    tab("hardware")
    page.click("#addMotorBtn")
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
    tab("subsystems")
    for typed in ("", "45"):
        column = page.locator("#subsystemPane .hw-column").nth(1)
        column.evaluate("el => { el.scrollTop = 0; }")
        field = column.locator("[data-param=setpoint] input").first
        field.click()
        if typed:
            type_unfinished(field, typed)
        for _ in range(3):
            page.mouse.wheel(0, 100)
        page.wait_for_function("() => document.querySelectorAll('#subsystemPane .hw-column')[1].scrollTop > 0")
        value = item("ARM")["substates"][0]["params"]["setpoint"]
        assert value == int(typed or 70) and field.input_value() == str(value), f"the wheel changed the setpoint to {value}"


def selection_after_load():
    start(TWO_NODES)
    selected = page.locator("#board .node.selected")
    add_state("extra")
    node("WAIT").click()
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


# Every click counts, and fields keep focus.
ROBOT = project(("WAIT", "trigger", 100, 100), ("IDLE", "state", 100, 300), ("BUSY", "state", 500, 300), items=[
    {**SUBSYSTEM, "followers": [{"id": f"f{i}", "name": f"F{i}", "port": 10 + i, "canBus": "rio", "motorAlignment": "Aligned"} for i in range(3)]},
    {"id": "lift", "kind": "subsystem", "name": "LIFT", "port": 2, "canBus": "rio", "substates": [
        {"id": "up", "name": "UP", "source": "custom", "symbol": "up"}]},
    {"id": "beam", "kind": "sensor", "name": "BEAM", "port": 3, "deviceType": "DIO_DIGITAL_INPUT"}])


def pane(selector):
    return page.locator("#subsystemPane").locator(selector)


def row(key, inside=""):
    return page.locator(f"[data-key='{key}'] {inside}")


def leader(label="CAN ID"):
    """A field on the card of the motor of ARM."""
    return row("arm-motor", f"label:has-text('{label}') input")


def motors():
    return [item for item in json.loads(snapshot())["items"] if item["kind"] == "motor"]


def list_button(name, title):
    return row_button(f"#fsmView [data-key='item-{name}']", title)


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

    def subsystems():
        tab("subsystems")

    def edited():
        hardware()
        type_unfinished(leader(), "5")
        page.keyboard.press("Enter")

    def config(name):
        return motor("ARM").get("config", {}).get(name)

    def open_slot():
        hardware()
        row("arm-motor", "summary:text-is('Gains (slot 0)')").click()
        page.wait_for_timeout(400)  # it opens slowly

    kp = lambda: row("arm-motor", "label:text-matches('^kP') input")
    arm = lambda: item("ARM")
    # The view to open, the field, its text, whether the text is saved, what to click, whether the click worked, undo steps
    cases = {
        "add to the same list": (hardware, leader, "10", lambda: motor("ARM")["port"] == 10, lambda: page.locator("#addMotorBtn"),
                                 lambda: len(motors()) == 6, 2),
        "delete in the same list": (hardware, leader, "33", lambda: motor("ARM")["port"] == 33,
                                    lambda: row("f0-motor", "button[title=Delete]"), lambda: len(motors()) == 4, 2),
        "a dropdown": (subsystems, lambda: row("s0", ".hw-name-input"), "up", lambda: arm()["substates"][0]["name"] == "UP",
                       lambda: row("f1", "[data-key=motorId] select"), lambda: focused() == "f1 Motor", 1),
        "a checkbox": (subsystems, lambda: row("s0", "[data-key=setpoint] input"), "45", lambda: arm()["substates"][0]["params"]["setpoint"] == 45,
                       lambda: row("s0", "[data-key=enableFOC] input"), lambda: arm()["substates"][0]["params"]["enableFOC"] is False, 2),
        "another subsystem": (subsystems, lambda: row("s0", ".hw-name-input"), "up", lambda: arm()["substates"][0]["name"] == "UP",
                              lambda: page.locator(".hw-list-item", has_text="LIFT"), lambda: pane("h3").first.text_content() == "LIFT motors", 1),
        "a tab": (hardware, leader, "12", lambda: motor("ARM")["port"] == 12, lambda: page.locator("[data-view-tab=saves]"),
                  lambda: page.is_visible("#savesView"), 1),
        "reset the same setting": (open_slot, kp, "7", lambda: True, lambda: row("arm-motor", "button[title='Reset kP']"),
                                   lambda: config("Slot0.kP") is None, 2),
        "undo": (edited, leader, "12", lambda: True, lambda: page.locator("#undoBtn"),
                 lambda: motor("ARM")["port"] == 5 and leader().input_value() == "5" and page.is_enabled("#redoBtn"), 1),
        "a board node": (lambda: node("WAIT").click(), lambda: page.locator("#inspectorContent input[type=number]"), "7",
                         lambda: item("WAIT")["params"]["durationSec"] == 7, lambda: node("IDLE"),
                         lambda: selected() == page.locator("#board .pulse").all_text_contents() == ["IDLE"], 1),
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
    tab("subsystems")
    page.click("[data-key=arm] button[title=Rename]")
    page.keyboard.type("wrist")
    page.locator(".hw-list-item", has_text="LIFT").click()
    assert item("WRIST") and pane("h3").first.text_content() == "LIFT motors", "a rename dropped the click on another subsystem"
    page.click("[data-key=arm] button[title=Rename]")
    page.keyboard.type("lift")
    page.click("[data-key=lift] button[title=Delete]")
    banner("already exists")
    assert item("WRIST") and page.locator("#subsystemsList > *").count() == 1, "a refused name dropped the click"

    for old, action, clicked, expected in (("one", "Duplicate", "one", {"uno", "uno copy", "two"}), ("one", "Rename", "two", {"uno", "later"})):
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
    assert focused() == "arm-motor CAN bus", f"Tab went to '{focused()}'"
    page.keyboard.type("canivore")
    page.keyboard.press("Tab")
    page.keyboard.press("Shift+Tab")
    page.keyboard.press("Shift+Tab")
    assert focused() == "arm-motor CAN ID", f"Shift+Tab went to '{focused()}'"
    assert (motor("ARM")["port"], motor("ARM")["canBus"]) == (12, "canivore"), "a value was lost"
    for _ in range(3):
        page.keyboard.press("ArrowUp")
    assert leader().input_value() == "15", f"three presses of Arrow Up gave {leader().input_value()}"
    page.keyboard.press("Tab")
    assert motor("ARM")["port"] == 15, "Arrow Up was not saved"

    tab("subsystems")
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
    page.keyboard.press("v")  # Voltage, or a velocity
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
    tab("subsystems")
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
    tab("subsystems")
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

    tab("subsystems")
    row("f1", "button[title^=Delete]").click()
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
    tab("subsystems")
    page.wait_for_selector("#subsystemPane .preview-host canvas")
    column = pane(".hw-column").nth(1)
    name = row("s6", ".hw-name-input")
    name.scroll_into_view_if_needed()
    scrolled = column.evaluate("el => el.scrollTop")
    assert scrolled > 0, "nothing to scroll"
    type_unfinished(row("s6", "[data-key=setpoint] input"), "33")
    status = lambda: page.inner_text("#subsystemPane .preview-status")
    assert "S6, 33" in status() and item("ARM")["substates"][6]["params"]["setpoint"] == 70, f"typing is not shown live: {status()}"
    page.keyboard.press("Enter")
    assert "S6, 33" in status() and "previewed" in row("s6").get_attribute("class"), "the previewed substate changed"
    assert abs(column.evaluate("el => el.scrollTop") - scrolled) < 300 and column.evaluate("el => el.scrollTop") > 0, "the edit scrolled the editor"
    place = column.evaluate("el => el.scrollTop")
    type_unfinished(name, "top")
    page.keyboard.press("Enter")
    assert column.evaluate("el => el.scrollTop") == place, "the edit scrolled the editor"
    tab("hardware")
    row("arm-motor", "summary:text-is('Gains (slot 0)')").click()
    page.wait_for_timeout(400)
    kp = row("arm-motor", "label:text-matches('^kP') input")
    type_unfinished(kp, "3")
    page.keyboard.press("Enter")
    is_open = lambda: row("arm-motor", "details").nth(3).get_attribute("open") is not None
    assert is_open(), "an edit closed the group"
    tab("subsystems")
    tab("hardware")
    assert is_open() and kp.input_value() == "3", "the group closed when another tab was shown"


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
    tab("subsystems")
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
        tab("subsystems")
        use(row("s2", "button[title='Delete substate']"))
        assert focused() == "s3 Delete substate", f"the focus is on '{focused()}'"
        marked = page.locator(".substate-editor-row.previewed").evaluate_all("rows => rows.map((row) => row.dataset.key)")
        assert marked == ["s3"], f"marked: {marked}"
        assert "S3" in page.inner_text("#subsystemPane .preview-status"), page.inner_text("#subsystemPane .preview-status")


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
    page.tap("#addMotorBtn")
    wait_until(lambda: len(motors()) == 6, "the tap was lost")
    assert motor("ARM")["port"] == 10 and "Duplicate CAN ID 10" in page.text_content("#problemsList"), "the text was lost"


def several_items():
    """An edit of one item leaves the others alone."""
    start(ROBOT)
    node("IDLE").click()
    for name, substate in (("ARM", "S1"), ("LIFT", "UP")):
        page.locator(f"#inspectorContent label:has-text('{name}') select").select_option(label=substate)
    assert item("IDLE")["assignments"] == {"arm": "s1", "lift": "up"}, f"wrong assignments: {item('IDLE')['assignments']}"

    tab("subsystems")
    row("f1", "button[title^=Delete]").click()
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

    tab("hardware")
    arm = row("arm-motor")
    for group, name in (("Gains (slot 0)", "kP"), ("Gains (slot 0)", "kI"), ("Motion profile", "Trapezoidal max jerk")):
        if not arm.locator(f"summary:text-is('{group}')").evaluate("el => el.parentElement.open"):
            arm.locator(f"summary:text-is('{group}')").click()
            page.wait_for_timeout(400)
        type_unfinished(arm.locator(f"label:text-matches('^{name}') input"), "5")
        page.keyboard.press("Enter")
    config = lambda: motor("ARM").get("config")
    arm.locator("button[title='Reset kP']").click()
    assert config() == {"Slot0.kI": 5, "MotionMagic.MotionMagicJerk": 5}, f"after resetting kP: {config()}"
    arm.locator("button[title='Reset Gains (slot 0)']").click()
    assert config() == {"MotionMagic.MotionMagicJerk": 5}, f"after resetting Slot0: {config()}"


def refused_values():
    start(ROBOT)
    tab("subsystems")
    before = snapshot()
    name = row("s0", ".hw-name-input")
    name.click()
    page.keyboard.press("ControlOrMeta+a")
    page.keyboard.press("Backspace")
    page.keyboard.press("Enter")
    assert snapshot() == before and name.input_value() == "S0", "an emptied name did not come back"
    tab("hardware")
    port = row("beam", "label:has-text('DIO port') input")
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
    """Motors, and the substates of one subsystem, need different names. Default names are always free."""
    start(ROBOT)
    before = snapshot()
    for view, key, own, other in (("subsystems", "s0", "S0", "s1"), ("hardware", "f0-motor", "F0", "f1")):
        tab(view)
        name = row(key, ".hw-name-input")
        type_unfinished(name, other)
        page.keyboard.press("Enter")
        banner(f'"{other.upper()}" already exists')
        page.click("#closeBannerBtn")
        assert snapshot() == before and name.input_value() == own, f"{other} was accepted twice"
        type_unfinished(name, own.lower())
        page.keyboard.press("Enter")
        assert snapshot() == before and not page.is_visible("#statusBanner"), f"{own} counts as taken by itself"
    tab("subsystems")
    type_unfinished(row("s0", ".hw-name-input"), "f1")
    page.keyboard.press("Enter")
    assert item("ARM")["substates"][0]["name"] == "F1", "a motor's name is taken for a substate"

    added = lambda: [entry for entry in item("ARM")["substates"] if entry["name"].startswith("SUBSTATE")]
    for _ in range(3):
        pane("text=+ Add substate").click()
    for entry in added()[:2]:
        row(entry["id"], "button[title^=Delete]").click()
    for _ in range(2):
        pane("text=+ Add substate").click()
    assert sorted(entry["name"] for entry in added()) == [f"SUBSTATE {n}" for n in (1, 2, 3)], f"default names: {added()}"

    start(HARDWARE)
    tab("hardware")
    before = snapshot()
    page.fill("#sensorName", "beam")
    page.click("#addSensorBtn")
    banner('"BEAM" already exists')
    page.click("#closeBannerBtn")
    assert snapshot() == before, "a sensor name was accepted twice"


def camera_settings():
    """A camera has a name and a place. A second one with the same name is a problem that leads to its card."""
    start()
    tab("hardware")
    page.select_option("#sensorTypeSelect", "VISION")
    for name in ("front", "back"):
        page.fill("#sensorName", name)
        page.click("#addSensorBtn")
    of = lambda name, key: page.locator(f"#sensorCards .device-card[data-key='{item(name)['id']}'] [data-key={key}] input")
    assert of("FRONT", "cameraName").input_value() == "limelight" and of("BACK", "cameraName").input_value() == "", "both got the usual name"
    assert of("FRONT", "correctsPose").is_checked()

    of("FRONT", "tilt").fill("25")
    of("FRONT", "correctsPose").uncheck()
    saved = item("FRONT")["camera"]
    assert (saved["tilt"], saved["correctsPose"], saved["forward"]) == (25, False, 0), saved
    page.click("#undoBtn")
    assert of("FRONT", "correctsPose").is_checked() and item("FRONT")["camera"]["tilt"] == 25, "undo did not take back one change"

    of("BACK", "cameraName").fill("limelight")
    page.keyboard.press("Tab")
    problem = "Duplicate camera name limelight: FRONT, BACK"
    assert problem in page.text_content("#problemsList"), page.text_content("#problemsList")
    tab("problems")
    page.locator("#problemsList").get_by_text(problem).click()
    assert of("FRONT", "cameraName").is_visible(), "the problem does not lead to the camera"

    page.locator(f"#sensorCards .device-card[data-key='{item('BACK')['id']}'] [data-key=software] select").select_option("PhotonVision")
    assert of("BACK", "cameraName").input_value() == "" and problem not in page.text_content("#problemsList")
    tab("problems")
    page.locator("#problemsList .is-warning").get_by_text("BACK: the robot does not use it, because PhotonLib").click()
    assert of("BACK", "cameraName").is_visible(), "the warning does not lead to the camera"


def fitting_sensors():
    """A trigger offers the sensors that fit it. A stored link to another one stays, with a warning."""
    sensors = [{"id": name, "kind": "sensor", "name": name.upper(), "port": 0, "deviceType": kind} for name, kind in (
        ("beam", "DIO_DIGITAL_INPUT"), ("range", "CANRANGE"), ("coder", "CANCODER"), ("gyro", "PIGEON2"), ("camera", "VISION"))]
    robot = json.loads(project(("SEEN", "trigger", 100, 100), ("AIMED", "trigger", 500, 100), items=sensors))
    robot["items"][0].update(templateId="beam_break", params={"sensorId": "camera", "inverted": False})
    robot["items"][1].update(templateId="vision_aligned", params={"sensorId": "", "maxDistM": 3, "yawTolDeg": 2})
    start(json.dumps(robot))
    sensor = page.locator("#inspectorContent [data-key=sensorId] select")
    offered = lambda: sensor.locator("option").all_inner_texts()
    warnings = lambda: page.locator("#triggersList .missing-link").count()
    problem = "SEEN uses CAMERA, which is not a DIO_DIGITAL_INPUT or CANRANGE sensor"
    node("AIMED").click()
    assert offered() == ["Choose…", "CAMERA"], f"offered for a camera: {offered()}"
    page.keyboard.press("Escape")
    node("SEEN").click()
    assert offered() == ["Choose…", "BEAM", "RANGE", "⚠ CAMERA does not fit"], f"offered for a beam break: {offered()}"
    assert sensor.input_value() == "camera" and item("SEEN")["params"]["sensorId"] == "camera", "the link was changed"
    assert warnings() == 1 and problem in page.text_content("#problemsList"), "no warning"
    before = snapshot()
    for fitting in ("beam", "range"):
        sensor.select_option(fitting)
        assert warnings() == 0 and offered() == ["Choose…", "BEAM", "RANGE"], f"the warning stays with {fitting}"
    page.click("#undoBtn")
    page.click("#undoBtn")
    assert snapshot() == before and sensor.input_value() == "camera", "one undo does not bring the link back"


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
    delete_node(node("BUSY"))
    before = snapshot()
    list_button("BUSY", "Put on the board").click()
    assert node("BUSY").count() == 1 and page.locator("#statesList .add-to-board").count() == 0, "it was not added to the board"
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
        assert page.evaluate("async () => (await import('./src/graph/selection.ts')).selection.size") == 2, f"{first} and {second} are not both selected"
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
            row_button(f"{row} > *", "Rename").click()
            page.keyboard.type("renamed")
            page.keyboard.press("Enter")
        return action

    def rename_in(area):
        def action():
            page.locator(f"{area} .hw-name-input").last.fill("renamed")
            page.keyboard.press("Enter")
        return action

    actions = {
        "a trigger": ("fsm", lambda: add_trigger("Decision")), "a renamed state": ("fsm", rename("#statesList")),
        "a renamed substate": ("subsystems", rename_in("#subsystemPane")), "a motor": ("hardware", lambda: page.click("#addMotorBtn")),
        "a renamed project": ("saves", lambda: rename_card("robot", "renamed")),
    }
    message = lambda: page.is_visible("#statusBanner")
    for name, (view, action) in actions.items():
        start(project(("IDLE", "state", 100, 100), items=[SUBSYSTEM, {"id": "spare", "kind": "state", "name": "SPARE"},
            {"id": "beam", "kind": "sensor", "name": "BEAM", "port": 3, "deviceType": "DIO_DIGITAL_INPUT"}]))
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

    # One click refuses a name and adds a copy: the refusal must be seen.
    list_button("IDLE", "Rename").click()
    page.keyboard.type("new")
    list_button("WAIT", "Add a copy to the board").click()
    assert node("WAIT").count() == 2 and item("IDLE"), "the copy was not added"
    banner("already exists")


HARDWARE = project(items=[SUBSYSTEM, {"id": "beam", "kind": "sensor", "name": "BEAM", "port": 3, "deviceType": "DIO_DIGITAL_INPUT"}])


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


def one_confirm_for_two_paths():
    """The L3 and L4 paths wait for decisions of their own and for a shared one, made through the interface, saved and loaded."""
    start()

    def place(name, x, y, copy=0):
        target = node(name).nth(copy)
        box = target.bounding_box()
        drag(target, x - box["x"], y - box["y"])

    add_state("ready")
    place("READY", 600, 150)
    paths = (("L3", 380), ("L4", 800))
    for copy, (level, x) in enumerate(paths):
        one_step(lambda: add_trigger("Decision", f"want {level}"))
        place(f"WANT {level}", x, 300)
        if copy:
            row_button("#triggersList > :has([title=CONFIRM])", "Add a copy to the board").click()
        else:
            add_trigger("Decision", "confirm")
        place("CONFIRM", x, 450, copy)
        add_state(f"score {level}")
        place(f"SCORE {level}", x, 600)
    page.keyboard.press("Escape")
    node("WANT L3").click()
    assert "The state machine turns this on" in page.text_content("#inspectorContent"), "a decision is not explained"
    for copy, (level, _) in enumerate(paths):
        page.keyboard.press("Escape")
        chain = (node("READY"), node(f"WANT {level}"), node("CONFIRM").nth(copy), node(f"SCORE {level}"))
        for source, target in zip(chain, chain[1:]):
            source.click()
            target.click()

    def check_all():
        stored = json.loads(snapshot())
        entities, nodes = ({entry["id"]: entry for entry in stored[key]} for key in ("items", "nodes"))
        name = lambda node_id: entities[nodes[node_id]["itemId"]]["name"]
        arrows = sorted((name(arrow["startNodeId"]), name(arrow["endNodeId"])) for arrow in stored["arrows"])
        assert arrows == sorted(pair for level, _ in paths for pair in (
            ("READY", f"WANT {level}"), (f"WANT {level}", "CONFIRM"), ("CONFIRM", f"SCORE {level}"))), arrows
        assert item("CONFIRM")["templateId"] == "decision" and item("CONFIRM")["params"] == {}, item("CONFIRM")
        assert not page.locator(".missing-link").count() and not page.locator("#problemsList .is-problem").count(), "there is a warning"

    check_all()
    save_as("robot")
    before = snapshot()
    reload_page()
    tab("saves")
    card("robot").locator("text=Load").click()
    banner("Loaded")
    assert snapshot() == before, "saving and loading changed the project"
    check_all()


def motor_cards():
    """Motors are edited on their cards, and a subsystem chooses its motors from dropdowns."""
    start()
    tab("hardware")
    for name in ("arm", "left", "right"):
        page.fill("#motorName", name)
        page.press("#motorName", "Enter")
    enter(row(motor("LEFT")["id"], "[data-key=canBus] input"), "canivore")
    page.click("#addMotorBtn")
    assert [(m["name"], m["port"], m["canBus"]) for m in motors()] == [
        ("ARM", 0, "rio"), ("LEFT", 1, "canivore"), ("RIGHT", 2, "rio"), ("MOTOR 1", 1, "rio")], motors()
    enter(row(motor("MOTOR 1")["id"], ".hw-name-input"), "spare")
    enter(row(motor("SPARE")["id"], ".hw-name-input"), "arm")
    banner('"ARM" already exists')
    assert motor("SPARE"), "a taken name was accepted"

    tab("subsystems")
    texts = lambda: page.locator("#problemsList button").all_text_contents()
    for name in ("arm", "lift"):
        page.fill("#subsystemName", name)
        page.press("#subsystemName", "Enter")
    subsystem = lambda name: next(entity for entity in json.loads(snapshot())["items"] if entity["kind"] == "subsystem" and entity["name"] == name)
    assert subsystem("ARM")["motorId"] == motor("ARM")["id"], "a motor with the name of the subsystem is not chosen"
    assert "LIFT: choose its motor" in texts(), texts()
    dropdowns = pane("[data-key=motorId] select")
    assert offered(dropdowns.first) == ["Choose…", "ARM (used by ARM)", "LEFT", "RIGHT", "SPARE"], offered(dropdowns.first)
    one_step(lambda: dropdowns.first.select_option(label="LEFT"))
    one_step(lambda: pane("text=+ Add follower").click())
    assert "LIFT: choose a motor for its follower" in texts(), texts()
    one_step(lambda: dropdowns.nth(1).select_option(label="RIGHT"))
    pane("label:has-text('Direction') select").select_option("Opposed")
    assert [f["motorAlignment"] for f in subsystem("LIFT")["followers"]] == ["Opposed"], "the direction was not saved"
    assert "RIGHT is on rio, but its leader LEFT is on canivore" in texts() and not any("choose" in text for text in texts()), texts()

    color = lambda area: area.evaluate("el => getComputedStyle(el).backgroundColor")
    picture = lambda area: area.locator("img").evaluate("el => el.complete && el.naturalWidth > 0 && el.src")
    rows = [pane("[data-key=motorId]").nth(index) for index in (0, 1)]
    looks = [(color(area), picture(area)) for area in rows]
    tab("hardware")
    cards = [row(motor(name)["id"]) for name in ("LEFT", "RIGHT")]
    assert [(color(card), picture(card)) for card in cards] == looks, "a motor looks different on the two tabs"
    assert looks[0][0] != looks[1][0] and all(shown for _, shown in looks), looks
    one_step(lambda: cards[1].locator("[data-key=model] select").select_option("X44"))
    assert motor("RIGHT")["model"] == "X44" and picture(cards[1]) != looks[1][1], "another model has the same picture"
    tab("subsystems")

    pane("button:text-is('Edit')").nth(1).click()
    right = row(motor("RIGHT")["id"])
    assert page.is_visible("#hardwareView") and focused().startswith(motor("RIGHT")["id"]), "Edit does not open the card of the motor"
    assert right.locator("details").count() == 0 and "settings of its leader" in right.inner_text(), "a follower has settings of its own"
    enter(right.locator("[data-key=canBus] input"), "canivore")
    right.locator("text=Follower of LIFT").click()
    assert page.is_visible("#subsystemPane") and shown(dropdowns.nth(1)) == "RIGHT", "a motor does not open its subsystem"

    dropdowns.nth(1).select_option(label="ARM (used by ARM)")
    assert "motor ARM is used 2 times: ARM, LIFT" in texts(), texts()
    tab("hardware")
    one_step(lambda: row(motor("ARM")["id"], "button[title=Delete]").click())
    assert texts().count("subsystem LIFT uses a deleted motor") == texts().count("subsystem ARM uses a deleted motor") == 1, texts()
    tab("subsystems")
    assert shown(dropdowns.nth(1)) == "⚠ Deleted motor" and page.locator("#subsystemsList .missing-link").count() == 2, "the deleted motor is not shown"


TUNER_FILE = (pathlib.Path(__file__).parent / "TunerConstants.java").read_text()


def current_limits():
    """A motor's current limits are numbers and checkboxes on its card."""
    start()
    tab("hardware")
    page.click("#addMotorBtn")
    page.click("#motorCards summary:text-is('Current limits')")
    config = lambda: motor("MOTOR 1").get("config")
    one_step(lambda: enter(page.get_by_label("Current limits StatorCurrentLimit", exact=True), "60"))
    one_step(lambda: page.get_by_label("Current limits StatorCurrentLimitEnable", exact=True).uncheck())
    assert config() == {"CurrentLimits.StatorCurrentLimit": 60, "CurrentLimits.StatorCurrentLimitEnable": False}, config()
    one_step(lambda: page.click("[aria-label='Reset group Current limits']"))
    assert config() is None and page.get_by_label("Current limits StatorCurrentLimitEnable", exact=True).is_checked(), config()


def simulation():
    """The constants of a simulation are entered on the Subsystems tab, next to what comes from the motors."""
    start(project(items=[SUBSYSTEM]))
    tab("subsystems")
    card = page.locator("#subsystemPane [data-key=simulation]")
    mechanism = card.locator("[data-key=mechanism] select")
    stored = lambda: item_of_kind("subsystem", "ARM").get("simulation")
    assert shown(mechanism) == "No simulation" and card.locator("input").count() == 0, "there are fields without a simulation"

    one_step(lambda: mechanism.select_option(label="Elevator"))
    assert "1 × Kraken X60, gear ratio 1." in card.inner_text(), card.inner_text()
    tab("problems")
    page.click("#problemsList button:has-text('for its simulation')")
    radius = card.locator("[data-key=sprocketRadius] input")
    assert radius.evaluate("el => el === document.activeElement"), "the problem does not lead to the first missing constant"
    one_step(lambda: enter(radius, "1"))
    for key, value in (("maxHeight", "60"), ("carriageMass", "10")):
        enter(card.locator(f"[data-key={key}] input"), value)
    assert stored() == {"mechanism": "elevator", "params": {"sprocketRadius": 1, "minHeight": 0, "maxHeight": 60, "carriageMass": 10}}, stored()
    assert "simulation" not in page.text_content("#problemsList"), page.text_content("#problemsList")

    one_step(lambda: mechanism.select_option(label="No simulation"))
    assert stored() is None, stored()


def swerve_drive():
    """A drive gets its devices from a file of Tuner X, and a machine on top tells it what to do."""
    start()
    tab("subsystems")
    page.select_option("#subsystemTypeSelect", label="Swerve drive")
    one_step(lambda: page.click("#addSubsystemBtn"))
    assert item("DRIVETRAIN")["substates"][0]["name"] == "DRIVE", item("DRIVETRAIN")

    def load(text):
        with page.expect_file_chooser() as chooser:
            page.click("text=Load CTRE file")
        chooser.value.set_files([{"name": "TunerConstants.java", "mimeType": "text/plain", "buffer": text.encode()}])

    def load_and_wait():
        load(TUNER_FILE)
        banner("8 motors, 4 CANcoders and a Pigeon")

    before = snapshot()
    load(TUNER_FILE.replace("kPigeonId", "kOther"))
    banner("kPigeonId is missing")
    assert snapshot() == before, "a file that cannot be read changed the project"
    load(TUNER_FILE.replace("withKP(0.1)", "withKP(Gains.drive())"))
    banner("could not work out these values, so check them: kP of driveGains")
    page.click("#undoBtn")
    one_step(load_and_wait)
    assert page.input_value("label:has-text('Drive gear ratio') input") == "7.363636363636365"
    assert shown(page.get_by_label("Back right steer motor", exact=True)) == "BR STEER"
    one_step(lambda: enter(page.get_by_label("Back right Left (in)"), "-12"))
    one_step(lambda: page.select_option("label:has-text('Drive output') select", "Voltage"))

    page.click("text=+ Add substate")
    new = page.locator("#subsystemPane .substate-editor-row").last
    new.locator("select").first.select_option(label="Follow path")
    assert "enter the path name" in page.text_content("#problemsList"), page.text_content("#problemsList")
    one_step(lambda: enter(new.locator("[data-param=pathName] input"), "Left to Reef"))
    assert item("DRIVETRAIN")["substates"][1]["params"] == {"pathName": "Left to Reef", "mirrorForRed": True, "startsHere": False}
    assert "is not in an open robot project" in page.inner_text("#subsystemPane .preview-status"), "the preview does not say where the robot is"

    page.click("#subsystemPane [aria-label='Edit the front left drive motor']")
    assert "slip current of the swerve drive" in page.locator("#motorCards .device-card").first.inner_text(), "the card does not say what limits the stator current"
    tab("subsystems")
    page.click("#subsystemPane [aria-label='Edit the back right encoder']")
    page.locator("#sensorCards .device-card", has=page.locator("[value='BR ENCODER']")).get_by_text("Back right encoder of DRIVETRAIN").click()
    assert page.is_visible("#subsystemsView")

    tab("assign")
    page.click("[aria-label='Add a substate to DRIVETRAIN']")
    page.click("text=+ Add substate")
    new = page.locator("#subsystemPane .substate-editor-row").last
    new.locator("select").first.select_option(label="Follow path")
    enter(new.locator(".hw-name-input"), "to feeder")
    enter(new.locator("[data-param=pathName] input"), "Feeder")
    tab("assign")
    page.select_option("select[aria-label='DRIVETRAIN in DEFAULT']", label="TO FEEDER")
    assert item("DRIVETRAIN")["substates"][2]["params"]["pathName"] == "Feeder", item("DRIVETRAIN")
    saved = snapshot()
    save_as("robot")
    reload_page()
    assert snapshot() == saved, "saving and loading changed the project"
    assert page.inner_text("#problemsBadge") == "✓", page.text_content("#problemsList")


def drive_by_hand():
    """Without a file, the missing devices are added with one button. A trigger cannot measure a drive as if it was a motor."""
    start()
    tab("subsystems")
    page.select_option("#subsystemTypeSelect", label="Swerve drive")
    page.fill("#subsystemName", "swerve")
    page.press("#subsystemName", "Enter")
    one_step(lambda: page.click("text=Add missing devices"))
    assert page.is_disabled("text=Add missing devices")
    page.click("#addSubsystemBtn")
    tab("fsm")
    add_trigger("At setpoint")
    page.click("#triggersList [title='AT SETPOINT']")
    assert offered(param("subsystemId")) == ["Choose…", "SUBSYSTEM 1"], offered(param("subsystemId"))


def adders_stay():
    """The cards that add motors and sensors stay under the mouse, however many are added."""
    start()
    tab("hardware")
    for button, cards in (("#addMotorBtn", "#motorCards"), ("#addSensorBtn", "#sensorCards")):
        page.locator(button).scroll_into_view_if_needed()
        place = page.locator(button).bounding_box()
        page.mouse.move(place["x"] + place["width"] / 2, place["y"] + place["height"] / 2)
        for count in range(1, 9):
            page.mouse.down()
            page.mouse.up()
            wait_until(lambda: page.locator(f"{cards} > *").count() == count, f"click {count} on {button} missed it")
            assert page.locator(button).bounding_box() == place, f"{button} moved after {count} clicks"


def one_subsystem_open():
    """The list of subsystems opens one at a time, which is no edit."""
    start(ROBOT)
    tab("subsystems")
    assert pane("h3").first.text_content() == "ARM motors", "the first subsystem is not open"
    before = snapshot()
    for name in ("LIFT", "ARM"):
        open_hardware(name)
        assert pane("h3").first.text_content() == f"{name} motors" and pane(".preview-panel").count() == 1, f"{name} is not open"
        assert page.locator(".hw-list-item.active").get_attribute("data-key") == item(name)["id"], f"{name} is not marked"
    page.locator("[data-key=lift] .hw-item-name").press("Enter")
    assert pane("h3").first.text_content() == "LIFT motors", "Enter does not open a subsystem"
    assert snapshot() == before and page.is_disabled("#undoBtn"), "selecting changed the project"


def enter_adds():
    """Enter in a name field adds, and the next name can be typed after another Enter, or at once on the Hardware tab."""
    def on_board():
        return [node["itemId"] for node in json.loads(snapshot())["nodes"]]

    start()
    name = page.locator(".add-menu input")
    page.click("#addStateBtn")
    page.keyboard.type("idle")
    page.keyboard.down("Enter")
    page.keyboard.down("Enter")  # held down
    page.keyboard.up("Enter")
    assert len(on_board()) == 2 and name.count() == 0, "holding Enter does more than adding"
    before = snapshot()
    page.keyboard.press("Enter")
    page.keyboard.type("ready")
    page.keyboard.press("Enter")
    assert item("READY") and len(on_board()) == 3, "the second name was not added"
    after = snapshot()
    page.click("#undoBtn")
    assert snapshot() == before, "adding is not one undo step"
    page.click("#redoBtn")
    assert snapshot() == after, "redo moved the node"
    page.focus("#addStateBtn")
    page.keyboard.press("ControlOrMeta+z")
    assert snapshot() == before, "the shortcut does not undo what Enter added"
    page.keyboard.press("ControlOrMeta+y")
    assert snapshot() == after, "the shortcut does not redo it"
    page.keyboard.press("Enter")
    page.keyboard.type("x")
    page.keyboard.press("Backspace")
    page.keyboard.press("ControlOrMeta+z")
    assert snapshot() == after, "undo in a field with its own history changed the project"
    type_unfinished(name, "idle")
    page.keyboard.press("Enter")
    banner("already exists")
    assert name.input_value() == "idle" and snapshot() == after, "an error lost the typed name"

    name.fill("fast")
    name.dispatch_event("keydown", {"key": "Enter", "isComposing": True})
    assert snapshot() == after, "Enter added while text was being composed"
    name.press("Enter")
    assert item("FAST"), "Enter does not add after composing"

    for view, name, field in (("hardware", "SPARE", "#motorName"), ("hardware", "BEAM", "#sensorName"), ("subsystems", "ARM", "#subsystemName")):
        tab(view)
        page.fill(field, name)
        page.press(field, "Enter")
        assert item(name) and page.input_value(field) == "", f"Enter does not add {name}"
        assert page.evaluate("'#' + document.activeElement.id") == field, f"adding {name} moved the focus"


def state_and_trigger_names():
    """A state and a trigger can have the same name, however they get it."""
    start()
    add_state("one")
    add_trigger("Decision", "one")
    for name, preset in (("two", "Decision"), ("three", "Custom code")):
        add_trigger(preset, name)
        add_state(name)
    row_button("#statesList > *", "Rename").click()
    page.keyboard.type("four")
    page.keyboard.press("Enter")
    row_button("#triggersList > *", "Rename").click()
    page.keyboard.type("four")
    page.keyboard.press("Enter")
    kinds = lambda: sorted((entry["name"], entry["kind"]) for entry in json.loads(snapshot())["items"] if entry["kind"] != "machine")
    assert kinds() == [("DEFAULT", "state")] + [(name, kind) for name in ("FOUR", "THREE", "TWO") for kind in ("state", "trigger")], kinds()
    page.locator("#board .state", has_text="FOUR").click()
    page.locator("#board .trigger", has_text="FOUR").click()
    page.keyboard.press("Escape")
    page.evaluate("""async () => { const { graphObjects } = await import('./src/graph/board.ts');
        const { setSelected } = await import('./src/graph/selection.ts');
        setSelected([...graphObjects.values()].find((o) => o.points), true); }""")
    assert "From state FOUR to trigger FOUR" in page.text_content("#inspectorContent"), page.text_content("#inspectorContent")
    after = snapshot()
    save_as("names")
    card("names").locator("text=Load").click()
    assert snapshot() == after, "it does not load as it was"


def copies():
    """One trigger can be on the board several times, and the copies share its name and settings."""
    start(project(*[(f"L{n}", "state", 40 + 240 * (n - 1), 20) for n in (1, 2, 3)],
                  *[(f"TO L{n}", "state", 40 + 240 * (n - 1), 500) for n in (1, 2, 3)]))
    for _ in range(3):
        add_trigger("Controller button")
    names = [entry["name"] for entry in json.loads(snapshot())["items"] if entry["kind"] == "trigger"]
    assert names == ["CONTROLLER BUTTON", "CONTROLLER BUTTON 2", "CONTROLLER BUTTON 3"], names
    for name in names[1:]:
        row_button(f"#triggersList > :has([title='{name}'])", "Delete").click()

    nodes = lambda: [n for n in json.loads(snapshot())["nodes"] if n["itemId"] == item("CONTROLLER BUTTON")["id"]]
    before = snapshot()
    row_button("#triggersList > *", "Add a copy to the board").click()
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
        copy = node("CONTROLLER").nth(n - 1)
        for step in (page.locator("#board .node", has=page.locator(f".node-label:text-is('L{n}')")), copy, copy, node(f"TO L{n}")):
            step.click()
    assert len(json.loads(snapshot())["arrows"]) == 6, "the paths are not connected"

    before = snapshot()
    right_click(node("CONTROLLER").first, "Add NOT")
    assert [n["notSide"] for n in nodes()] == ["left", None, None], "NOT is shared"
    page.click("#undoBtn")
    row_button("#triggersList > *", "Rename").click()
    page.keyboard.type("score")
    page.keyboard.press("Enter")
    assert page.locator("#board .trigger .node-label").all_text_contents() == ["SCORE"] * 3, "a copy shows another name"
    page.click("#undoBtn")
    delete_node(node("CONTROLLER").first)
    assert len(nodes()) == 2, "removing a copy removes others"
    page.click("#undoBtn")
    row_button("#triggersList > *", "Delete").click()
    assert node("CONTROLLER").count() == 0, "deleting the trigger leaves copies"
    page.click("#undoBtn")
    assert snapshot() == before, "deleting the trigger is not one undo step"
    save_as("copies")
    card("copies").locator("text=Load").click()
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
    assert page.locator("#assignArea tbody th").count() == 4, "a state that is not on the board is missing"
    is_one_step(lambda: cell("ARM in IDLE").select_option(label="S3"), "IDLE", {"arm": "s3"})
    assert cell("LIFT in SCORE").locator("option:checked").text_content() == "⚠ Deleted substate", "a broken link is not shown"
    copy = cell("Copy to OLD from another state")

    def copy_from(name):
        copy.click()
        page.locator("#choiceDialogue").get_by_role("button", name=name, exact=True).click()
        page.wait_for_selector("#choiceDialogue", state="hidden")

    before = snapshot()
    saves = lambda: page.evaluate("localStorage.getItem('monophonic_graph_projects')")
    saves_before = saves()
    copy.press("Enter")
    page.wait_for_selector("#choiceDialogue")
    assert page.locator("#choiceList button").all_text_contents() == ["DEFAULT", "IDLE", "SCORE"], "it does not offer the other states"
    page.keyboard.press("ControlOrMeta+s")
    page.keyboard.press("Escape")
    assert snapshot() == before and not page.is_visible("#choiceDialogue"), "Escape does not cancel"
    assert copy.evaluate("el => el === document.activeElement"), "closing the dialog loses the focus"
    assert saves() == saves_before, "Ctrl+S works behind the dialog"
    is_one_step(lambda: copy_from("SCORE"), "OLD", {"arm": "s1"})
    assert cell("ARM in OLD").input_value() == "s1", "the row does not show the copy"
    before = snapshot()
    copy_from("SCORE")
    assert snapshot() == before, "copying the same again changes the order"
    page.click("#undoBtn")
    assert assignments("OLD") == {"gone": "x", "arm": "s2"}, "copying the same again is an undo step"
    is_one_step(cell("Remove the deleted subsystem from OLD").click, "OLD", {"arm": "s2"})
    tab("fsm")
    list_button("IDLE", "Put on the board").click()
    node("IDLE").click()
    page.locator("#inspectorContent select").first.select_option(label="S4")
    tab("assign")
    assert cell("ARM in IDLE").input_value() == "s4", "the table and the inspector differ"

    start()
    tab("assign")
    hints = lambda: page.inner_text("#assignArea")
    assert "Add a subsystem" in hints(), f"an empty project shows '{hints()}'"


def add_from_substates_table():
    """The Substates tab adds states itself, and leads to the place that adds a substate."""
    field = lambda: page.get_by_label("New state name", exact=True)
    rows = lambda: page.locator("#assignArea tbody th").all_text_contents()
    start(project(items=[SUBSYSTEM, {**SUBSYSTEM, "id": "lift", "name": "LIFT", "port": 2, "substates": []}]))
    tab("assign")
    before = snapshot()
    field().fill("idle")
    field().press("Enter")
    assert rows() == ["DEFAULT", "IDLE"] and field().input_value() == "", rows()
    assert field().evaluate("el => el === document.activeElement"), "the field is not ready for the next name"
    page.click("#undoBtn")
    assert snapshot() == before, "adding a state is not one undo step"
    page.click("#redoBtn")
    field().fill("Idle")
    field().press("Enter")
    assert "already exists" in page.inner_text("#statusBanner") and rows() == ["DEFAULT", "IDLE"], "a name can be used twice"
    field().fill("score")
    page.get_by_label("ARM in IDLE", exact=True).select_option(label="S3")
    assert field().input_value() == "score", "an edit in the table drops the name being typed"
    page.click("#assignArea button[title='Add a state']")
    for number in range(30):
        field().fill(f"a rather long state name {number}")
        field().press("Enter")
    assert len(rows()) == 33 and field().is_visible(), "the last row is not there"
    tab("fsm")
    boxes = [found.bounding_box() for found in page.locator("#board .node").all()]
    assert len(boxes) == 33, "the new states are not on the board"
    apart = lambda a, b: a["x"] + a["width"] <= b["x"] or b["x"] + b["width"] <= a["x"] or a["y"] + a["height"] <= b["y"] or b["y"] + b["height"] <= a["y"]
    assert all(apart(a, b) for i, a in enumerate(boxes) for b in boxes[:i]), "new states cover each other on the board"

    tab("assign")
    before = snapshot()
    page.get_by_label("Add a substate to LIFT", exact=True).click()
    assert page.is_visible("#subsystemsView") and page.is_visible("text=LIFT substates"), "it does not go to the subsystem"
    wait_until(lambda: page.evaluate("document.activeElement.title") == "Add a substate", "the button that adds one does not have the focus")
    assert snapshot() == before, "going there changes the project"
    page.keyboard.press("Enter")
    assert len(item("LIFT")["substates"]) == 1, "Enter does not add a substate"


def substates_preview():
    """The preview beside the substates table shows the state whose row was last used."""
    state = lambda name, **assignments: {"id": f"item-{name}", "kind": "state", "name": name, "assignments": assignments}
    start(project(items=[SUBSYSTEM, state("IDLE"), state("SCORE", arm="s1")]))
    title = lambda: page.locator("#assignPreview .preview-title").text_content()
    status = lambda: page.locator("#assignPreview .preview-status").text_content()
    shown = lambda: page.locator("#assignArea .previewed th").all_text_contents()

    def shows(name, pose):
        wait_until(lambda: title() == f"Preview of {name}" and status() == f"ARM: {pose}" and shown() == [name],
                   f"not {name} with {pose}, but {title()} with {status()} and the rows {shown()}")

    tab("assign")
    page.wait_for_selector("#assignPreview canvas")
    shows("DEFAULT", "Unchanged")
    table, preview = (page.locator(area).bounding_box() for area in ("#assignArea", "#assignPreview"))
    assert preview["x"] >= table["x"] + table["width"], "the preview is not to the right of the table"
    before = snapshot()
    page.locator("#assignArea tbody th", has_text="DEFAULT").click()
    tab("fsm")
    page.locator("#statesList .scrolling-name", has_text="SCORE").click()
    tab("assign")
    shows("DEFAULT", "Unchanged")  # the row that was used, not the state selected on the board
    page.locator("#assignArea tbody th", has_text="SCORE").click()
    shows("SCORE", "S1, 70 rot")
    assert snapshot() == before, "showing a state changes the project"
    page.get_by_label("ARM in IDLE", exact=True).focus()
    shows("IDLE", "Unchanged")
    page.get_by_label("ARM in IDLE", exact=True).select_option(label="S3")
    shows("IDLE", "S3, 70 rot")
    page.click("#undoBtn")
    shows("IDLE", "Unchanged")

    start()
    tab("subsystems")
    page.click("#addSubsystemBtn")
    tab("assign")
    page.click("#undoBtn")
    assert not page.is_visible("#assignPreview"), "there is a preview without subsystems"
    page.click("#redoBtn")
    page.wait_for_selector("#assignPreview canvas")


def other_subsystems():
    """While a subsystem is edited, the others can be put in a substate, in the preview only."""
    position = SUBSYSTEM["substates"][0]
    lift = {**SUBSYSTEM, "id": "lift", "name": "LIFT", "port": 2, "unitBasis": "deg", "substates": [
        {**position, "id": "low", "name": "LOW", "params": {**position["params"], "setpoint": 10}}, {**position, "id": "high", "name": "HIGH"}]}
    start(project(items=[SUBSYSTEM, lift, {**SUBSYSTEM, "id": "bare", "name": "BARE", "port": 3, "substates": []}]))
    others = page.locator("#subsystemPane [data-key=others]")
    choice = lambda name: others.locator(f"[data-key={name.lower()}] select")
    status = lambda: page.locator("#subsystemPane .preview-status li").all_text_contents()
    open_subsystem = lambda name: page.locator("#subsystemsList .hw-item-name", has_text=name).click()

    def is_at(degrees):
        values = page.evaluate("async () => (await import('./src/views/preview-view.ts')).previewInfo().values")
        return values and abs(values["lift"] - math.radians(degrees)) < 0.001

    tab("subsystems")
    open_subsystem("ARM")
    page.wait_for_selector("#subsystemPane canvas")
    assert others.locator("label").count() == 1, "it does not offer exactly the others that have substates"
    wait_until(lambda: is_at(0), "another subsystem is not at rest at first")
    before = snapshot()
    choice("LIFT").select_option(label="HIGH")
    wait_until(lambda: is_at(70), "the other subsystem does not move")
    assert status() == ["ARM: S0, 70 rot", "LIFT: HIGH, 70 deg"], status()
    page.locator(".substate-editor-row .hw-name-input").nth(2).click()
    assert status() == ["ARM: S2, 70 rot", "LIFT: HIGH, 70 deg"], "editing another substate moves the other subsystem"
    assert snapshot() == before and page.is_disabled("#undoBtn"), "the choice changes the project"

    open_subsystem("LIFT")
    assert "HIGH" in page.locator(".substate-editor-row.previewed input").first.input_value(), "the chosen substate is not shown when it is edited"
    assert choice("ARM").locator("option:checked").text_content() == "S2", "the subsystem that was edited does not stay where it was"
    page.locator(".substate-editor-row").nth(1).get_by_title("Delete substate").click()
    open_subsystem("ARM")
    # Deleting it moved the focus to the one that is left, which is then the one in use.
    wait_until(lambda: is_at(10) and status()[1:] == ["LIFT: LOW, 10 deg"], f"wrong after deleting the chosen substate: {status()}")
    choice("LIFT").select_option(label="At rest")
    wait_until(lambda: is_at(0), "the other subsystem does not go back")
    assert status() == ["ARM: S2, 70 rot"], status()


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
                           ("thead th >> nth=0", "thead th:has-text('SUB8')", "tbody th:has-text('STATE25')"))
    assert title["y"] == corner["y"] and name["x"] == corner["x"], "the names scroll out of view"
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "the page scrolls sideways"


def scrolling_names():
    """A long name scrolls in its row, beside the buttons. Every name is a stop for Tab, because Enter on it selects."""
    long = "SCORE CORAL ON LEVEL FOUR OF THE LEFT SIDE"
    start(project((long, "trigger", 100, 100), ("SEEN", "trigger", 100, 300)))
    rows = page.locator("#triggersList > *")
    for row in rows.all():
        row.hover()
        name = row.locator(".scrolling-name").bounding_box()
        for button in row.locator("button").all():
            box = button.bounding_box()
            assert box["x"] >= name["x"] + name["width"] and box["y"] < name["y"] + name["height"], "a button is not beside the name"
    page.focus("#addTriggerBtn")
    stops = []
    for _ in range(5):
        page.keyboard.press("Tab")
        stops.append(page.evaluate("document.activeElement.title"))
    assert stops == [long, "Rename", "Delete", "Add a copy to the board", "SEEN"], stops
    name = rows.first.locator(".scrolling-name")
    name.focus()
    page.keyboard.press("ArrowRight")
    page.wait_for_function("document.activeElement.scrollLeft > 0")


def put_on_board():
    """==> puts a state or trigger on the board. A trigger keeps the button for more copies, and it keeps the focus."""
    start(project(("SEEN", "state", 100, 100), ("WAIT", "trigger", 100, 300), items=[
        {"id": "item-SPARE", "kind": "state", "name": "SPARE"}, {"id": "item-LATER", "kind": "trigger", "name": "LATER", "source": "custom"}]))
    add = lambda name: page.locator(f"[data-key=item-{name}] .add-to-board")
    for name in ("SPARE", "LATER"):
        before = snapshot()
        add(name).press("Enter")
        assert node(name).count() == 1, f"{name} is not on the board"
        page.click("#undoBtn")
        assert snapshot() == before, "it is not one undo step"
        add(name).press("Enter")
    assert add("SPARE").count() == 0, "a state can be added twice"
    assert focused() == "item-LATER Add a copy to the board", f"the focus is on {focused()}"
    page.keyboard.press("Enter")
    assert node("LATER").count() == 2, "there is no copy"


def guide():
    """An empty board says how to start, also after an undo or a load."""
    shown = lambda: page.is_visible("#boardGuide")
    start()
    assert shown(), "an empty board shows no guide"
    add_state("idle")
    assert not shown(), "the guide covers a node"
    page.click("#undoBtn")
    assert shown(), "undo does not bring the guide back"
    add_not_block()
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
    reload_page()
    assert width() >= 1290, "the panels came back after a reload"
    page.keyboard.press("h")
    assert width() < 900, "H does not show the panels"
    page.click("#toggleRightSide")
    page.keyboard.press("h")
    assert width() >= 1290, "H does not hide the other panel"

    page.keyboard.press("h")
    choose_file("start.mono.json", before)
    page.wait_for_selector("#statusBanner.visible:has-text('Loaded')")
    page.click("#addStateBtn")
    page.keyboard.type("hf")
    assert page.input_value(".add-menu input") == "hf" and width() < 900, "H in a field is not only typed"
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
        trigger("seen", "SCORE", "gone"), trigger("spare", "SPARE", "gone")]))
    robot["items"][1]["assignments"] = {"arm": "s1", "old": "x"}
    robot["nodes"] += [{"id": f"copy-{x}", "itemId": "seen", "position": [x, 1500], "notSide": None} for x in (100, 2000)]
    start(json.dumps(robot))
    before = snapshot()
    badge = page.locator("#problemsBadge")
    count = page.locator("#problemsList section:not(.is-warning) button").count()
    assert page.locator("#problemsList .is-problem button").count() == 4 and badge.inner_text() == str(count), badge.inner_text()
    assert "is-problem" in badge.get_attribute("class"), "the tab does not show that something is wrong"
    focused = lambda: page.evaluate("document.activeElement.closest('[data-key]:not(button)')?.dataset.key ?? document.activeElement.id")
    selected = lambda: page.locator("#board .node.selected")

    def go(text):
        tab("problems")
        page.locator("#problemsList button", has_text=text).click()

    def all_in_view():
        view = page.locator("#viewport").bounding_box()
        boxes = [el.bounding_box() for el in selected().all()]
        return all(box["x"] >= view["x"] and box["y"] >= view["y"] and box["x"] + box["width"] <= view["x"] + view["width"]
                   and box["y"] + box["height"] <= view["y"] + view["height"] for box in boxes)

    page.keyboard.press("h")
    tab("problems")
    page.locator("#problemsList button", has_text="state SCORE uses a deleted subsystem").focus()
    for _ in range(2):  # held down, so the key repeats
        page.keyboard.down("Enter")
    page.keyboard.up("Enter")
    assert snapshot() == before, "holding Enter also presses the button it goes to"
    assert focused() == "old" and selected().count() == 1 and all_in_view(), f"a state out of view: focus on {focused()}"
    go("trigger SCORE")
    assert focused() == "sensorId" and selected().count() == 2 and all_in_view(), f"a trigger with copies: focus on {focused()}"
    page.evaluate("document.getElementById('triggers').open = false")
    go("trigger SPARE")
    assert focused() == "spare" and page.locator("#triggersList [data-key=spare]").is_visible(), f"a trigger off the board: focus on {focused()}"
    go("F1 is on canivore")
    assert focused() == "canBus" and page.is_visible("#motorCards"), f"a follower: focus on {focused()}"
    go("trigger SCORE")
    assert focused() == "sensorId" and page.is_visible("#board"), f"from the Hardware tab: focus on {focused()}"
    assert snapshot() == before and page.is_disabled("#undoBtn"), "going to a problem changed the project"


def motor_warnings():
    """Settings at 0 are listed and marked, but not counted. A click opens their group on the motor's card."""
    robot = json.loads(ROBOT)
    robot["items"] = [{**i, "config": {}} if i["kind"] == "motor" else i for i in robot["items"]]
    start(json.dumps(robot))
    warnings = page.locator("#problemsList .is-warning button")
    fixes = page.locator("#problemsList section:not(.is-warning) button").count()
    assert page.inner_text("#problemsBadge") == (str(fixes) if fixes else "✓"), "warnings are counted"
    gains = warnings.filter(has_text="ARM: kP is 0")
    assert gains.count() == 1 and not warnings.filter(has_text="trapezoidal").count(), warnings.all_text_contents()

    tab("problems")
    gains.click()
    kp = row("arm-motor", "[data-key='Slot0.kP'] input")
    assert kp.is_visible() and kp.evaluate("el => el === document.activeElement"), "the field is not open"
    page.keyboard.type("3")
    page.keyboard.press("Enter")
    assert not warnings.filter(has_text="ARM").count(), warnings.all_text_contents()
    assert kp.is_visible() and not row("arm-motor", ".issue-mark").count(), "the group closed, or the card still has a mark"
    assert row("lift-motor", ".issue-mark").count() == 1, "a card with a warning has no mark"

    tab("subsystems")
    row("s0", "select").select_option("talonfx.position_motion_magic")
    assert warnings.filter(has_text="trapezoidal max velocity, trapezoidal max acceleration, trapezoidal max jerk are 0, but S0 uses them").count() == 1, warnings.all_text_contents()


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
    ("unfinished text", unfinished_text),
    ("unfinished rename", unfinished_rename),
    ("redraw while typing", redraw_while_typing),
    ("shortcuts on other tabs", shortcuts_on_tabs),
    ("shortcuts behind a question", shortcuts_in_dialogue),
    ("wheel over a number", wheel_over_number),
    ("selection after loading", selection_after_load),
    ("click after typing", click_after_typing),
    ("click after a rename", click_after_rename),
    ("keyboard between fields", keyboard_between_fields),
    ("keys after Enter", keys_after_enter),
    ("undo after an edit", undo_after_edit),
    ("focus in lists", focus_in_lists),
    ("kept in place", kept_in_place),
    ("shown after undo", shown_after_undo),
    ("preview after a delete", preview_after_delete),
    ("touch", touch),
    ("several items", several_items),
    ("refused values", refused_values),
    ("names in use", names_in_use),
    ("fitting sensors", fitting_sensors),
    ("camera settings", camera_settings),
    ("list and board", list_and_board),
    ("several kinds selected", several_kinds_selected),
    ("tolerance unit", tolerance_unit),
    ("old errors", old_errors),
    ("one confirm for two paths", one_confirm_for_two_paths),
    ("motor cards", motor_cards), ("adders stay", adders_stay),
    ("current limits", current_limits),
    ("simulation", simulation),
    ("swerve drive", swerve_drive),
    ("swerve drive by hand", drive_by_hand),
    ("one subsystem open", one_subsystem_open),
    ("Enter adds", enter_adds),
    ("guide on an empty board", guide),
    ("a state and a trigger with one name", state_and_trigger_names),
    ("copies of a trigger", copies),
    ("hide the side panels", hide_sides),
    ("substates table", substates_table),
    ("add from the substates table", add_from_substates_table),
    ("substates preview", substates_preview),
    ("other subsystems", other_subsystems),
    ("large substates table", large_substates_table),
    ("scrolling names", scrolling_names),
    ("put on the board", put_on_board),
    ("go to problems", go_to_problems),
    ("motor warnings", motor_warnings),
    ("errors stay", errors_stay),
])
