"""Browser test: saving into the folder of a robot project. Each check starts on a new page.

Run from the project root: python3 tests/robot_project_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
Only Chromium can write into a folder. A folder in the browser's own storage stands for the one that a person would choose.
"""
import json
import sys

sys.dont_write_bytecode = True
from pages import *

JAVA = "src/main/java/org/redtierobotics/generated"
MARK = ".wpilib/wpilib_preferences.json"
HOLD = {"id": "aHold", "name": "HOLD", "source": "template", "templateId": "talonfx.voltage",
        "params": {"output": 0, "setpoint": 0, "enableFOC": True, "feedforward": 0}}
ROBOT = json.dumps({"format": "monophonic-project", "version": 6, "nodes": [], "arrows": [], "notBlocks": [], "items": [
    {"id": "main", "kind": "machine", "name": "MAIN"},
    {"id": "motor", "kind": "motor", "name": "ARM", "model": "X60", "color": "blue", "port": 1},
    {"id": "arm", "kind": "subsystem", "name": "ARM", "motorId": "motor",
     "simulation": {"mechanism": "roller", "params": {"momentOfInertia": 1}}}]})
robot = lambda: page.locator("#robotProject")

FILES = """async ([path, text]) => {
    const names = path.split("/");
    let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("Robot", { create: true });
    for (const name of names.slice(0, -1)) folder = await folder.getDirectoryHandle(name, { create: true });
    const file = folder.getFileHandle(names.at(-1), { create: text !== null });
    if (text === null) {
        const handle = await file.catch(() => null);
        const content = async () => (await handle.getFile()).text();
        // The editor can replace the file between the two steps of reading it. Then it is read again.
        return handle && content().catch((error) => (error.name === "NotReadableError" ? content() : Promise.reject(error)));
    }
    const stream = await (await file).createWritable();
    await stream.write(text);
    await stream.close();
}"""


def read(path):
    """The text of this file in the robot project, or None if there is no such file."""
    return page.evaluate(FILES, [path, None])


def write(path, text):
    page.evaluate(FILES, [path, text])


def press(name):
    robot().get_by_role("button", name=name, exact=True).click()


def answer(question_part, is_yes):
    page.wait_for_selector("#confirmDialogue[open]")
    assert question_part in question(), question()
    page.click("#confirmOkBtn" if is_yes else "#confirmCancelBtn")


def page_value(call):
    """What this function of swerve.ts returns."""
    start()
    return page.evaluate(f"async () => (await import('./src/core/swerve.ts')).{call}")


def stand_in_for_dialog():
    page.evaluate("""() => { window.showDirectoryPicker = async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle("Robot", { create: true }); }""")


def open_folder(text=ROBOT):
    start(text)
    tab("saves")
    write(MARK, "{}")
    stand_in_for_dialog()
    press("Open robot project")
    banner("Opened Robot.")


def save_new(name="BOT"):
    save_as(name)
    answer(f'Add "{name}" to the robot project Robot?', True)
    banner("Saved in Robot, with 2 Java files.")


def save_into_folder():
    """Ctrl+S writes the project and its Java files, and asks only the first time."""
    open_folder()
    save_new()
    assert json.loads(read("monophonic/BOT.mono")) == json.loads(snapshot())
    assert "public final class Bot {" in read(f"{JAVA}/bot/Bot.java")
    assert "MotorModel.KRAKEN_X60" in read(f"{JAVA}/bot/mechanisms/Arm.java")
    assert "BOT" in robot().inner_text() and "As you last opened or saved it here" in robot().inner_text(), robot().inner_text()

    edit("IDLE")
    page.keyboard.press("ControlOrMeta+s")
    wait_until(lambda: "IDLE" in (read("monophonic/BOT.mono") or ""), "Ctrl+S does not write into the folder")
    wait_until(lambda: "mainIdle" in (read(f"{JAVA}/bot/Bot.java") or ""), "Ctrl+S does not write the Java")
    assert question() is None and not badge(), question()


def not_a_robot_project():
    start()
    tab("saves")
    stand_in_for_dialog()
    press("Open robot project")
    banner("Robot is not a robot project.")
    assert robot().get_by_role("button", name="Open robot project").is_visible()


def kept_out():
    """A project that should not go into the folder is saved in the browser as before, without asking again."""
    open_folder()
    save_as("TRY")
    answer("Without that, it is saved only in this browser", False)
    banner("Project saved.")
    assert read("monophonic/TRY.mono") is None
    page.click("#saveProjectBtn")
    page.wait_for_timeout(200)
    assert question() is None, "it asks each time"


def changed_outside():
    """Files that git or a person changed are replaced only after a yes."""
    open_folder()
    save_new()
    arm = f"{JAVA}/bot/mechanisms/Arm.java"
    write(arm, read(arm).replace("KRAKEN_X60", "KRAKEN_X44"))
    page.click("#saveProjectBtn")
    answer("mechanisms/Arm.java", False)
    banner("Saved in this browser, but not in Robot.")
    assert "KRAKEN_X44" in read(arm), "it was replaced after a no"
    page.click("#saveProjectBtn")
    answer("mechanisms/Arm.java", True)
    banner("Saved in Robot")
    assert "KRAKEN_X60" in read(arm), "it was not replaced after a yes"


def missing_for_java():
    """The project is saved even if it cannot be Java yet. The old Java stays, and what is missing is listed."""
    open_folder()
    save_new()
    tab("subsystems")
    page.locator("#subsystemPane [data-key=unitBasis] select").select_option("in")
    tab("saves")
    before = read(f"{JAVA}/bot/mechanisms/Arm.java")
    page.click("#saveProjectBtn")
    banner("Its Java was not updated, because 1 thing is missing.")
    assert "only turns" in page.inner_text("#javaFindings"), page.inner_text("#javaFindings")
    assert json.loads(read("monophonic/BOT.mono")) == json.loads(snapshot())
    assert read(f"{JAVA}/bot/mechanisms/Arm.java") == before


def left_out():
    """A swerve drive does not stop the Java. What is left out is listed."""
    robot_with_drive = json.loads(ROBOT)
    robot_with_drive["items"].append({"id": "drive", "kind": "subsystem", "name": "DRIVE", "classId": "SwerveDrive", "swerve": page_value("newSwerve()"), "substates": []})
    open_folder(json.dumps(robot_with_drive))
    save_as("BOT")
    answer('Add "BOT"', True)
    banner("Saved in Robot, with 2 Java files. 1 thing was left out")
    listed = page.locator("#javaFindings")
    assert "LEFT OUT" in listed.inner_text().upper() and "the robot does not drive" in listed.inner_text(), listed.inner_text()
    assert "// - DRIVE: a swerve drive cannot be exported yet" in read(f"{JAVA}/bot/Bot.java")
    with page.expect_download():
        page.click("#exportJavaBtn")
    banner("Exported Bot.zip with 2 Java files. 1 thing was left out")
    listed.get_by_role("button", name="DRIVE").click()
    assert page.is_visible("#subsystemPane"), "the line does not lead to the drive"


def load_from_folder():
    """A project of the folder opens, with a question if this browser has another version of it."""
    open_folder()
    save_new()
    changed = json.loads(ROBOT)
    changed["items"][2]["name"] = "WRIST"
    write("monophonic/BOT.mono", json.dumps(changed))
    page.evaluate("dispatchEvent(new Event('focus'))")
    wait_until(lambda: "Changed outside this browser" in robot().inner_text(), "the card does not say that git changed it")
    load = page.get_by_role("button", name="Load BOT from the robot project")
    load.click()
    banner('Loaded "BOT" from Robot.')  # the browser's copy is what the folder had before, so nothing is lost
    assert item("WRIST") and not badge()
    assert "WRIST" in page.evaluate("localStorage.getItem('monophonic_graph_projects')"), "this browser keeps the old version"

    # With changes on both sides, it asks.
    edit("IDLE")
    page.click("#saveProjectBtn")
    wait_until(lambda: "IDLE" in read("monophonic/BOT.mono"), "it was not saved")
    page.evaluate("""() => { const saves = JSON.parse(localStorage.monophonic_graph_projects);
        saves.BOT.json = saves.BOT.json.replace("IDLE", "READY"); localStorage.monophonic_graph_projects = JSON.stringify(saves); }""")
    write("monophonic/BOT.mono", json.dumps(changed))
    load.click()
    answer("Discard them", True)
    answer("This browser has another version", True)
    banner('Loaded "BOT" from Robot.')
    assert not item("IDLE")

    page.click("#saveProjectBtn")
    banner("Saved in Robot, with 2 Java files.")
    assert read(f"{JAVA}/bot/mechanisms/Wrist.java") and read(f"{JAVA}/bot/mechanisms/Arm.java") is None, "Arm.java stays"


def remembered():
    """A reload opens the same folder, and what is known of its files."""
    open_folder()
    save_new()
    reload_page()
    wait_until(lambda: "As you last opened or saved it here" in robot().inner_text(), "the folder is not open after a reload")
    page.click("#saveProjectBtn")
    banner("Saved in Robot")
    press("Close folder")
    page.click("#saveProjectBtn")
    banner("Project saved.")
    reload_page()
    assert "Open robot project" in robot().inner_text()
    assert read("monophonic/BOT.mono"), "closing the folder deleted a file"


def not_supported():
    """Firefox and Safari cannot open a folder, and say so."""
    start()
    page.evaluate("() => { delete window.showDirectoryPicker; }")
    if BROWSER == "chromium":
        page.add_init_script("delete window.showDirectoryPicker")
        reload_page()
    tab("saves")
    assert "Chrome and Edge" in robot().inner_text() and not robot().locator("button").count()
    save_as("BOT")
    banner("Project saved.")


run([("not supported", not_supported)] if BROWSER == "firefox" else [
    ("save into folder", save_into_folder),
    ("not a robot project", not_a_robot_project),
    ("kept out", kept_out),
    ("changed outside", changed_outside),
    ("missing for Java", missing_for_java),
    ("left out", left_out),
    ("load from folder", load_from_folder),
    ("remembered", remembered),
    ("not supported", not_supported),
])
