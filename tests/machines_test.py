"""Browser test: several state machines in one project. Each check starts on a new page.

Run from the project root: python3 tests/machines_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
"""
import json
import sys

sys.dont_write_bytecode = True
from pages import *


def nested():
    """TELEOP is on top of ROBOT, which runs the ARM: DEFAULT and SCORE with a path each way."""
    state = lambda key, machine, **assignments: {"id": key, "kind": "state", "name": "DEFAULT" if key == "idle" else key.upper(), "machineId": machine, "assignments": assignments}
    trigger = lambda key, machine: {"id": key, "kind": "trigger", "name": key.upper(), "machineId": machine, "source": "custom"}
    place = lambda key, x, y: {"id": f"node-{key}", "itemId": key, "position": [x, y], "notSide": None}
    arrow = lambda start, end: {"id": f"{start}-{end}", "startNodeId": f"node-{start}", "endNodeId": f"node-{end}", "waypoints": []}
    return json.dumps({
        "format": "monophonic-project", "version": 5,
        "items": [
            {"id": "robot", "kind": "machine", "name": "ROBOT"}, {"id": "teleop", "kind": "machine", "name": "TELEOP"},
            SUBSYSTEM, {"id": "intake", "kind": "subsystem", "name": "INTAKE", "port": 2},
            state("idle", "robot", arm="s0"), state("score", "robot", arm="s1"), trigger("go", "robot"), trigger("done", "robot"),
            state("drive", "teleop", robot="idle"), state("place", "teleop", robot="score"),
        ],
        # Off the grid, which loading corrects on the closed board too.
        "nodes": [place("idle", 100, 100), place("score", 100, 500), place("go", 300, 300), place("done", 500, 300),
                  place("drive", 1003, 1100), place("place", 1000, 1300)],
        "arrows": [arrow("idle", "go"), arrow("go", "score"), arrow("score", "done"), arrow("done", "idle")],
        "notBlocks": [{"id": "not", "position": [1507, 1500], "machineId": "teleop"}],
    })


bar = lambda: page.locator(".view-panel.active .machine-bar")
opened = lambda: bar().locator("select").evaluate("el => el.selectedOptions[0].text")
on_board = lambda: sorted(page.locator("#board .node-label").all_text_contents())
inspector = lambda key: page.locator(f"#inspectorContent [data-key='{key}']").first
SETTINGS = ["State machine"]  # what the inspector shows while nothing is selected
problems = lambda: page.locator("#problemsList .is-problem button").all_text_contents()


tree_button = lambda name: bar().locator(f".machine-tree button[title='Open {name}']")


def tree():
    """The names in the machine tree, each with its level, and the open one with a >."""
    return bar().locator(".machine-tree .tree-open").evaluate_all("""buttons => buttons.map((el) => {
        let level = -1;
        for (let list = el.closest("ul"); list; list = list.parentElement.closest("ul")) level++;
        return "  ".repeat(level) + (el.getAttribute("aria-current") ? ">" : "") + el.firstChild.data;
    })""")


def linked(name):
    """The machines at the root of the tree that the line of this shared machine touches."""
    return bar().locator(".machine-tree").evaluate("""(tree, name) => {
        const boxes = [...tree.querySelectorAll(".tree-roots > li")];
        const target = boxes.find((item) => item.querySelector(".tree-open").firstChild.data === name);
        const key = target.querySelector(".is-target").dataset.key;
        return boxes.filter((item) => item.querySelector(`.is-linked[data-key="${key}"]`)).map((item) => item.querySelector(".tree-open").firstChild.data);
    }""", name)


def add_machine(place):
    page.click("#leftSide button[title='Add a state machine']")
    page.get_by_role("menuitem", name=place, exact=True).click()


def switch(name):
    bar().locator("select").select_option(label=name)


def open_and_return():
    """Opening a machine changes nothing in the project, and shows all of its board."""
    start(nested())
    before = snapshot()
    for name, nodes in (("TELEOP", ["DEFAULT", "DRIVE", "PLACE"]), ("ROBOT", ["DEFAULT", "DONE", "GO", "SCORE"])) * 2:
        switch(name)
        assert opened() == name and on_board() == nodes, f"{name} shows {on_board()}"
        view = page.locator("#viewport").bounding_box()
        for item_node in page.locator("#board .node").all():
            box = item_node.bounding_box()
            assert view["x"] <= box["x"] and box["y"] + box["height"] <= view["y"] + view["height"], f"a node of {name} is out of view"
        assert snapshot() == before and page.is_disabled("#undoBtn"), f"opening {name} changed the project"
    assert page.locator("#board .edge").count() == 4 and page.locator("#board .not-tile").count() == 0, "the board is not the same again"
    switch("TELEOP")
    page.locator("#board .node", has_text="PLACE").click()
    inspector("robot").locator("button").click()
    assert opened() == "ROBOT", "Open does not open the lower machine"
    back = tree_button("TELEOP")
    for view in ("assign", "preview3d", "fsm"):
        tab(view)
        assert back.is_visible(), f"no way back on {view}"
    back.click()
    assert opened() == "TELEOP", "the way back does not work"
    assert snapshot() == before and not problems(), problems()


def select_in_sidebar():
    """A click in the sidebar shows a state or trigger in the inspector, on the board or not."""
    start(nested())
    before = snapshot()
    title = lambda: page.locator("#inspectorContent h3").all_text_contents()
    row = lambda key: page.locator(f"#leftSide .selection [data-key={key}]")
    row("go").locator(".scrolling-name").click()
    assert title() == ["GO"] and page.locator("#board .node.selected").all_inner_texts() == ["GO"], title()
    row("score").locator(".scrolling-name").press("Enter")
    assert title() == ["SCORE"] and page.locator("#leftSide .selection [aria-pressed=true]").count() == 1, "Enter does not select"
    switch("TELEOP")
    row("place").click(position={"x": 12, "y": 25})
    inspector("robot").locator("button").click()
    assert opened() == "ROBOT" and title() == SETTINGS, "Open cannot be reached from the sidebar"
    switch("TELEOP")
    tree_button("ROBOT").click()
    assert opened() == "ROBOT", "the tree does not go down"
    assert snapshot() == before and page.is_disabled("#undoBtn"), "selecting changed the project"
    delete_node(node("SCORE"))
    row("score").locator(".scrolling-name").click()
    assert title() == ["SCORE"] and "Not on the board" in page.text_content("#inspectorContent"), title()
    inspector("arm").locator("select").select_option(label="S5")
    assert item("SCORE")["assignments"] == {"arm": "s5"} and title() == ["SCORE"], "it cannot be edited off the board"
    click_empty_board()
    assert title() == SETTINGS, "it stays selected"


def undo_shows_the_edit():
    """Undo and redo go to the machine that they change."""
    start(nested())
    states = [snapshot()]
    steps = [("ROBOT", "climb"), ("TELEOP", "stop"), ("ROBOT", "stow")]
    for name, state in steps:
        switch(name)
        add_state(state)
        states.append(snapshot())
    switch("TELEOP")
    for (name, _), expected in zip(reversed(steps), reversed(states[:-1])):
        page.click("#undoBtn")
        assert snapshot() == expected and opened() == name, f"an undo in {name} shows {opened()}"
    assert page.is_disabled("#undoBtn"), "opening machines added undo steps"
    for (name, _), expected in zip(steps, states[1:]):
        page.click("#redoBtn")
        assert snapshot() == expected and opened() == name, f"a redo in {name} shows {opened()}"
    save_as("nested")
    banner("Project saved")
    reload_page()
    tab("saves")
    assert "2 state machines" in card("nested").locator("small").text_content(), "the save does not count them"
    card("nested").locator("text=Load").click()
    banner("Loaded")
    assert snapshot() == states[-1], "saving and loading changed the project"


def build_one():
    """A machine on top, made through the interface: its states choose states of the one below."""
    start()
    add_state("idle")
    add_machine("Not linked")
    assert opened() == "MACHINE 1" and on_board() == ["DEFAULT"], "the new machine is not open, or has more than its default state"
    add_state("idle")  # the name is free here
    assert not page.is_visible("#statusBanner"), "two machines cannot both have an IDLE"
    node("IDLE").click()
    inspector("main").locator("select").select_option(label="IDLE")
    add_trigger("Arrived")
    page.keyboard.press("Escape")
    node("ARRIVED").click()
    choice = page.locator("#inspectorContent select")
    assert choice.locator("option").all_text_contents() == ["Choose…", "MAIN"], "a machine can wait for itself"
    choice.select_option(label="MAIN")
    assert item("ARRIVED")["params"] == {"machineId": "main"}, item("ARRIVED")
    switch("MAIN")
    page.click("#leftSide button[title='Settings of this state machine']")
    assert page.evaluate("document.activeElement.value") == "MAIN", "the name does not have the focus"
    page.keyboard.type("robot")
    page.keyboard.press("Enter")
    assert opened() == "ROBOT" and item("ROBOT")["id"] == "main", "the machine is not renamed"
    settings = page.locator("#inspectorContent")
    assert "chosen by: MACHINE 1" in settings.text_content(), "it does not say what is above"
    inspector("name").locator("input").fill("machine 1")
    page.keyboard.press("Enter")
    banner('"MACHINE 1" already exists')
    page.click("#toggleRightSide")
    tab("assign")
    page.click("#assignView button[title='Settings of this state machine']")
    assert settings.is_visible() and page.is_visible("#board"), "the settings do not open from another tab"


def machine_tree():
    """The tree shows who runs whom, follows each edit, and opens a machine."""
    start()
    assert not bar().locator(".machine-tree").count(), "one machine has a tree"
    start(nested())
    before = snapshot()
    assert tree() == [">TELEOP", "  ROBOT"] or tree() == ["TELEOP", "  >ROBOT"], tree()
    assert "Runs ARM" in tree_button("ROBOT").inner_text(), "it does not say what ROBOT runs"
    assert "Not linked" not in bar().inner_text(), "linked machines are called not linked"
    tree_button("TELEOP").focus()
    page.keyboard.press("Enter")
    assert tree() == [">TELEOP", "  ROBOT"], tree()
    assert page.evaluate("document.activeElement.title") == "Open TELEOP", "opening a machine takes the focus away"
    assert snapshot() == before and page.is_disabled("#undoBtn"), "the tree changed the project"
    add_machine("Not linked")
    assert tree() == ["TELEOP", "  ROBOT", ">MACHINE 1"], tree()
    assert "Not linked" in tree_button("MACHINE 1").inner_text() and "To put a machine below another" in bar().inner_text(), "it does not say how to link it"
    node("DEFAULT").click()
    inspector("robot").locator("select").select_option(label="SCORE")
    assert tree() == ["TELEOP", ">MACHINE 1", "ROBOT"], f"a shared machine is not there once: {tree()}"
    assert linked("ROBOT") == ["TELEOP", "MACHINE 1", "ROBOT"], linked("ROBOT")
    assert "To put a machine below another" not in bar().inner_text(), "the help stays"
    page.click("#undoBtn")
    assert tree() == ["TELEOP", "  ROBOT", ">MACHINE 1"], tree()
    bar().locator("summary").click()
    switch("ROBOT")
    assert not bar().locator("details").evaluate("el => el.open"), "the closed tree opens by itself"


def above_and_below():
    """A new machine goes above or below the open one, and the tree deletes machines."""
    start()
    empty = snapshot()
    delete = lambda name: bar().get_by_role("button", name=f"Delete state machine {name}", exact=True).first.click()
    add_machine("Below MAIN")
    assert page.evaluate("document.activeElement.value") == "MACHINE 1", "its name does not have the focus"
    page.keyboard.type("lift")
    page.keyboard.press("Enter")
    assert tree() == ["MAIN", "  >LIFT"], tree()
    page.locator("#machinePath button", has_text="MAIN").click()
    add_machine("Above MAIN")
    assert tree() == [">MACHINE 1", "  MAIN", "    LIFT"], tree()
    page.click("#undoBtn")
    assert tree() == [">MAIN", "  LIFT"], f"adding is more than one undo step: {tree()}"
    page.click("#redoBtn")
    switch("MAIN")
    add_machine("Above MAIN")
    assert tree() == ["MACHINE 1", ">MACHINE 2", "MAIN", "  LIFT"], tree()
    before = snapshot()
    switch("LIFT")
    add_machine("Above LIFT")
    banner("LIFT is already below MAIN")
    switch("MACHINE 2")
    add_machine("Above MACHINE 2")
    banner("MACHINE 2 shares what it runs with MACHINE 1")
    assert snapshot() == before, "a refused machine was added"

    switch("LIFT")
    delete("LIFT")
    assert opened() == "MAIN" and tree() == ["MACHINE 1", "MACHINE 2", ">MAIN"], tree()
    assert not problems(), problems()
    page.click("#undoBtn")
    assert snapshot() == before, "one undo does not bring it back"
    delete("MAIN")
    assert sorted(name.strip(" >") for name in tree()) == ["LIFT", "MACHINE 1", "MACHINE 2"], tree()
    assert not problems(), problems()
    delete("MACHINE 1")
    delete("MACHINE 2")
    assert not bar().locator(".machine-tree").count() and opened() == "LIFT", "the last machine is still in a tree"
    assert len(json.loads(snapshot())["items"]) == len(json.loads(empty)["items"]), "something of a deleted machine is left"


def duplicate():
    """A copy of a machine opens with the same board, and is linked to the same machine below."""
    start(nested())
    switch("TELEOP")
    before, nodes = snapshot(), on_board()
    add_machine("Duplicate TELEOP")
    assert page.evaluate("document.activeElement.value") == "TELEOP 2", "its name does not have the focus"
    assert on_board() == nodes and page.locator("#board .not-tile").count() == 1, on_board()
    assert tree() == ["TELEOP", ">TELEOP 2", "ROBOT"] and linked("ROBOT") == ["TELEOP", "TELEOP 2", "ROBOT"], tree()
    assert not problems() and not page.is_visible("#statusBanner.visible:not(.success)"), problems()
    page.click("#undoBtn")
    assert snapshot() == before, "one undo does not remove the copy"
    switch("ROBOT")
    page.get_by_role("button", name="Duplicate state machine ROBOT", exact=True).click()
    banner("ROBOT 2 and ROBOT both run ARM")
    assert opened() == "ROBOT 2" and on_board() == ["DEFAULT", "DONE", "GO", "SCORE"], on_board()
    assert page.locator("#board .edge").count() == 4, "its arrows are missing"
    assert problems() == ["ARM is used by several state machines at once: ROBOT, ROBOT 2"], problems()


def many_machines():
    """On the Substates and 3D Preview tabs, the tree scrolls and leaves room, and is the same as in the FSM Editor."""
    text = json.loads(nested())
    text["items"] += [{"id": f"auto{i}", "kind": "machine", "name": f"AUTO {i}"} for i in range(20)]
    text["items"] += [{"id": f"go{i}", "kind": "state", "name": "GO", "machineId": f"auto{i}", "assignments": {"robot": "score"}} for i in range(20)]
    start(json.dumps(text))
    tab("fsm")
    expected = tree()
    assert len(expected) == 22 and expected[-1].strip(" >") == "ROBOT", expected
    box = lambda selector: page.locator(selector).bounding_box()
    tab("assign")
    assert tree() == expected, tree()
    for width, height in ((1400, 900), (1280, 700)):
        page.set_viewport_size({"width": width, "height": height})
        table, machines = box("#assignArea"), box("#assignView .machine-tree")
        assert table["y"] + table["height"] <= height and table["height"] > 150, f"the table has no room at {width}: {table}"
        assert machines["x"] + machines["width"] <= table["x"] and machines["y"] + machines["height"] <= height, "the tree is not beside the table"
    tree_button("ROBOT").click()  # scrolls to it
    assert opened() == "ROBOT", "the end of the tree cannot be reached"
    beside = box("#assignArea")
    bar().locator("summary").click()
    wait_until(lambda: box("#assignArea")["x"] < beside["x"] - 200, "closing the tree does not give its room to the table")
    page.set_viewport_size({"width": 1000, "height": 800})
    bar().locator("summary").click()
    wait_until(lambda: box("#assignArea")["y"] > box("#assignView .machine-tree")["y"] + 200, "the tree is not above the table in a narrow window")
    assert box("#assignArea")["height"] > 150, "the table has no room in a narrow window"
    page.set_viewport_size({"width": 1400, "height": 900})
    tab("preview3d")
    assert [name.strip(" >") for name in tree()] == [name.strip(" >") for name in expected], tree()
    assert box("#previewSetup")["height"] > 150, "the settings in the 3D preview have no room"


def machine_path():
    """The line below the tabs names the open machine and those above it, and opens them."""
    start()
    assert not page.locator("#machinePath").is_visible(), "one machine has a path"
    start(nested())
    line = page.locator("#machinePath")
    before = snapshot()
    path = lambda: line.inner_text().upper().split()
    switch("ROBOT")
    assert path() == ["TELEOP", "›", "ROBOT"], path()
    for view, is_shown in (("assign", True), ("preview3d", True), ("hardware", False), ("saves", False), ("fsm", True)):
        tab(view)
        assert line.is_visible() == is_shown, f"the path is wrong on {view}"
    line.locator("button").click()
    assert opened() == "TELEOP" and path() == ["TELEOP"], path()
    assert snapshot() == before and page.is_disabled("#undoBtn"), "the path changed the project"
    add_machine("Not linked")
    node("DEFAULT").click()
    inspector("robot").locator("select").select_option(label="SCORE")
    for upper, name in (("TELEOP", ["TELEOP"]), ("MACHINE 1", ["MACHINE", "1"])):
        tree_button(upper).click()
        tree_button("ROBOT").click()
        assert path() == [*name, "+1", "›", "ROBOT"], f"not the way that the user came: {path()}"


def choices():
    """Only what is free is offered, and which subsystems must be finished is stored per state."""
    start(nested())
    node("DEFAULT").click()
    assert page.locator("#inspectorContent .awaited label").all_inner_texts() == [" ARM"], "INTAKE does nothing in this state"
    before = snapshot()
    box = page.locator("#inspectorContent .awaited input")
    box.click()
    assert item("DEFAULT")["notAwaited"] == ["arm"] and not box.is_checked(), item("DEFAULT")
    box.click()
    assert snapshot() == before, "waiting for everything is not the default"
    box.click()
    inspector("arm").locator("select").select_option(label="Unchanged")
    assert "notAwaited" not in item("DEFAULT") and not box.count(), "it is remembered for a subsystem that is not used"
    page.click("#undoBtn")
    assert item("DEFAULT")["notAwaited"] == ["arm"], "one undo does not bring both back"
    switch("TELEOP")
    tab("assign")
    assert page.locator("#assignArea thead th").all_text_contents() == ["State", "Copy", "INTAKE+", "ROBOT"], "wrong columns"
    assert "ARM is run by ROBOT" in page.text_content("#assignArea"), "it does not say why ARM is missing"
    page.get_by_label("ROBOT in DRIVE").select_option(label="SCORE")
    assert item("DRIVE")["assignments"] == {"robot": "score"}, item("DRIVE")
    tab("preview3d")
    page.locator("#previewStatePicker select").select_option(label="DRIVE")
    status = page.locator("#preview3dView .preview-status")
    wait_until(lambda: "ARM: S1" in status.text_content(), "the lower machine's state is not followed down")


def problems_and_deleting():
    """Something unfinished in a closed machine opens it. Deleting a machine takes its states along, and undo brings all back."""
    start(nested())
    delete_node(node("DONE"))
    switch("TELEOP")
    assert not problems(), problems()  # a path back is no must
    tab("problems")
    page.locator("#problemsList button", has_text="SCORE leads nowhere yet (ROBOT)").click()
    assert page.is_visible("#board") and opened() == "ROBOT", "it does not open its machine"
    assert page.locator("#board .node.selected").all_inner_texts() == ["SCORE"], "its state is not selected"
    before = snapshot()
    click_empty_board()
    delete = page.locator("#inspectorContent button", has_text="Delete")
    delete.click()
    assert names() == {"ARM", "INTAKE", "DRIVE", "PLACE"}, names()
    assert problems() == ["state DRIVE uses a deleted subsystem", "state PLACE uses a deleted subsystem"], problems()
    assert opened() == "TELEOP" and delete.is_disabled(), "the last machine can be deleted"
    page.click("#undoBtn")
    assert snapshot() == before, "one undo does not bring it back"
    assert on_board() == ["DEFAULT", "GO", "SCORE"], on_board()


run([
    ("open and return", open_and_return),
    ("select in the sidebar", select_in_sidebar),
    ("undo shows the edit", undo_shows_the_edit),
    ("build one", build_one),
    ("machine tree", machine_tree),
    ("above and below", above_and_below),
    ("duplicate", duplicate),
    ("many machines", many_machines),
    ("machine path", machine_path),
    ("choices", choices),
    ("problems and deleting", problems_and_deleting),
])
