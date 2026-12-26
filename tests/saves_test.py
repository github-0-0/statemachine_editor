"""Browser test: saves never lose work silently. Each check starts on a new page.

Run from the project root: python3 tests/saves_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
"""
import json
import pathlib
import sys
import zipfile

sys.dont_write_bytecode = True
from pages import *

STORAGE = "monophonic_graph_projects"


def stored(key=STORAGE):
    return page.evaluate("key => localStorage.getItem(key)", key)


def projects():
    return json.loads(stored())


def store(projects):
    """Changes the saves without this page noticing."""
    text = projects if isinstance(projects, str) else json.dumps(projects)
    page.evaluate("([key, text]) => localStorage.setItem(key, text)", [STORAGE, text])


def open_tab(other=None):
    """Switches to another tab of the same browser, or opens one."""
    if other is None:
        other = page.context.new_page()
        prepare(other)
    page.current = other
    page.bring_to_front()


def check_leaving(is_asked, message):
    """Reloads the page, and checks whether the browser asks first. If it should, stays on the page."""
    asked = []

    def answer(dialog):
        asked.append(dialog.type)
        dialog.dismiss() if is_asked else dialog.accept()

    page.once("dialog", answer)
    if is_asked:
        # Not page.reload(), which would wait for a new page. Playwright's Firefox does this only once per page.
        page.evaluate("() => { setTimeout(() => location.reload()); }")
        wait_until(lambda: asked, message)
    else:
        reload_page()
    assert asked == (["beforeunload"] if is_asked else []), message
    if not is_asked:
        page.remove_listener("dialog", answer)


def leaving_the_page():
    start()
    tab("saves")
    check_leaving(False, "a new page asked")
    edit("one")
    check_leaving(True, "unsaved work was dropped without a question")
    assert names() == {"ONE"}, "staying lost the work"
    save_as("robot")
    check_leaving(False, "a saved project asked")


def leaving_while_typing():
    start(TWO_NODES)
    save_as("robot")
    tab("fsm")
    node("WAIT").click()
    type_unfinished(page.locator("#inspectorContent input[type=number]"), "7")
    check_leaving(True, "text still being typed was dropped without a question")
    assert item("WAIT")["params"]["durationSec"] == 7, "staying lost the typed text"


def save_shortcut():
    """Ctrl+S saves from any tab, with the text being typed, and typing goes on where it was."""
    start(TWO_NODES)
    page.evaluate("""() => { window.prevented = [];
        addEventListener("keydown", (event) => { if (event.key === "s" && event.ctrlKey && !event.shiftKey) prevented.push(event.defaultPrevented); }); }""")
    page.fill("#projectName", "robot")
    page.press("#projectName", "Enter")
    banner("Project saved")
    assert "robot" in projects() and not badge(), "Enter in the name field does not save"

    node("WAIT").click()
    before = snapshot()
    items = lambda: {entry["name"]: entry for entry in json.loads(projects()["robot"]["json"])["items"]}
    duration = lambda: items()["WAIT"]["params"]["durationSec"]
    seconds = page.locator("#inspectorContent input[type=number]")
    type_unfinished(seconds, "25")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("Control+Shift+s")
    assert duration() == 1, "Ctrl+Shift+S saves"
    page.keyboard.press("Control+s")
    assert duration() == 25 and not badge(), f"the text being typed was not saved: {duration()}"
    page.keyboard.type("7")
    page.keyboard.press("Control+s")
    assert duration() == 275, f"the focus or the caret moved: {duration()}"
    for _ in range(2):
        page.click("#undoBtn")
    assert snapshot() == before and page.is_disabled("#undoBtn"), "each typed text is not one undo step"
    page.click("#redoBtn")
    type_unfinished(seconds, "2.0")
    page.keyboard.press("Control+s")
    page.keyboard.type("5")
    page.keyboard.press("Control+s")
    assert duration() == 2.05 and seconds.input_value() == "2.05", f"2.0, saved and followed by 5, became {duration()}"
    page.keyboard.type("0")
    page.keyboard.press("Control+s")
    assert seconds.input_value() == "2.050", "saving changed the typed text"
    seconds.blur()
    assert seconds.input_value() == "2.05", "a field that was left does not show what is stored"
    type_unfinished(seconds, "-3")
    page.keyboard.press("Control+s")
    banner("Project saved. Duration (s) must be a number, 0 or more.")
    assert duration() == 2.05 and seconds.input_value() == "2.05", "the refused number did not go back"

    rename_on_board(node("IDLE"))
    page.keyboard.type("ready")
    page.keyboard.press("Control+s")
    assert set(items()) == {"WAIT", "READY", "DEFAULT", "MAIN"}, "the new name was not saved"
    page.click("#addStateBtn")
    page.keyboard.type("next")
    page.keyboard.press("Control+s")
    assert page.input_value(".add-menu input:focus") == "next", "the name for a new state is gone"
    page.keyboard.press("Enter")
    rename_on_board(node("READY"))
    page.keyboard.type("next")
    page.keyboard.press("Control+s")
    banner("Project saved. \"NEXT\" already exists.")

    tab("subsystems")
    page.click("#addSubsystemBtn")
    assert badge(), "no mark on the other tabs"
    page.keyboard.press("Control+s")
    assert not badge() and projects()["robot"]["json"] == snapshot(), "it does not save from another tab"
    page.click("text=+ Add substate")
    name = page.locator("#subsystemPane .hw-name-input").last
    type_unfinished(name, "grab ")
    page.keyboard.press("Control+s")
    page.keyboard.type("it")
    page.keyboard.press("Control+s")
    assert name.input_value() == "grab it" and items()["SUBSYSTEM 1"]["substates"][-1]["name"] == "GRAB IT", "typing did not go on after the space"
    tab("hardware")
    page.click("#addMotorBtn")
    port = page.locator("#motorCards label:has-text('CAN ID') input")
    type_unfinished(port, "63")
    page.click("#saveProjectBtn")
    banner("Project saved. CAN ID must be a whole number from 0 to 62.")

    type_unfinished(port, "99")
    port.blur()
    tab("fsm")
    node("READY").click()
    page.keyboard.press("Control+s")
    assert page.inner_text("#statusBannerText") == "Project saved.", "it repeats a refusal from before"
    add_state("late")
    kept = stored()
    box = node("LATE").bounding_box()
    page.mouse.move(box["x"] + 10, box["y"] + 10)
    page.mouse.down()
    page.mouse.move(box["x"] + 60, box["y"] + 10, steps=4)
    page.keyboard.press("Control+s")
    assert stored() == kept and page.locator("#board .is-dragging").count() == 1, "it saves during a drag"
    page.mouse.up()
    store({**projects(), "other": {"json": project(), "savedAt": 1}})
    kept = stored()
    page.fill("#projectName", "other")
    page.keyboard.press("Control+s")
    assert question() == 'Replace the saved project "other"?', f"no question before replacing a project: {question()}"
    page.keyboard.press("Control+s")
    assert question() and stored() == kept, "it saves while a question is open"
    page.click("#confirmCancelBtn")
    assert stored() == kept, "cancelling saved"
    pressed = page.evaluate("prevented")
    assert len(pressed) == 16 and all(pressed), f"the browser's own save dialog opens: {pressed}"


def tab_links():
    """A reload stays on the open tab, and the address of a tab opens it."""
    start()
    opened = lambda: page.locator(".nav-tab.active").get_attribute("data-view-tab")
    for view, link in (("assign", "#substates"), ("hardware", "#hardware"), ("subsystems", "#subsystems"), ("saves", "#saves"), ("preview3d", "#3d-preview"), ("problems", "#problems"), ("fsm", "#fsm-editor")):
        tab(view)
        reload_page()
        assert opened() == view and page.url.endswith(link), f"after a reload of {view}, {opened()} is open at {page.url}"
        assert page.locator(".view.active, [data-view-panel].active").count() == 1, "not exactly one tab is shown"
    page.evaluate("location.hash = '#hardware'")
    wait_until(lambda: opened() == "hardware", "a new address does not open its tab")
    page.evaluate("location.hash = '#gone'")
    reload_page()
    assert opened() == "fsm", "an unknown address does not open the first tab"


def loading_screen():
    """It covers the page until the project is drawn, and says so if the editor cannot start."""
    start()
    held = []
    page.route("**/src/main.ts*", lambda route: held.append(route))
    page.reload(wait_until="commit")
    page.wait_for_selector("#loadingScreen:has-text('Loading your project')")
    held[0].continue_()
    page.wait_for_selector("#loadingScreen", state="detached")
    assert node("DEFAULT").count() == 1, "it goes away before the project is drawn"
    page.unroute("**/src/main.ts*")
    page.route("**/src/main.ts*", lambda route: route.abort())
    page.reload()
    page.wait_for_selector("#loadingScreen:has-text('could not start')")


def new_project():
    start()
    save_as("Untitled Project")
    edit("one")
    tab("subsystems")
    page.click("#addSubsystemBtn")
    tab("fsm")
    node("ONE").click()
    tab("saves")
    before, kept = snapshot(), stored()
    page.click("#newProjectBtn")
    assert "Discard them and start a new project" in (question() or ""), f"unsaved work was dropped without a question: {question()}"
    page.click("#confirmCancelBtn")
    assert snapshot() == before, "cancelling changed the project"
    page.click("#newProjectBtn")
    page.click("#confirmOkBtn")
    wait_until(lambda: not names(), "the project is not empty")
    assert page.input_value("#projectName") == "Untitled Project 2", page.input_value("#projectName")
    assert not badge() and page.is_disabled("#undoBtn") and stored() == kept, "a new project is not a fresh start"
    assert page.locator("#board .node, #statesList > *, #subsystemsList > *").count() == 2, "more than DEFAULT is on screen"
    assert page.locator(".save-project-card[aria-current]").count() == 0, "a project is still marked as open"
    page.click("#newProjectBtn")
    assert question() is None, "asked with nothing to lose"
    edit("two")
    page.keyboard.press("Control+s")
    assert question() is None and set(projects()) == {"Untitled Project", "Untitled Project 2"}, "the new project replaced another one"


def open_project_mark():
    """The card of the project that this tab saved or loaded last says so."""
    marked = lambda: page.locator(".save-project-card[aria-current=true]:has-text('Open') strong").all_inner_texts()
    start()
    save_as("A")
    save_as("B")
    assert marked() == ["B"], f"after saving: {marked()}"
    page.fill("#projectName", "typed")
    assert marked() == ["B"], f"after typing a name: {marked()}"
    card("A").locator("text=Load").click()
    page.click("#confirmOkBtn")
    banner("Loaded")
    assert marked() == ["A"], f"after loading: {marked()}"
    rename_card("A", "C")
    assert marked() == ["C"], f"after renaming: {marked()}"
    first = page.current
    open_tab()
    tab("saves")
    assert marked() == ["C"], "a new tab does not mark the project that it reopened"
    rename_card("C", "D")
    open_tab(first)
    wait_until(lambda: marked() == [], "the mark stays after another tab renamed the project")


def leaving_after_export():
    start()
    edit("one")
    with page.expect_download():
        page.click("#exportFileBtn")
    assert badge(), "an export counts as stored in this browser"
    edit("two")
    check_leaving(True, "edits made after the export were dropped")
    with page.expect_download():
        page.click("#exportFileBtn")
    check_leaving(False, "asked although everything was just exported")


def leaving_after_import():
    start()
    tab("saves")
    choose_file("robot.mono.json", TWO_NODES)
    banner("Loaded")
    assert not badge() and projects()["robot"]["json"] == snapshot(), "an import is not saved"
    check_leaving(False, "asked although nothing changed since the import")
    choose_file("robot.mono.json", TWO_NODES)
    banner("Loaded")
    edit("extra")
    check_leaving(True, "edits made after the import were dropped")


def changed_elsewhere():
    start()
    edit("one")
    save_as("robot")
    first = page.current
    open_tab()
    tab("saves")
    card("robot").locator("text=Load").click()
    banner("Loaded")
    edit("from other")
    page.click("#saveProjectBtn")
    assert question() is None, "asked although this tab has the latest copy"
    theirs = projects()["robot"]["json"]
    open_tab(first)
    edit("from first")
    page.click("#saveProjectBtn")
    assert "changed elsewhere" in (question() or ""), f"no question about the other copy: {question()}"
    page.click("#confirmCancelBtn")
    assert projects()["robot"]["json"] == theirs and badge(), "cancelling replaced the other copy"
    page.click("#saveProjectBtn")
    page.click("#confirmOkBtn")
    banner("Project saved")
    assert projects()["robot"]["json"] == snapshot() and not badge(), "confirming did not save"
    edit("more")
    page.click("#saveProjectBtn")
    assert question() is None and not badge(), "asked again with nothing new"


def changed_during_question():
    start()
    edit("one")
    store({"robot": {"json": project(), "savedAt": 1}})
    save_as("robot")
    assert "Replace" in question(), "no question before replacing another project"
    newer = {"robot": {"json": project(("NEWER", "state", 100, 100)), "savedAt": 2}}
    store(newer)
    page.click("#confirmOkBtn")
    wait_until(question, "a copy stored during the question was replaced")
    page.click("#confirmCancelBtn")
    assert projects() == newer, "cancelling replaced it"


def ask_to_delete(*saves):
    """Opens the question about deleting A, and leaves it open in one tab while another tab is used."""
    start()
    for name in saves:
        edit(f"in {name}")
        save_as(name)
    first = page.current
    card("A").locator("text=Delete").click()
    assert question(), "no question before deleting"
    open_tab()
    tab("saves")
    return first


def confirm_delete(first):
    """The question was about an older project, so nothing may be deleted before a new question is answered."""
    newer = projects()
    open_tab(first)
    page.click("#confirmOkBtn")
    wait_until(question, "a project that was stored during the question was deleted")
    assert projects() == newer, "the saves changed before the new question was answered"
    page.click("#confirmCancelBtn")
    assert projects() == newer, "cancelling deleted it"
    card("A").locator("text=Delete").click()
    page.click("#confirmOkBtn")
    wait_until(lambda: "A" not in projects(), "Delete does not work after that")
    assert question() is None, "asked again with nothing new"


def renamed_during_delete():
    first = ask_to_delete("A", "C")
    rename_card("A", "B")
    rename_card("C", "A")
    confirm_delete(first)
    assert list(projects()) == ["B"], "the renamed project was deleted"


def saved_during_delete():
    first = ask_to_delete("A")
    card("A").locator("text=Load").click()
    banner("Loaded")
    edit("newer")
    page.click("#saveProjectBtn")
    banner("Project saved")
    confirm_delete(first)


def other_tab_during_press():
    """Another tab changes the saves while the mouse button is down on Delete."""
    old, newer = ({"json": project((name, "state", 100, 100)), "savedAt": 1} for name in ("OLD", "NEWER"))
    # What the other tab leaves, and whether the click on B's button still asks about B
    for left, is_asked in (({"B": old}, True), ({"A": old, "B": newer}, True), ({"A": old}, False)):
        start()
        store({"A": old, "B": old})
        reload_page()
        tab("saves")
        first = page.current
        open_tab()
        other = page.current
        open_tab(first)
        box = card("B").locator("text=Delete").bounding_box()
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.evaluate("() => { window.isNoticed = false; addEventListener('storage', () => { window.isNoticed = true; }); }")
        page.mouse.down()
        other.evaluate("([key, text]) => localStorage.setItem(key, text)", [STORAGE, json.dumps(left)])
        page.wait_for_function("window.isNoticed")
        page.mouse.up()
        if is_asked:
            wait_until(question, f"the click was lost when the other tab left {list(left)}")
            assert 'Delete "B"' in question(), question()
            assert projects() == left, "deleted without an answer"
            page.click("#confirmCancelBtn")
        else:
            banner("no longer saved")
            assert question() is None, "asked about a project that is gone"
        assert projects() == left, "a project was deleted that nobody agreed to delete"
        wait_until(lambda: set(page.locator(".save-project-card strong").all_inner_texts()) == set(left), "the cards are out of date")


def load_during_press():
    """Another tab deletes or changes the open project while the mouse button is down on another project's Load."""
    for change in ("deleted", "changed"):
        start()
        for name in ("C", "A"):
            edit(f"in {name}")
            save_as(name)
        assert not badge(), "the open project has unsaved changes"
        before = snapshot()
        left = projects()
        if change == "deleted":
            del left["A"]
        else:
            left["A"] = {"json": project(("NEWER", "state", 100, 100)), "savedAt": 2}
        first = page.current
        open_tab()
        other = page.current
        open_tab(first)
        page.evaluate("() => { window.isNoticed = false; addEventListener('storage', () => { window.isNoticed = true; }); }")
        box = card("C").locator("text=Load").bounding_box()
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.mouse.down()
        other.evaluate("([key, text]) => localStorage.setItem(key, text)", [STORAGE, json.dumps(left)])
        page.wait_for_function("window.isNoticed")
        assert badge(), f"no badge although the stored copy was {change}"
        page.mouse.up()
        wait_until(question, f"the only copy was dropped without a question after the stored one was {change}")
        page.click("#confirmCancelBtn")
        assert snapshot() == before and page.input_value("#projectName") == "A", "cancelling changed the open project"


def load_before_event():
    """The same when this tab has not heard of the change yet."""
    start()
    for name in ("C", "A"):
        edit(f"in {name}")
        save_as(name)
    before = snapshot()
    left = projects()
    del left["A"]
    store(left)
    check_leaving(True, "leaving dropped the only copy without a question")
    card("C").locator("text=Load").click()
    wait_until(question, "loading dropped the only copy without a question")
    page.click("#confirmCancelBtn")
    assert snapshot() == before, "cancelling changed the open project"


def unreadable_storage():
    start()
    for number, (damaged, key) in enumerate((('{"one": {"json": "{}"', "_backup"), ('[{"two": 2}]', "_backup_2"))):
        store(damaged)
        reload_page()
        tab("saves")
        assert "could not be read" in page.inner_text("#savedProjectsGrid"), "no message about the unreadable saves"
        banner("could not be read")
        edit("new")
        save_as("three")
        banner("Project saved")
        assert list(projects()) == ["three"], "the project was not saved"
        assert stored(STORAGE + key) == damaged, f"the unreadable data {number} is not in the backup"
    assert stored(STORAGE + "_backup").startswith('{"one"'), "the first backup was replaced"


def backup_refused():
    start()
    store("{damaged")
    page.evaluate("""() => { const { setItem } = Storage.prototype; Storage.prototype.setItem = function (key, value) {
        if (key.includes('backup')) throw new DOMException('full', 'QuotaExceededError');
        setItem.call(this, key, value); }; }""")
    edit("one")
    save_as("robot")
    banner("Not saved")
    page.wait_for_timeout(4000)  # other messages are gone after 3.5 s
    assert "no room to keep a backup" in page.inner_text("#statusBanner.visible"), "the message did not stay"
    page.click("#closeBannerBtn")
    assert not page.is_visible("#statusBanner"), "the message cannot be closed"
    assert stored() == "{damaged" and badge(), "saving destroyed data that could not be backed up"


def damaged_entries():
    start()
    damaged = {"null": None, "number": 5, "list": [], "empty": {}, "json": {"json": 5}, "items": {"json": '{"items":5}'},
               "null item": {"json": '{"items":[null]}'}, "null items": {"json": '{"items":null}'}, "date": {"json": "null", "savedAt": {}}}
    store({**damaged, "good": {"json": TWO_NODES, "savedAt": 1}})
    reload_page()
    tab("saves")
    assert page.locator(".save-project-card").count() == len(damaged) + 1, "cards are missing"
    assert page.locator(".save-project-card:has-text('Unreadable')").count() == len(damaged), "damaged entries are not marked"
    assert "2 states · 1 triggers" in card("good").inner_text(), card("good").inner_text()
    card("null").locator("text=Load").click()
    banner("could not be read")
    card("good").locator("text=Load").click()
    banner("Loaded")
    save_as("other")
    assert {name: projects()[name] for name in damaged} == damaged, "a save changed the damaged entries"
    tab("fsm")
    node("IDLE").click()
    page.keyboard.press("Delete")
    assert node("IDLE").count() == 0, "startup stopped before the shortcuts"


def other_tab_saves():
    start()
    edit("one")
    save_as("robot")
    first = page.current
    open_tab()
    save_as("second")
    open_tab(first)
    card("second").wait_for()
    assert not badge(), "another project's save turned the badge on"
    card("robot").locator("text=Rename").click()
    page.keyboard.type("half")
    open_tab(page.context.pages[1])
    card("second").locator("text=Duplicate").click()
    card("robot").locator("text=Delete").click()
    page.click("#confirmOkBtn")
    open_tab(first)
    page.wait_for_selector("#projectDirtyBadge.visible")
    assert page.input_value(".inline-rename-input") == "half", "the other tab ended the rename"
    page.keyboard.press("Escape")
    card("second copy").wait_for()
    assert card("robot").count() == 0, "the deleted project is still listed"


def gone_projects():
    start()
    edit("one")
    for action in ("Load", "Rename", "Duplicate", "Delete"):
        save_as("robot")
        store({"other": {"json": project(), "savedAt": 1}})
        if action == "Rename":
            rename_card("robot", "robot two")
        else:
            card("robot").locator(f"text={action}").click()
        banner("no longer saved")
        assert question() is None and list(projects()) == ["other"], f"{action} acted on a project that is gone"
        assert card("robot").count() == 0 and badge(), f"{action} left the screen as if it was still saved"
        assert names() == {"ONE"} and page.input_value("#projectName") == "robot", f"{action} changed the open project"


def fresh_load():
    start()
    save_as("robot")
    store({"robot": {"json": project(("NEWER", "state", 100, 100)), "savedAt": 1}})
    card("robot").locator("text=Load").click()
    if question():
        page.click("#confirmOkBtn")
    banner("Loaded")
    assert names() == {"NEWER"} and not badge(), "an old copy was loaded"


def reopened(name, contents, when):
    """Checks which project is open after the page loaded. An empty `contents` stands for a new project."""
    assert page.input_value("#projectName") == name, f"{when}, {page.input_value('#projectName')} is open"
    assert names() == contents and not badge(), f"{when}, the board has {names()}"
    assert page.is_disabled("#undoBtn"), f"{when}, opening the project is an undo step"


def last_project():
    """A reload opens the project that was open, if it is saved."""
    start()
    for name in ("A", "B"):
        edit(f"in {name}")
        save_as(name)
    reload_page()
    reopened("B", {"IN A", "IN B"}, "after saving")
    assert not page.is_visible("#statusBanner"), "a reload shows a message"
    assert card("B").get_attribute("aria-current") == "true", "the project is not marked as open"
    card("A").locator("text=Load").click()
    banner("Loaded")
    reload_page()
    reopened("A", {"IN A"}, "after loading")
    rename_card("A", "C")
    reload_page()
    reopened("C", {"IN A"}, "after renaming")
    card("C").locator("text=Delete").click()
    page.click("#confirmOkBtn")
    wait_until(lambda: "C" not in projects(), "the project was not deleted")
    page.once("dialog", lambda dialog: dialog.accept())
    reload_page()
    reopened("Untitled Project", set(), "after deleting")
    card("B").locator("text=Load").click()
    banner("Loaded")
    page.click("#newProjectBtn")
    banner("Started")
    reload_page()
    reopened("Untitled Project", set(), "after starting a new project")


def last_project_discarded_changes():
    """Changes that the user agreed to discard are gone after a reload, and the saved copy is open."""
    start()
    edit("one")
    save_as("robot")
    edit("two")
    page.once("dialog", lambda dialog: dialog.accept())
    reload_page()
    reopened("robot", {"ONE"}, "after discarding changes")


def last_project_in_tabs():
    """Each tab reopens its own project. A new tab opens the one used last."""
    start()
    edit("one")
    save_as("A")
    first = page.current
    open_tab()
    reopened("A", {"ONE"}, "in a new tab")
    edit("two")
    save_as("B")
    open_tab(first)
    reload_page()
    reopened("A", {"ONE"}, "in the first tab")


def last_project_gone_or_damaged():
    start()
    save_as("robot")
    store({})
    page.once("dialog", lambda dialog: dialog.accept())
    reload_page()
    reopened("Untitled Project", set(), "after another tab deleted the project")
    save_as("robot")
    store({"robot": {"json": "{", "savedAt": 1}})
    page.once("dialog", lambda dialog: dialog.accept())
    reload_page()
    banner('The last project, "robot", could not be read')
    reopened("Untitled Project", set(), "after the project was damaged")
    assert projects() == {"robot": {"json": "{", "savedAt": 1}}, "the damaged project was changed"


def builtin_names():
    start()
    special = ["constructor", "toString", "__proto__", "hasOwnProperty"]
    for name in special:
        edit(f"in {name}")
        save_as(name)
        assert question() is None, f"{name} counts as taken"
        banner("Project saved")
    for name in special:
        rename_card(name, "moved")
        assert "moved" in projects() and name not in projects(), f"{name} was not renamed"
        rename_card("moved", name)
        assert name in projects() and "moved" not in projects(), f"renaming to {name} lost the project"
    reload_page()
    tab("saves")
    assert page.locator(".save-project-card").count() == 4, "projects are missing after a reload"
    card("__proto__").locator("text=Load").click()
    banner("Loaded")
    assert "IN __PROTO__" in names() and not badge(), "__proto__ did not load"


def second_question():
    start()
    save_as("robot")
    edit("unsaved")
    card("robot").locator("text=Delete").click()
    choose_file("slow.mono.json", project())
    banner("Answer")
    assert question().startswith("Delete"), "the first question was replaced"
    page.click("#confirmOkBtn")
    wait_until(lambda: "robot" not in projects(), "the first question was not answered")
    assert names() == {"UNSAVED"}, "the second question discarded the edits"


def unreadable_file():
    start()
    tab("saves")
    page.evaluate("() => { window.readFile = File.prototype.arrayBuffer; File.prototype.arrayBuffer = () => Promise.reject(new Error('gone')); }")
    choose_file("robot.mono.json", TWO_NODES)
    banner("could not be read")
    assert page.input_value("#projectImportFile") == "", "the same file cannot be chosen again"
    page.evaluate("() => { File.prototype.arrayBuffer = window.readFile; }")
    choose_file("robot.mono.json", TWO_NODES)
    banner("Loaded")


def question_focus():
    start()
    save_as("robot")
    save_as("other")
    focused = lambda: page.evaluate("document.activeElement.id")

    def ask():
        page.fill("#projectName", "robot")
        page.click("#saveProjectBtn")
        assert question() and focused() == "confirmCancelBtn", f"the question starts on {focused()}"

    before = stored()
    ask()
    for key in ["Tab"] * 5 + ["Shift+Tab"] * 5:
        page.keyboard.press(key)
        assert page.evaluate("document.activeElement === document.body || Boolean(document.activeElement.closest('#confirmDialogue'))"), \
            f"{key} left the question for {focused()}"
    page.evaluate("document.getElementById('projectName').focus()")
    assert focused() != "projectName", "the page behind the question can be focused"
    page.keyboard.press("Escape")
    assert question() is None and focused() == "saveProjectBtn", "Escape did not go back to the button"
    ask()
    page.keyboard.press("Enter")
    assert question() is None and stored() == before, "Enter did not cancel"
    ask()
    page.evaluate("document.getElementById('projectName').value = 'robot X'")
    page.click("#confirmOkBtn")
    banner("Project saved")
    assert set(projects()) == {"robot", "other"} and badge(), "the name typed during the question counts as saved"


def cleaned_names():
    start()
    for file, name in ((".mono.json", "Untitled Project"), (".mono", "Untitled Project"), ("Arm.mono", "Arm"), ("Robot.MONO.JSON", "Robot"), (" my robot .json", "my robot"), ("n" * 300 + ".mono.json", "n" * 80)):
        choose_file(file, TWO_NODES)
        page.wait_for_function("name => document.getElementById('projectName').value === name || document.getElementById('confirmDialogue').offsetWidth", arg=name)
        if question():
            page.click("#confirmOkBtn")
        wait_until(lambda: page.input_value("#projectName") == name, f"{file[:20]} is called {page.input_value('#projectName')[:90]}")
        banner(f'Loaded "{name}"')
    tab("saves")
    page.click("#saveProjectBtn")
    title = card("n" * 80).locator("strong")
    assert title.evaluate("el => el.scrollWidth <= el.clientWidth && el.offsetWidth < el.parentElement.offsetWidth"), "a long name runs out of its card"
    rename_card("n" * 80, "  " + "m" * 90)
    assert "m" * 80 in projects(), "a renamed project keeps a long name"


def replacing_projects():
    """Saving over another project asks, and renaming over one is refused."""
    start()
    edit("one")
    save_as("robot")
    edit("two")
    save_as("other")
    before = stored()
    save_as("robot")
    assert question() == 'Replace the saved project "robot"?', f"no question: {question()}"
    page.click("#confirmCancelBtn")
    assert stored() == before, "cancelling replaced the project"
    rename_card("other", "robot")
    banner("already exists")
    assert stored() == before, "renaming replaced the project"
    for _ in range(2):
        card("robot").locator("text=Duplicate").click()
    assert set(projects()) == {"robot", "other", "robot copy", "robot copy 2"}, f"wrong copies: {list(projects())}"
    page.click("#saveProjectBtn")
    page.click("#confirmOkBtn")
    banner("Project saved")
    assert projects()["robot"]["json"] == snapshot(), "confirming did not save"


def save_refused():
    start()
    edit("one")
    page.evaluate("() => { Storage.prototype.setItem = () => { throw new DOMException('no', 'SecurityError'); }; }")
    save_as("robot")
    banner("refused")
    assert badge() and stored() is None, "a refused save counts as saved"


def storage_full():
    start()
    edit("one")
    save_as("robot")
    before = stored()
    page.evaluate("""() => { let text = 'x'.repeat(2 ** 22);
        for (let n = 0; text; n++) try { localStorage.setItem(`filler ${n}`, text); } catch { text = text.slice(text.length / 2 + 1); } }""")
    edit("two")
    full = "Browser storage is full. Delete a saved project or export this one."
    for refused in (lambda: page.click("#saveProjectBtn"), lambda: card("robot").locator("text=Duplicate").click()):
        refused()
        page.wait_for_timeout(4000)  # other messages are gone after 3.5 s
        assert page.is_visible("#statusBanner") and page.inner_text("#statusBannerText") == full, "no lasting message"
        page.click("#closeBannerBtn")
        assert not page.is_visible("#statusBanner"), "the message cannot be closed"
        assert stored() == before and badge(), "a refused save counts as saved"
    page.evaluate("() => { for (const key of Object.keys(localStorage)) if (key.startsWith('filler')) localStorage.removeItem(key); }")
    page.click("#saveProjectBtn")
    banner("Project saved")
    assert projects()["robot"]["json"] == snapshot(), "saving does not work again"
    page.wait_for_timeout(4000)
    assert not page.is_visible("#statusBanner"), "every message stays now"


def export_and_import():
    start(TWO_NODES)
    rename_on_board(node("WAIT"))
    edit("Größe 机器人")
    page.fill("#projectName", "robot")
    before = snapshot()
    with page.expect_download() as download:
        page.click("#exportFileBtn")
    assert download.value.suggested_filename == "robot.mono", download.value.suggested_filename
    exported = pathlib.Path(download.value.path()).read_bytes().decode()
    start()
    for _ in range(2):
        choose_file("robot.mono", exported)
        banner("Loaded")
        assert snapshot() == before, "the exported file gives another project"
        assert page.input_value("#projectImportFile") == "", "the same file cannot be chosen again"
        page.click("#closeBannerBtn")
        tab("saves")
        page.click("#saveProjectBtn")


def import_keeps_saves():
    """An import is saved at once, but never replaces a saved project."""
    start()
    edit("mine")
    save_as("robot")
    mine = projects()["robot"]
    choose_file("robot.mono", TWO_NODES)
    banner('Loaded "robot 2" and saved it in this browser. Another project is already called "robot".')
    assert projects()["robot"] == mine, "the import replaced a saved project"
    assert projects()["robot 2"]["json"] == snapshot() and not badge(), "the import is not saved"
    assert page.input_value("#projectName") == "robot 2" and card("robot 2").get_attribute("aria-current") == "true", "the import is not the open project"
    reload_page()
    assert names() == {"WAIT", "IDLE"}, "a reload does not open the import"
    choose_file("robot 2.mono", snapshot())
    banner('Loaded "robot 2" and saved')
    assert set(projects()) == {"robot", "robot 2"}, "importing the same project again adds a copy"


def import_not_saved():
    """If the browser refuses, the import is open, and the message says that it is not saved."""
    start()
    tab("saves")
    page.evaluate("() => { Storage.prototype.setItem = () => { throw new DOMException('no', 'SecurityError'); }; }")
    choose_file("robot.mono", TWO_NODES)
    banner("refused")
    assert names() == {"WAIT", "IDLE"} and page.input_value("#projectName") == "robot", "the import is not open"
    assert badge() and stored() is None, "a refused import counts as saved"


def oldest_storage():
    start()
    store({"old": TWO_NODES})
    reload_page()
    tab("saves")
    assert "Save date unknown" in card("old").inner_text(), "the old entry is not listed"
    card("old").locator("text=Load").click()
    banner("Loaded")
    assert names() == {"WAIT", "IDLE"} and not badge(), "the old entry did not load"



def old_config_values():
    """Values that the editor accepted before are corrected when a project loads."""
    robot = lambda config: project(items=[{**SUBSYSTEM, "config": config}])
    old = robot({"Feedback.SensorToMechanismRatio": 0, "Slot0.kP": 1e39, "Slot0.kI": 2})
    good = {"Slot0.kP": 3.4e38, "Slot0.kI": 2}
    start()
    store({"old": {"json": old, "savedAt": 1}})
    reload_page()
    tab("saves")
    assert "Unreadable" not in card("old").inner_text(), "the old save cannot be read"
    card("old").locator("text=Load").click()
    banner("Loaded")
    assert motor("ARM")["config"] == good and not badge(), f"loaded {motor('ARM')['config']}"
    assert projects()["old"]["json"] == old, "loading changed the save"
    tab("hardware")
    page.click("#motorCards summary:text-is('Gearing')")
    assert page.input_value("#motorCards label:has-text('Gear ratio') input") == "1", "the default is not shown"
    tab("saves")
    page.click("#closeBannerBtn")
    page.click("#saveProjectBtn")
    banner("Project saved")
    assert question() is None, "asked before replacing its own copy"
    reload_page()
    tab("saves")
    card("old").locator("text=Load").click()
    banner("Loaded")
    assert motor("ARM")["config"] == good and not badge(), "the project is different after saving and reloading"
    choose_file("old.mono.json", old)
    wait_until(lambda: page.input_value("#projectImportFile") == "", "the file was not read")
    banner("Loaded")
    assert motor("ARM")["config"] == good, "the imported file was not corrected"


def readable_zoom():
    """Opening and organizing keep names readable and start at DEFAULT. Only Fit shows everything."""
    def zoom():
        return int(page.inner_text("#zoomLabel").rstrip("%"))

    def assert_starts_at_default(when):
        assert zoom() == 60, f"{when} shows the board at {zoom()}%"
        view, start_node = page.locator("#viewport").bounding_box(), node("DEFAULT").bounding_box()
        x, y = start_node["x"] - view["x"], start_node["y"] - view["y"]
        assert 0 <= x <= view["width"] - start_node["width"] - 15 and 0 <= y <= 100, f"{when} shows DEFAULT at {(x, y)}"

    path = [("DEFAULT", "state", 1500, 1500), *((f"T{i}", "trigger", 180 * i, 200 * i) for i in range(16))]
    start(project(*path))
    assert_starts_at_default("opening a project")
    page.click("#fitBtn")
    assert zoom() < 60, f"Fit shows only a part, at {zoom()}%"

    in_a_row = json.loads(project(*path, *((f"S{i}", "state", 180 * i, 200 * i + 100) for i in range(16))))
    ids = [f"node-{i}" for i in [1, *(n for pair in zip(range(2, 18), range(18, 34)) for n in pair)]]
    in_a_row["arrows"] = [{"id": f"arrow-{a}", "startNodeId": a, "endNodeId": b, "waypoints": []} for a, b in zip(ids, ids[1:])]
    start(json.dumps(in_a_row))
    page.click("#fitBtn")
    page.click("#organizeBtn")
    assert_starts_at_default("organizing")

    start(project(("DEFAULT", "state", 100, 100), ("A", "state", 100, 300)))
    assert zoom() == 100, f"a small project opens at {zoom()}%"


def java_export():
    """What is missing is listed with links, and once all of it is there, the files are downloaded."""
    arm = {"id": "arm", "kind": "subsystem", "name": "ARM", "motorId": "motor"}
    motor = {"id": "motor", "kind": "motor", "name": "ARM", "model": "X60", "color": "blue", "port": 1}
    main = {"id": "main", "kind": "machine", "name": "MAIN"}
    start(json.dumps({"format": "monophonic-project", "version": 6, "items": [main, motor, arm], "nodes": [], "arrows": [], "notBlocks": []}))
    tab("saves")
    findings = page.locator("#javaFindings")
    assert findings.inner_text() == "", "something is listed before the first export"
    page.click("#exportJavaBtn")
    banner("The Java code was not written. 1 thing is missing")
    findings.get_by_role("button", name="ARM: choose its mechanism").click()
    mechanism = page.locator("#subsystemPane [data-key=mechanism] select")
    wait_until(lambda: mechanism.evaluate("el => el === document.activeElement"), "the line does not lead to the field")

    mechanism.select_option(label="Roller")
    tab("saves")
    assert "moment of inertia" in findings.inner_text(), "the list does not follow the project"
    tab("subsystems")
    page.fill("#subsystemPane [data-key=momentOfInertia] input", "0.5")
    page.keyboard.press("Enter")
    tab("saves")
    assert "Everything is there now" in findings.inner_text(), findings.inner_text()

    page.fill("#projectName", "Robot 2027")
    with page.expect_download() as download:
        page.click("#exportJavaBtn")
    assert download.value.suggested_filename == "Robot2027.zip", download.value.suggested_filename
    banner("Exported Robot2027.zip with 2 Java files.")
    with zipfile.ZipFile(download.value.path()) as files:
        assert files.testzip() is None, "a checksum is wrong"
        code = {name: files.read(name).decode("utf-8") for name in files.namelist()}
    assert list(code) == ["robot2027/Robot2027.java", "robot2027/mechanisms/Arm.java"], list(code)
    assert "public final class Robot2027 {" in code["robot2027/Robot2027.java"], code
    assert "PoundSquareInches.of(0.5)" in code["robot2027/mechanisms/Arm.java"], code
    assert findings.inner_text() == "", "the list stays after the export"


run([
    ("tab links", tab_links),
    ("loading screen", loading_screen),
    ("leaving the page", leaving_the_page),
    ("leaving while typing", leaving_while_typing),
    ("save shortcut", save_shortcut),
    ("new project", new_project),
    ("open project mark", open_project_mark),
    ("leaving after export", leaving_after_export),
    ("leaving after import", leaving_after_import),
    ("changed elsewhere", changed_elsewhere),
    ("changed during question", changed_during_question),
    ("renamed during delete", renamed_during_delete),
    ("saved during delete", saved_during_delete),
    ("other tab during a press", other_tab_during_press),
    ("load during a press", load_during_press),
    ("load before the event", load_before_event),
    ("unreadable storage", unreadable_storage),
    ("backup refused", backup_refused),
    ("damaged entries", damaged_entries),
    ("other tab saves", other_tab_saves),
    ("gone projects", gone_projects),
    ("fresh load", fresh_load),
    ("last project", last_project),
    ("last project, discarded changes", last_project_discarded_changes),
    ("last project in tabs", last_project_in_tabs),
    ("last project gone or damaged", last_project_gone_or_damaged),
    ("builtin names", builtin_names),
    ("second question", second_question),
    ("unreadable file", unreadable_file),
    ("question focus", question_focus),
    ("cleaned names", cleaned_names),
    ("replacing projects", replacing_projects),
    ("save refused", save_refused),
    ("storage full", storage_full),
    ("export and import", export_and_import),
    ("import keeps saves", import_keeps_saves),
    ("import not saved", import_not_saved),
    ("Java export", java_export),
    ("oldest storage", oldest_storage),
    ("old config values", old_config_values),
    ("readable zoom", readable_zoom),
])
