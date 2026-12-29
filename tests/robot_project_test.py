"""Browser test: saving into the folder of a robot project. Each check starts on a new page.

Run from the project root: python3 tests/robot_project_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
Only Chromium can write into a folder. A folder in the browser's own storage stands for the one that a person would choose.
"""
import io
import json
import struct
import sys
import zipfile

sys.dont_write_bytecode = True
from pages import *
from robot_folder import MARK, answer, press_in_folder as press, read, robot, stand_in_for_dialog, write

JAVA = "src/main/java/org/redtierobotics/generated"
HOLD = {"id": "aHold", "name": "HOLD", "source": "template", "templateId": "talonfx.voltage",
        "params": {"output": 0, "setpoint": 0, "enableFOC": True, "feedforward": 0}}
ROBOT = json.dumps({"format": "monophonic-project", "version": 6, "nodes": [], "arrows": [], "notBlocks": [], "items": [
    {"id": "main", "kind": "machine", "name": "MAIN"},
    {"id": "motor", "kind": "motor", "name": "ARM", "model": "X60", "color": "blue", "port": 1},
    {"id": "arm", "kind": "subsystem", "name": "ARM", "motorId": "motor",
     "simulation": {"mechanism": "roller", "params": {"momentOfInertia": 1}}}]})
def template_params(name):
    """The params that a new trigger of this template has."""
    start()
    return page.evaluate("""async (name) => {
        const { TRIGGER_TEMPLATES, defaultParams } = await import('./src/core/registry.ts');
        return defaultParams(TRIGGER_TEMPLATES[name]);
    }""", name)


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
    """Vision does not stop the Java. What is left out is listed."""
    state = lambda id, **fields: {"id": id, "kind": "state", "machineId": "main", "name": id.upper(), "assignments": {}, **fields}
    camera = {"id": "camera", "kind": "sensor", "name": "CAMERA", "deviceType": "VISION", "port": 0, "canBus": ""}
    aligned = {"id": "aligned", "kind": "trigger", "machineId": "main", "name": "ALIGNED", "source": "template",
               "templateId": "vision_aligned", "params": {**template_params("vision_aligned"), "sensorId": "camera"}}
    substates = [{"id": "stop", "name": "STOP", "source": "template", "templateId": "talonfx.neutral", "params": {}}]
    robot_with_vision = json.loads(ROBOT)
    robot_with_vision["items"][2]["substates"] = substates
    robot_with_vision["items"] += [camera, state("default", isDefault=True, assignments={"arm": "stop"}), state("score"), aligned]
    ids = ["default", "aligned", "score"]
    robot_with_vision["nodes"] = [{"id": f"n-{id}", "itemId": id, "position": [100 + 300 * i, 100], "notSide": None} for i, id in enumerate(ids)]
    robot_with_vision["arrows"] = [{"id": f"{a}-{b}", "startNodeId": f"n-{a}", "endNodeId": f"n-{b}", "waypoints": []} for a, b in zip(ids, ids[1:])]
    open_folder(json.dumps(robot_with_vision))
    save_as("BOT")
    answer('Add "BOT"', True)
    banner("Saved in Robot, with 2 Java files. 1 thing was left out")
    listed = page.locator("#javaFindings")
    assert "LEFT OUT" in listed.inner_text().upper() and "vision cannot be exported yet" in listed.inner_text(), listed.inner_text()
    assert "// - ALIGNED: vision cannot be exported yet" in read(f"{JAVA}/bot/Bot.java")
    with page.expect_download():
        page.click("#exportJavaBtn")
    banner("Exported Bot.zip with 2 Java files. 1 thing was left out")
    listed.get_by_role("button", name="ALIGNED").click()
    assert page.inner_text("#inspectorContent h3") == "ALIGNED", "the line does not lead to the trigger"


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


def robot_zip(offset=0, pivot=(0, 0, 0)):
    """A robot as FRCShaper exports it, called Bot, with one moving part. `offset` makes another version of it, and
    `pivot` is its zeroedPosition."""
    def glb(name):
        contents = json.dumps({"asset": {"version": "2.0"}, "scenes": [{"nodes": [0]}], "nodes": [{"name": name, "translation": [offset, 0, 0]}]}).encode()
        contents += b" " * (-len(contents) % 4)
        return struct.pack("<5I", 0x46546C67, 2, 20 + len(contents), len(contents), 0x4E4F534A) + contents
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w") as folder:
        folder.writestr("Robot_Bot/config.json", json.dumps({"name": "Bot", "components": [{"zeroedPosition": pivot}]}))
        folder.writestr("Robot_Bot/model.glb", glb("Frame"))
        folder.writestr("Robot_Bot/model_0.glb", glb("Arm"))
    return packed.getvalue()


def load_robot(content):
    tab("preview3d")
    page.set_input_files("#robotModelFiles", files=[{"name": "Robot_Bot.zip", "mimeType": "application/zip", "buffer": content}])
    banner('Loaded "Bot"')
    tab("saves")


def robot_in_assets():
    """The 3D robot goes into the assets folder, and comes back from there in another browser."""
    config, note = "assets/Robot_Bot/config.json", "monophonic/BOT.robot.json"
    open_folder()
    load_robot(robot_zip())
    save_as("BOT")
    answer('Add "BOT"', True)
    banner("Saved in Robot, with 2 Java files. The 3D robot is in assets/Robot_Bot.")
    assert json.loads(read(config))["name"] == "Bot" and "Bot" in read(note) and not badge()
    page.click("#saveProjectBtn")
    page.wait_for_function("() => document.getElementById('statusBannerText').textContent === 'Saved in Robot, with 2 Java files.'")

    # Without the copies in this browser, as in another one.
    page.evaluate("""async () => { localStorage.clear(); sessionStorage.clear();
        for (const name of ["monophonic_robot_model", "monophonic_robot_project"]) indexedDB.deleteDatabase(name); }""")
    reload_page()
    stand_in_for_dialog()
    press("Open robot project")
    banner("Opened Robot.")
    load = page.get_by_role("button", name="Load BOT from the robot project")
    load.click()
    banner('Loaded "BOT" from Robot.')
    robot_name = page.locator("#robotModelName")
    tab("preview3d")
    wait_until(lambda: robot_name.inner_text() == "Bot", "the robot did not come back")
    tab("saves")
    wait_until(lambda: "As you last opened" in robot().inner_text() and not badge(), "it counts as changed")

    # Another version in the folder is replaced only after a yes.
    write(config, read(config).replace("0, 0, 0", "0, 0, 1"))
    page.evaluate("dispatchEvent(new Event('focus'))")
    wait_until(lambda: "Changed outside this browser" in robot().inner_text(), "the card does not say that the robot changed")
    page.click("#saveProjectBtn")
    page.wait_for_selector("#confirmDialogue[open]")
    if "3D robot" not in question():
        answer(".java", True)  # they are not known after opening the project
    answer("The 3D robot in Robot/assets/Robot_Bot is not the one", False)
    banner("The 3D robot there stays as it is.")
    assert "0, 0, 1" in read(config)

    tab("preview3d")
    page.click("#removeRobotBtn")
    wait_until(lambda: "None" in robot_name.inner_text(), "the robot was not removed")
    tab("saves")
    page.click("#saveProjectBtn")
    wait_until(lambda: read(note) is None, "the project still has the robot in the folder")
    assert read(config), "the files that AdvantageScope uses were deleted"


def poses():
    """The Java says where the part of a subsystem is, also right after a reload. What it cannot say leads to the setting."""
    substate = {"id": "up", "name": "UP", "source": "template", "templateId": "talonfx.neutral", "params": {}}
    arm = json.loads(ROBOT)
    arm["items"][2] |= {"substates": [substate], "unitBasis": "deg"}
    arm["items"].append({"id": "default", "kind": "state", "machineId": "main", "name": "DEFAULT", "isDefault": True, "assignments": {"arm": "up"}})
    open_folder(json.dumps(arm))
    load_robot(robot_zip())
    tab("preview3d")
    page.locator("#previewSetup [data-key=arm] [data-key=part] select").select_option("Part 0")
    tab("saves")
    save_as("BOT")
    answer('Add "BOT"', True)
    banner("1 thing was left out")
    assert "visualize" not in read(f"{JAVA}/bot/Bot.java")
    page.locator("#javaFindings").get_by_role("button", name="does not say where its part turns").click()
    assert page.evaluate("document.activeElement.closest('[data-key=part]') !== null"), "the line does not lead to the part"

    load_robot(robot_zip(pivot=[0, 0, -0.5]))
    page.click("#saveProjectBtn")
    wait_until(lambda: "arm.visualize(" in read(f"{JAVA}/bot/Bot.java"), "the Java does not have the pose")
    java = read(f"{JAVA}/bot/Bot.java")
    assert "TalonFxSubsystem.logComponents(arm);" in java and "new Joint.Part(new Translation3d(0, 0, 0.5), 1)" in java, java
    reload_page()
    tab("saves")
    page.click("#saveProjectBtn")
    banner("Saved in Robot, with 2 Java files.")
    assert read(f"{JAVA}/bot/Bot.java") == java, "without a preview, the robot model is not read"
    assert "Everything" not in page.inner_text("#javaFindings") and "LEFT OUT" not in page.inner_text("#javaFindings").upper()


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
    ("robot in assets", robot_in_assets),
    ("poses", poses),
    ("remembered", remembered),
    ("not supported", not_supported),
])
