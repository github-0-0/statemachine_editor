"""Browser test: saves never lose work silently. Each check starts on a new page.

Run from the project root: python3 tests/saves_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
"""
import json
import pathlib
import sys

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


def reload_page():
    page.reload(timeout=60000)
    page.wait_for_selector("#inspectorContent p")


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
    assert badge(), "an import counts as stored in this browser"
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
    assert "1 states · 1 triggers" in card("good").inner_text(), card("good").inner_text()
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


def name_after_reload():
    start()
    save_as("robot")
    reload_page()
    assert page.input_value("#projectName") == "Untitled Project", "the old name is shown over an empty board"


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
    page.evaluate("() => { window.readText = File.prototype.text; File.prototype.text = () => Promise.reject(new Error('gone')); }")
    choose_file("robot.mono.json", TWO_NODES)
    banner("could not be read")
    assert page.input_value("#projectImportFile") == "", "the same file cannot be chosen again"
    page.evaluate("() => { File.prototype.text = window.readText; }")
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
    for file, name in ((".mono.json", "Untitled Project"), ("Robot.MONO.JSON", "Robot"), (" my robot .json", "my robot"), ("n" * 300 + ".mono.json", "n" * 80)):
        choose_file(file, TWO_NODES)
        page.wait_for_function("name => document.getElementById('projectName').value === name || document.getElementById('confirmDialogue').offsetWidth", arg=name)
        if question():
            page.click("#confirmOkBtn")
        wait_until(lambda: page.input_value("#projectName") == name, f"{file[:20]} is called {page.input_value('#projectName')[:90]}")
        banner(f'Loaded "{name}"')
    tab("saves")
    page.click("#saveProjectBtn")
    title = page.locator(".save-project-card strong")
    assert title.evaluate("el => el.scrollWidth <= el.clientWidth && el.offsetWidth < el.parentElement.offsetWidth"), "a long name runs out of its card"
    rename_card("n" * 80, "  " + "m" * 90)
    assert list(projects()) == ["m" * 80], "a renamed project keeps a long name"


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
    node("WAIT").dblclick()
    edit("Größe 机器人")
    page.fill("#projectName", "robot")
    before = snapshot()
    with page.expect_download() as download:
        page.click("#exportFileBtn")
    assert download.value.suggested_filename == "robot.mono.json", download.value.suggested_filename
    exported = pathlib.Path(download.value.path()).read_bytes().decode()
    start()
    for _ in range(2):
        choose_file("robot.mono.json", exported)
        banner("Loaded")
        assert snapshot() == before, "the exported file gives another project"
        assert page.input_value("#projectImportFile") == "", "the same file cannot be chosen again"
        page.click("#closeBannerBtn")
        tab("saves")
        page.click("#saveProjectBtn")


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
    assert item("ARM")["config"] == good and not badge(), f"loaded {item('ARM')['config']}"
    assert projects()["old"]["json"] == old, "loading changed the save"
    tab("hardware")
    page.click("#hwDetailPane summary:text-is('Feedback')")
    assert page.input_value("#hwDetailPane label:has-text('SensorToMechanismRatio') input") == "1", "the default is not shown"
    tab("saves")
    page.click("#closeBannerBtn")
    page.click("#saveProjectBtn")
    banner("Project saved")
    assert question() is None, "asked before replacing its own copy"
    reload_page()
    tab("saves")
    card("old").locator("text=Load").click()
    banner("Loaded")
    assert item("ARM")["config"] == good and not badge(), "the project is different after saving and reloading"
    choose_file("old.mono.json", old)
    wait_until(lambda: page.input_value("#projectImportFile") == "", "the file was not read")
    banner("Loaded")
    assert item("ARM")["config"] == good, "the imported file was not corrected"


run([
    ("leaving the page", leaving_the_page),
    ("leaving while typing", leaving_while_typing),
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
    ("name after reload", name_after_reload),
    ("builtin names", builtin_names),
    ("second question", second_question),
    ("unreadable file", unreadable_file),
    ("question focus", question_focus),
    ("cleaned names", cleaned_names),
    ("replacing projects", replacing_projects),
    ("save refused", save_refused),
    ("storage full", storage_full),
    ("export and import", export_and_import),
    ("oldest storage", oldest_storage),
    ("old config values", old_config_values),
])
