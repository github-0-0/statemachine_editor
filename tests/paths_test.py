"""Browser test: the Paths tab, with the paths of a robot project and the points of a swerve drive. Each check starts on a new page.

Run from the project root: python3 tests/paths_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
Only Chromium can open a folder, so Firefox checks only the points and the fields.
"""
import json
import pathlib
import sys

sys.dont_write_bytecode = True
from pages import *
from robot_folder import MARK, answer, delete, press_in_folder, read, stand_in_for_dialog, write

PATHS = "src/main/deploy/pathplanner/paths"
SCORE = (pathlib.Path(__file__).parent / "Score.path").read_text(encoding="utf-8")
FIELD = "#field"
handle = lambda key: page.locator(f"{FIELD} [data-handle='{key}'] .hit")
setting = lambda label: page.get_by_label(label, exact=True)
saved_path = lambda name="Score": json.loads(read(f"{PATHS}/{name}.path") or "null")
SEASONS = ["Rebuilt (2026)", "Reefscape (2025)", "Crescendo (2024)", "Charged Up (2023)"]
row = lambda name: page.locator("#pathsList .hw-list-item", has_text=name)


def add_drive():
    tab("subsystems")
    page.select_option("#subsystemTypeSelect", label="Swerve drive")
    page.click("#addSubsystemBtn")


def substates():
    return item("DRIVETRAIN")["substates"]


def open_paths(files):
    start()
    add_drive()
    write(MARK, "{}")
    for name, text in files.items():
        write(f"{PATHS}/{name}.path", text)
    tab("saves")
    stand_in_for_dialog()
    press_in_folder("Open robot project")
    banner("Opened Robot.")
    tab("paths")


def save_with_paths(name="BOT"):
    page.fill("#projectName", name)
    page.click("#saveProjectBtn")
    answer(f'Add "{name}"', True)


def enter(field, text):
    field.fill(text)
    field.press("Enter")


def points():
    """A point is dragged and turned on the field. Each drag is one step for undo, and Escape cancels it."""
    start()
    tab("paths")
    assert "Add a swerve drive" in page.inner_text("#pathsList")
    add_drive()
    tab("paths")
    enter(setting("New point name"), "reef")
    assert substates()[1]["name"] == "POINT REEF" and setting("New point name").input_value() == "", substates()
    page.click("#undoBtn")
    page.click("text=+ Add point")
    assert substates()[1]["name"] == "POINT 1", substates()
    point = lambda: {key: substates()[1]["params"][key] for key in ("x", "y", "heading")}
    assert point() == {"x": 2, "y": 4, "heading": 0}, point()
    drag(handle("point"), 100, -50)
    moved = point()
    assert 3 < moved["x"] < 5 and 4.3 < moved["y"] < 6 and moved["heading"] == 0, moved
    drag(handle("point heading"), -60, -200)
    assert 90 < point()["heading"] < 130, point()
    assert float(page.locator("#pathSettings [data-param=heading] input").input_value()) == point()["heading"]

    box = handle("point").bounding_box()
    page.mouse.move(box["x"] + 10, box["y"] + 10)
    page.mouse.down()
    page.mouse.move(box["x"] + 200, box["y"] + 100, steps=4)
    page.keyboard.press("Escape")
    page.mouse.up()
    assert point()["x"] == moved["x"], "Escape does not cancel the drag"
    page.click("#undoBtn")
    page.click("#undoBtn")
    assert point() == {"x": 2, "y": 4, "heading": 0}, point()

    tab("subsystems")
    page.click("[aria-label='Show POINT 1 on the field']")
    assert page.is_visible(FIELD)


def offset_points():
    """Ticked points are moved and turned together, as one step for undo. The others stay."""
    start()
    add_drive()
    tab("paths")
    page.click("text=+ Add all 10")
    places = lambda: {point["name"]: tuple(point["params"][key] for key in ("x", "y", "heading")) for point in substates()[1:]}
    before = places()
    chosen = page.locator("#pathSettings h3").all_inner_texts()
    page.get_by_label("Tick POINT OUTPOST", exact=True).check()
    page.get_by_label("Tick POINT FUEL LEFT", exact=True).check()
    assert page.locator("#pathSettings h3").all_inner_texts()[1:] == chosen, "ticking a point opens it"
    assert page.locator(f"{FIELD} .field-robot.offset").count() == 2
    page.click("text=Apply offset")
    banner("Enter how far")
    enter(setting("Offset Forward (m)"), "-0.1")
    setting("Offset Turn (deg)").fill("180")
    assert places() == before, "it moves them too early"
    page.click("text=Apply offset")  # without leaving the field first
    banner("Offset 2 points.")
    after = places()
    assert after["POINT OUTPOST"] == (0.55, 0.67, 0), after
    assert after["POINT FUEL LEFT"] == (round(before["POINT FUEL LEFT"][0] - 0.1, 3), before["POINT FUEL LEFT"][1], 180), after
    assert {name for name in after if after[name] != before[name]} == {"POINT OUTPOST", "POINT FUEL LEFT"}, after
    assert setting("Offset Forward (m)").input_value() == "0"
    page.click("#undoBtn")
    assert places() == before, places()

    page.get_by_label("Tick all points", exact=True).check()
    page.get_by_label("Offset direction", exact=True).select_option("field")
    enter(setting("Offset Y (m)"), "0.02")
    page.click("text=Apply offset")
    banner("Offset 10 points.")
    after = places()
    assert all(after[name] == (x, round(y + 0.02, 3), heading) for name, (x, y, heading) in before.items()), after
    page.click("text=Untick all")
    assert not page.locator("text=Apply offset").count() and not page.locator(f"{FIELD} .field-robot.offset").count()


def drive_aligned():
    """The trigger Drive aligned offers the points of the drive. Without one, or after its point is deleted, that is a problem."""
    robot = json.loads(project(("AT REEF", "trigger", 100, 100)))
    robot["items"][0].update(source="template", templateId="vision_aligned", params={"sensorId": "", "maxDistM": 3, "yawTolDeg": 2})  # its old name
    start(json.dumps(robot))
    add_drive()
    tab("paths")
    enter(setting("New point name"), "reef")
    tab("fsm")
    node("AT REEF").click()
    point = page.locator("#inspectorContent [data-key=pointId] select")
    assert point.locator("option").all_inner_texts() == ["Choose…", "POINT REEF"], point.locator("option").all_inner_texts()
    assert "AT REEF: choose a point" in page.text_content("#problemsList")
    point.select_option("POINT REEF")
    assert "AT REEF" not in page.text_content("#problemsList").replace("AT REEF is not connected", ""), page.text_content("#problemsList")
    tab("paths")
    page.get_by_role("button", name="Delete point POINT REEF").click()
    assert "AT REEF uses a deleted point" in page.text_content("#problemsList"), page.text_content("#problemsList")


def edit_path():
    """A path is changed on the field and in the fields, and saved into PathPlanner's file with everything else in it."""
    open_paths({"Score": SCORE})
    before = json.loads(SCORE)
    drag(handle("waypoint 1"), 50, 0)
    enter(setting("Waypoint 2 X (m)"), "5")
    enter(setting("Waypoint 2 Direction of travel (deg)"), "180")
    page.click("text=+ Add heading")
    enter(setting("Heading 1 Robot heading (deg)"), "45")
    drag(handle("heading goalEndState"), 0, 150)
    assert badge_of_path("Score") and badge(), row("Score").inner_text()
    assert saved_path() == before, "it was saved too early"
    save_with_paths()
    banner("Saved 1 path.")
    after = saved_path()
    assert after["waypoints"][1]["anchor"]["x"] == 5 and after["waypoints"][1]["nextControl"]["x"] < 5, after["waypoints"]
    assert after["rotationTargets"] == [{"waypointRelativePos": 1.5, "rotationDegrees": 45}], after["rotationTargets"]
    assert -100 < after["goalEndState"]["rotation"] < -30, after["goalEndState"]
    for key in ("eventMarkers", "pointTowardsZones", "globalConstraints", "version", "idealStartingState"):
        assert after[key] == before[key], key
    wait_until(lambda: not badge(), "it still counts as unsaved")

    for _ in range(6):  # as many as there were edits
        page.click("#undoBtn")
    wait_until(badge, "undoing after saving is not a change")
    page.click("#saveProjectBtn")
    wait_until(lambda: read(f"{PATHS}/Score.path") == SCORE, "undo does not bring the file back")


def waypoints():
    """Waypoints are added by a double-click and in the middle, and deleted."""
    open_paths({"Score": SCORE})
    count = lambda: page.locator(f"{FIELD} .anchor").count()
    page.locator(FIELD).dblclick(position={"x": 300, "y": 60})
    assert count() == 4 and page.locator("#pathSettings [aria-expanded=true]").inner_text().upper() == "END"
    page.locator("#pathSettings button", has_text="Start").click()
    page.click("text=+ Insert after")
    assert count() == 5
    page.click("[aria-label='Delete Waypoint 2']")
    page.click("#undoBtn")
    page.click("#undoBtn")
    assert count() == 4
    page.click("#undoBtn")
    assert count() == 3 and not badge_of_path("Score")


def badge_of_path(name):
    return "unsaved" in row(name).inner_text().lower()


def choose_path():
    """Each path gets a substate by itself, and a substate chooses among the paths of the robot project."""
    open_paths({"Score": SCORE, "Broken": "{"})
    names = lambda: [substate["name"] for substate in substates()]
    assert names() == ["DRIVE", "PATH SCORE"], names()
    assert "⚠ UNREADABLE" in row("Broken").inner_text().upper()
    enter(setting("New path name"), "score")
    banner('"score" already exists.')
    enter(setting("New path name"), "Left to Reef")
    with_path = ["DRIVE", "PATH SCORE", "PATH LEFT TO REEF"]
    assert names() == with_path and substates()[2]["params"]["pathName"] == "Left to Reef", substates()
    page.click("#undoBtn")
    assert names() == ["DRIVE", "PATH SCORE"] and not row("Left to Reef").count(), "one undo takes back the path and its substate"
    page.click("#redoBtn")
    assert names() == with_path, names()
    page.click("text=+ Substate of DRIVETRAIN")
    assert names() == [*with_path, "PATH LEFT TO REEF 2"], names()
    page.click("#undoBtn")
    row("Left to Reef").click()
    page.click("text=DRIVETRAIN: PATH LEFT TO REEF")
    choice = page.locator("#subsystemPane [data-param=pathName] select").last  # after that of PATH SCORE
    assert choice.locator("option").all_text_contents() == ["Choose…", "Broken", "Left to Reef", "Score"]
    choice.select_option(label="Score")
    page.click("[aria-label='Show PATH LEFT TO REEF on the field']")
    assert row("Score").evaluate("el => el.classList.contains('active')")
    save_with_paths()
    banner("Saved 1 path.")
    assert len(saved_path("Left to Reef")["waypoints"]) == 2

    # A deleted substate does not come back, and a path that another program adds gets one.
    page.evaluate("""async () => {
        const store = await import('./src/core/store.ts');
        const { id, substates } = store.list('subsystem')[0];
        store.update(id, { substates: substates.filter(({ name }) => name !== 'PATH SCORE') });
    }""")
    write(f"{PATHS}/Pickup.path", SCORE)
    page.evaluate("dispatchEvent(new Event('focus'))")
    wait_until(lambda: names() == ["DRIVE", "PATH LEFT TO REEF", "PATH PICKUP"], "the substates do not follow the paths in the folder")

    # Another program deletes the path that the substate follows.
    delete(f"{PATHS}/Score.path")
    page.evaluate("dispatchEvent(new Event('focus'))")
    wait_until(lambda: 'the path "Score" of PATH LEFT TO REEF is not in the robot project' in page.text_content("#problemsList"), "a missing path is no problem")


def delete_paths():
    """A path and a point are deleted in the list. The file goes when the project is saved, and undo brings it back."""
    open_paths({"Score": SCORE, "Pickup": SCORE, "Broken": "{"})
    assert "cannot follow paths yet" in page.inner_text("#pathsWarning")
    names = lambda: [substate["name"] for substate in substates()]
    enter(setting("New point name"), "reef")
    page.click("[aria-label='Delete point POINT REEF']")
    assert names() == ["DRIVE", "PATH PICKUP", "PATH SCORE"], names()
    page.click("#undoBtn")
    assert "POINT REEF" in names(), names()

    assert not page.locator("[aria-label='Delete path Broken']").count(), "undo could not bring it back"
    page.click("[aria-label='Delete path Score']")
    banner("Its file is deleted when you save.")
    assert not row("Score").count() and "PATH SCORE" not in names(), names()
    assert saved_path(), "the file is deleted before saving"
    page.click("#undoBtn")
    assert row("Score").count() and "PATH SCORE" in names(), names()
    page.click("#redoBtn")
    save_with_paths()
    wait_until(lambda: saved_path() is None, "the file is still there")
    assert saved_path("Pickup")
    page.click("#undoBtn")
    page.click("#saveProjectBtn")
    wait_until(lambda: saved_path() == json.loads(SCORE), "undo does not bring the file back")


def picture(width, height):
    """An empty picture of this size, made by the browser."""
    encoded = page.evaluate("""async ([width, height]) => {
        const canvas = new OffscreenCanvas(width, height);
        canvas.getContext("2d").fillRect(0, 0, 10, 10);
        return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())];
    }""", [width, height])
    return bytes(encoded)


def own_field():
    """A picture becomes a field of its own size. It stays after a reload, and the project keeps its size but not the picture."""
    start()
    add_drive()
    tab("paths")
    page.click("text=+ Add point")
    in_project = lambda: {key: value for key, value in (item("DRIVETRAIN")["swerve"].get("field") or {}).items() if key != "id"}
    chosen = lambda: page.locator("#fieldChoice [data-key=field] select").evaluate("el => el.selectedOptions[0].label")
    view = lambda: page.locator(FIELD).get_attribute("viewBox")
    choose_picture = lambda name, content: page.set_input_files("#fieldPicture", files=[{"name": name, "mimeType": "image/png", "buffer": content}])
    usual = view()

    choose_picture("broken.png", b"no picture")
    banner('"broken.png" is not a picture')
    assert view() == usual and chosen() == "Rebuilt (2026)"
    choose_picture("Shop_100.png", picture(800, 400))
    banner('Added "Shop", with the scale in its file name.')
    assert chosen() == "Shop" and view() == "0 0 800 400", view()
    choose_picture("Gym.png", picture(1000, 500))
    banner('Added "Gym". Now enter how long the field is.')
    enter(setting("Field length (m)"), "9")
    enter(setting("Room around it (m)"), "0.5")
    wait_until(lambda: view() == "-50 -50 1000 500", view())
    assert "4 m wide" in page.inner_text("#fieldChoice").lower(), page.inner_text("#fieldChoice")
    enter(setting("Room around it (m)"), "40")
    banner("nothing is left of the field")
    assert view() == "-50 -50 1000 500"
    field, point = page.locator(FIELD).bounding_box(), handle("point").bounding_box()
    drag(handle("point"), field["x"] + field["width"] + 40 - point["x"], 0)  # Firefox drops moves outside the window
    x = substates()[1]["params"]["x"]
    assert x == 9, f"a point can be dragged off the field, to {x}"
    page.click("#undoBtn")
    assert in_project() == {"name": "Gym", "length": 9, "width": 4}, in_project()
    assert substates()[1]["params"]["x"] == 2, "choosing a field moves a point"

    # Undo takes the size in the project back, but not the one of the picture, so the tab offers it again.
    page.click("#undoBtn")
    wait_until(lambda: in_project()["width"] == 4.5, "undo does not take the size back")
    page.click("text=Use its size here")
    assert in_project()["width"] == 4 and not page.locator("text=Use its size here").count(), in_project()

    save_as("robot")
    reload_page()
    tab("paths")
    wait_until(lambda: chosen() == "Gym" and view() == "-50 -50 1000 500", "the field is gone after a reload")
    page.click("text=Remove field")
    answer('Remove the field "Gym"', True)
    wait_until(lambda: chosen() == "Rebuilt (2026)" and view() == usual, "the usual field does not come back")
    assert page.locator("#fieldChoice [data-key=field] option").all_text_contents() == [*SEASONS, "Shop"]


def default_points():
    """The default points are those of the chosen season. They are added one by one or all at once, without those that are there."""
    start()
    tab("paths")
    assert "DEFAULT POINTS" not in page.inner_text("#pathsList"), "there is no drive that could go to them"
    add_drive()
    tab("paths")
    names = lambda: [substate["name"] for substate in substates()[1:]]
    chosen = lambda: page.locator("#fieldChoice [data-key=field] select").evaluate("el => el.selectedOptions[0].label")
    page.get_by_label("Default point", exact=True).select_option("OUTPOST")
    page.get_by_role("button", name="+ Add", exact=True).click()
    outpost = substates()[1]
    assert outpost["name"] == "POINT OUTPOST" and outpost["params"]["x"] == 0.45 and outpost["params"]["heading"] == 180, outpost
    assert "OUTPOST" not in page.get_by_label("Default point", exact=True).locator("option").all_text_contents()
    page.click("text=+ Add all 9")
    assert len(names()) == 10 and names().count("POINT OUTPOST") == 1, names()
    assert "All default points" in page.inner_text("#pathsList")
    page.click("#undoBtn")
    assert names() == ["POINT OUTPOST"], names()

    page.locator("#fieldChoice [data-key=field] select").select_option(label="Reefscape (2025)")
    x, y, width, height = map(float, page.locator(FIELD).get_attribute("viewBox").split())
    assert (x, y, round(width), round(height)) == (0, 0, 1755, 805), (x, y, width, height)
    assert item("DRIVETRAIN")["swerve"]["field"] == {"season": 2025}
    page.click("#undoBtn")
    assert chosen() == "Rebuilt (2026)" and "field" not in item("DRIVETRAIN")["swerve"], "undo does not bring the field back"
    page.click("#redoBtn")
    assert chosen() == "Reefscape (2025)", chosen()
    page.click("text=+ Add all 28")
    assert "POINT REEF A" in names() and "POINT HUB" not in names() and "POINT OUTPOST" in names(), names()
    save_as("robot")
    reload_page()
    tab("paths")
    assert chosen() == "Reefscape (2025)", "the field is gone after a reload"

    # The project comes from another browser, which has the picture of its field.
    page.evaluate("""async () => {
        const store = await import('./src/core/store.ts');
        const { id, swerve } = store.list('subsystem')[0];
        store.update(id, { swerve: { ...swerve, field: { id: 'other', name: 'Shop', length: 12, width: 6 } } });
    }""")
    wait_until(lambda: chosen() == "Shop (no picture here)", "the field of the project is not named")
    assert page.locator(FIELD).get_attribute("viewBox") == "0 0 1200 600"
    assert "DEFAULT POINTS" not in page.inner_text("#pathsList")


def background():
    """The field is dark in dark mode, unless another background is chosen. The choice stays after a reload."""
    start()
    tab("paths")
    is_dark = lambda: page.locator(FIELD).evaluate("el => parseInt(getComputedStyle(el).backgroundColor.slice(4)) < 100")
    is_lightened = lambda: page.locator(f"{FIELD} image").evaluate("el => getComputedStyle(el).filter !== 'none'")
    choice = page.locator("#fieldChoice [data-key=background] select")
    for theme, chosen, expected in [("light", "", False), ("dark", "", True), ("dark", "light", False), ("light", "dark", True)]:
        page.evaluate("theme => { document.documentElement.dataset.theme = theme; }", theme)
        choice.select_option(chosen)
        assert is_dark() == is_lightened() == expected, f"{chosen or 'the theme'} in {theme} mode"
    reload_page()
    tab("paths")
    assert choice.input_value() == "dark" and is_dark()


def changed_in_path_planner():
    """What PathPlanner saved meanwhile is replaced only after a yes, and shown at once if there are no changes here."""
    open_paths({"Score": SCORE})
    write(f"{PATHS}/Score.path", SCORE.replace("122.06194368281355", "10.0"))
    page.evaluate("dispatchEvent(new Event('focus'))")
    page.locator("#pathSettings button", has_text="End").click()
    wait_until(lambda: setting("End Robot heading (deg)").input_value() == "10", "the newer file is not shown")
    enter(setting("End Robot heading (deg)"), "20")
    write(f"{PATHS}/Score.path", SCORE.replace("122.06194368281355", "30.0"))
    save_with_paths()
    answer("changed outside this editor: Score", False)
    banner("The paths are not saved.")
    assert saved_path()["goalEndState"]["rotation"] == 30 and badge()
    page.click("#saveProjectBtn")
    answer("changed outside this editor: Score", True)
    banner("Saved 1 path.")
    assert saved_path()["goalEndState"]["rotation"] == 20
    enter(setting("End Robot heading (deg)"), "25")
    tab("saves")
    press_in_folder("Close folder")
    answer("changes that are not saved: Score", True)
    tab("paths")
    assert "Go to Saves & Export" in page.locator("#pathsList").inner_html().replace("&amp;", "&"), page.inner_text("#pathsList")
    assert not page.locator(f"{FIELD} .anchor").count()


run([("points", points), ("drive aligned", drive_aligned), ("own field", own_field), ("background", background), ("default points", default_points), ("offset points", offset_points)] if BROWSER == "firefox" else [
    ("points", points),
    ("drive aligned", drive_aligned),
    ("own field", own_field),
    ("background", background),
    ("default points", default_points),
    ("offset points", offset_points),
    ("edit path", edit_path),
    ("waypoints", waypoints),
    ("choose path", choose_path),
    ("delete paths", delete_paths),
    ("changed in PathPlanner", changed_in_path_planner),
])
