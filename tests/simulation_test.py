"""Browser test: the Simulation tab, mostly with the robot on the 2023 field. Each check starts on a new page.

Run from the project root: python3 tests/simulation_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
"""
import json
import sys

sys.dont_write_bytecode = True
from glb import make_glb
from pages import *

report = lambda: page.evaluate("async () => (await import('./src/simulation/session.ts')).currentSession()?.report ?? null")
state = lambda: (report() or {"state": None})["state"]
camera = lambda: page.evaluate("async () => (await import('./src/views/preview-view.ts')).previewCamera().position.toArray()")
readings = lambda: page.inner_text(".simulation-readings")
press = lambda name: page.click(f"#simulationSide button:text-is('{name}')")
setting = lambda label: page.locator("#simulationSide").get_by_label(label, exact=True)


# The name of a select field contains its options, so this one may only be a part of it.
set_to = lambda label, option: page.locator("#simulationSide").get_by_label(label).select_option(label=option)


def type_in(label, value):
    setting(label).fill(str(value))
    setting(label).press("Tab")


def open_robot():
    """A robot with a swerve drive D, an elevator E, a roller INTAKE and a sensor."""
    start()
    tab("subsystems")
    page.select_option("#subsystemTypeSelect", label="Swerve drive")
    page.click("#addSubsystemBtn")
    page.evaluate("""async () => {
        const store = await import('./src/core/store.ts');
        const [drive] = store.list('subsystem');
        store.edit(drive.id, ({ swerve }) => ({ name: 'D', swerve: { ...swerve, params: { ...swerve.params, coupleRatio: 3.5714286,
            driveGearRatio: 6.75, steerGearRatio: 21.4285714, speedAt12Volts: 4.6 } } }));
        const motorId = store.add('motor', { name: 'LIFT', port: 20, canBus: 'CV', model: 'X60', color: 'blue',
            config: { 'Feedback.SensorToMechanismRatio': 5 } }).id;
        store.add('subsystem', { name: 'E', unitBasis: 'rot', motorId, followers: [], substates: [], simulation: { mechanism: 'elevator', params: { sprocketRadius: 1, carriageMass: 10, minHeight: 0, maxHeight: 60 } } });
        const rollerId = store.add('motor', { name: 'ROLLER', port: 21, canBus: 'CV', model: 'X44', color: 'blue',
            config: { 'Feedback.SensorToMechanismRatio': 5 } }).id;
        store.add('subsystem', { name: 'INTAKE', unitBasis: 'rot', motorId: rollerId, followers: [], substates: [], simulation: { mechanism: 'roller', params: { momentOfInertia: 1.45 } } });
        store.add('sensor', { name: 'BEAM', deviceType: 'DIO_DIGITAL_INPUT', port: 3 });
    }""")
    tab("simulation")


def begin():
    press("Start")
    wait_until(state, "the simulation did not start")


def side():
    return page.inner_text("#simulationSide")


def start_at(x, y, heading):
    for label, value in (("Start X (m)", x), ("Start Y (m)", y), ("Start heading (°)", heading)):
        type_in(label, value)


def driving():
    """Without robot code, the keyboard drives the enabled robot. "Put back" and "Stop" bring everything back."""
    open_robot()
    assert "Press Start" in readings(), readings()
    begin()
    wait_until(lambda: "No robot code found" in readings(), "the readings do not say that there is no robot code")
    before = state()["pose"]
    page.keyboard.down("w")
    page.wait_for_timeout(300)
    assert abs(state()["pose"]["x"] - before["x"]) < 0.01, "the robot drives while it is disabled"
    press("Enable")
    page.keyboard.down("Shift")
    wait_until(lambda: state()["speed"] > 0.3, "the robot does not drive while Shift is down")
    page.wait_for_timeout(500)
    assert state()["speed"] < 2, f"Shift does not make it slow: {state()['speed']}"
    page.keyboard.up("Shift")
    wait_until(lambda: state()["pose"]["x"] > before["x"] + 0.8, "the robot does not drive")
    page.keyboard.up("w")
    assert state()["battery"]["lowest"] < 12, "the battery does not feel the motors"
    press("Put back")
    wait_until(lambda: abs(state()["pose"]["x"] - before["x"]) < 0.05, "the robot is not back at its start")
    press("Stop")
    assert state() is None and "Press Start" in readings()


def cameras():
    """A camera sees the AprilTags of the grid in front of it, and none after it turned around. One without a place is not simulated."""
    open_robot()
    page.evaluate("""async () => {
        const store = await import('./src/core/store.ts');
        const add = (name, up) => store.add('sensor', { name, deviceType: 'VISION', port: 0, camera: { cameraName: name.toLowerCase(), up } });
        add('FRONT', 24);
        add('LOST', 0);
    }""")
    wait_until(lambda: "LOST has no place on the robot" in page.inner_text("#simulationSide"), "the camera without a place is not listed")
    start_at(3, 4.9, 180)
    begin()
    wait_until(lambda: "FRONT sees AprilTag 5, 6" in readings(), "the camera does not see the grid")
    assert "LOST" not in readings() and "The robot code is" not in readings(), readings()
    press("Stop")
    start_at(3, 4.9, 90)
    begin()
    wait_until(lambda: "FRONT sees no AprilTag" in readings(), "the camera sees tags that are beside it")


def intake():
    """The rollers pull in the cube that the robot drives to, hold it, and push it out. Their sensor sees it."""
    open_robot()
    side = page.locator("#simulationSide")
    assert "BEAM sees a piece between the rollers of the intake." in side.inner_text(), side.inner_text()
    set_to("Sensor that sees the piece", "None")
    assert setting("BEAM (DIO 3) is on").count() == 1, "a sensor that is not at the intake has no switch"
    set_to("Sensor that sees the piece", "BEAM")
    start_at(6, 2.138, 0)  # in front of a cube, with the two upright rollers that an intake has at first
    begin()
    press("Enable")
    page.keyboard.down("7")
    page.keyboard.down("Shift")
    page.keyboard.down("w")
    wait_until(lambda: "There is a cube between the rollers" in readings(), "the rollers do not take the cube")
    for key in ("w", "Shift"):
        page.keyboard.up(key)
    wait_until(lambda: state()["speed"] < 0.05, "the robot does not stop")
    roller = next(mechanism for mechanism in state()["mechanisms"] if mechanism["travel"] is None)
    assert roller["current"] > 30, f"the motor does not feel the cube: {roller}"
    page.keyboard.up("7")
    page.keyboard.down("8")
    wait_until(lambda: "The intake is empty" in readings(), "the cube is not pushed out")
    press("Stop")
    set_to("Starts with", "A cone")
    begin()
    wait_until(lambda: "There is a cone between the rollers" in readings(), "the robot does not start with a cone")


def open_model():
    """The robot of open_robot with a 3D model: a frame, and a lift with a block and two rollers."""
    open_robot()
    page.evaluate("""async () => {
        const store = await import('./src/core/store.ts');
        const lift = store.list('subsystem').find(({ name }) => name === 'E');
        store.edit(lift.id, () => ({ visualization: { jointName: 'lift', offset: 0.5 } })); }""")
    tab("preview3d")
    shapes = [((0.8, 0.2, 0.8), (0, 0.1, 0)), ((0.2, 0.2, 0.2), (0.3, 0.4, 0.1)), (0.05, 0.4, (0.5, 0.4, 0)), (0.05, 0.4, (0.5, 0.55, 0))]
    nodes = [{"name": "Frame", "mesh": 0, "children": [1]}, {"name": "Carriage", "mesh": 1, "children": [2, 3]},
             {"name": "Lower", "mesh": 2}, {"name": "Upper", "mesh": 3}]
    joints = [{"name": "lift", "node": "Carriage", "motion": "linear", "axis": [0, 1, 0], "limits": [0, 1]}]
    page.set_input_files("#robotModelFiles", files=[
        {"name": "bot.glb", "mimeType": "model/gltf-binary", "buffer": make_glb(nodes, shapes)},
        {"name": "robot-model.json", "mimeType": "application/json",
         "buffer": json.dumps({"format": "monophonic-robot-model", "version": 1, "joints": joints}).encode()}])
    banner('Loaded "bot.glb"')
    tab("simulation")
    page.wait_for_timeout(300)


def place_on_screen(point):
    """Where this point of the model's carriage is in the window."""
    return page.evaluate("""async (point) => {
        const { loadedRobot, previewCamera } = await import('./src/views/preview-view.ts');
        const camera = previewCamera();
        const place = camera.position.clone().fromArray(point).applyMatrix4(loadedRobot().parts.get('lift').node.matrixWorld).project(camera);
        const { left, top, width, height } = document.querySelector('.preview-host canvas').getBoundingClientRect();
        return [left + ((place.x + 1) / 2) * width, top + ((1 - place.y) / 2) * height]; }""", point)


def rollers_of_the_intake():
    """A click on a roller of the 3D robot adds it and its twin. They are saved with the project and can be changed."""
    open_model()
    rollers = lambda: (page.evaluate("""async () =>
        (await import('./src/core/store.ts')).list('subsystem').find(({ name }) => name === 'INTAKE').intake ?? null""") or {}).get("rollers", [])
    pick = page.locator("#simulationSide [data-key='pick']")
    pick.click()
    page.keyboard.press("Escape")
    assert pick.inner_text() == "Add rollers from the 3D view", "Escape does not give up"
    pick.click()
    tab("hardware")
    tab("simulation")
    assert pick.inner_text() == "Add rollers from the 3D view", "another tab does not give up"

    pick.click()
    page.wait_for_timeout(300)
    page.mouse.click(*place_on_screen([0.3, 0.4, 0.1]))
    banner("This part is not round.")
    assert rollers() == []
    pick.click()
    page.wait_for_timeout(300)
    page.mouse.click(*place_on_screen([0.5, 0.55, 0]))
    wait_until(rollers, "the click adds nothing")
    assert len(rollers()) == 2, rollers()
    for roller, height in zip(rollers(), (0.55, 0.4)):  # the clicked one is the first. Y is to the left, which is -Z in the file
        assert roller["part"] == "lift", roller
        for value, wanted in zip([*roller["position"], roller["radius"], roller["width"], abs(roller["axis"][1])], (0.5, 0, height, 0.05, 0.4, 1)):
            assert abs(value - wanted) < 0.002, roller

    page.get_by_text("Roller 2: 100 mm thick, 400 mm wide, on lift").click()
    second = page.locator("#simulationSide [data-key='roller 1']")
    second.get_by_label("Z, up (m)").fill("0.35")
    second.get_by_label("Z, up (m)").press("Tab")
    second.get_by_label("Turns the other way").check()
    assert rollers()[1]["position"][2] == 0.35 and rollers()[1]["isReversed"] is True, rollers()
    page.click("#undoBtn")
    assert "isReversed" not in rollers()[1], "undo does not turn the roller back"
    assert '"part": "lift"' in json.dumps(json.loads(snapshot())), "the project does not have them"
    second.get_by_text("Remove").click()
    assert len(rollers()) == 1


def robot_with_a_model():
    """The robot of a 3D model has colliders, which can be shown, and its lift moves."""
    open_model()
    setting("Show colliders").check()
    begin()
    wait_until(lambda: report()["edges"], "there are no colliders to show")
    count = len(report()["edges"])
    setting("Show colliders").uncheck()
    wait_until(lambda: report()["edges"] is None, "the colliders do not go away")
    assert count > 1000, f"only {count} numbers for the colliders"
    assert "E 0.00 m" in readings(), readings()


def match():
    """A match has a clock and a score, and the human players have a number of pieces."""
    open_robot()
    board = page.locator(".simulation-board")
    assert not board.is_visible(), "there is a score before the simulation"
    begin()
    wait_until(board.is_visible, "there is no score")
    assert "Practice" in board.inner_text(), board.inner_text()
    wait_until(lambda: "The human players have 21 cones and 18 cubes" in readings(), readings())
    page.locator("button[data-station*=chute]:text-is('Cone')").click()
    wait_until(lambda: "20 cones and 18 cubes" in readings(), "the human player gives no cone")
    press("Put back")
    wait_until(lambda: "21 cones" in readings(), "the cone is not back")
    page.keyboard.press("h")
    wait_until(lambda: "20 cones" in readings(), "the key gives no cone")

    press("Start match")
    wait_until(lambda: "0:15" in board.inner_text() or "0:14" in board.inner_text(), "the clock does not start")
    assert "Autonomous" in board.inner_text() and "21 cones" in readings(), board.inner_text()
    assert page.locator("#simulationSide button:text-is('Enable')").is_disabled(), "the match does not enable the robot itself"
    press("Put back")
    wait_until(lambda: "Practice" in board.inner_text(), "the match does not end")
    set_to("Alliance", "Red")
    wait_until(lambda: state()["pose"]["x"] > 10, "the red robot does not start on its side")

    press("Stop")
    page.evaluate("""async () => {
        const find = (name) => [...document.querySelectorAll('#simulationSide button')].find(({ textContent }) => textContent === name);
        find('Start').click();
        while (!find('Start match')) await new Promise((next) => setTimeout(next));
        find('Start match').click(); }""")
    assert report() is None, "this was not before the field is loaded"
    wait_until(lambda: board.is_visible() and "Autonomous" in board.inner_text(), "the match does not wait until the field is loaded")


def state_machines():
    """Without robot code, the editor runs the state machines of the project, if the user wants that."""
    open_robot()
    begin()
    wait_until(lambda: "The state machines start when the robot is enabled" in readings(), "the readings do not say when they start")
    press("Enable")
    wait_until(lambda: "MAIN: DEFAULT for 0." in readings(), "the state machine does not run")
    assert "The project has changed" not in side(), side()
    page.evaluate("""async () => {
        const store = await import('./src/core/store.ts');
        store.add('state', { machineId: store.list('machine')[0].id, name: 'NEW' });
    }""")
    wait_until(lambda: "The project has changed since the start" in side(), "nothing says that the simulation runs the old project")
    press("Stop")
    set_to("Without robot code", "Only drive with the gamepad")
    begin()
    press("Enable")
    page.wait_for_timeout(300)
    assert "MAIN" not in readings() and "the gamepad drives the robot directly" in readings(), readings()


def view_stays():
    """The view that the user turned to stays while a piece moves, and when the window changes."""
    open_robot()
    set_to("Starts with", "A cube")
    begin()
    press("Enable")
    box = page.locator(".preview-host canvas").bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    first = camera()
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 80, y + 20, steps=4)
    page.mouse.up()
    turned = camera()
    assert turned != first, "the view did not turn"
    page.keyboard.down("8")
    wait_until(lambda: "The intake is empty" in readings(), "the cube stays")
    page.keyboard.up("8")
    page.wait_for_timeout(300)
    assert page.locator(".preview-host canvas").bounding_box() == box, "the 3D view has another size"
    assert camera() == turned, "the view was reset by the cone"
    page.set_viewport_size({"width": 1100, "height": 600})
    page.wait_for_timeout(500)
    assert camera() == turned, "the view was reset by the size of the window"


def changing_keys():
    """A key is changed by pressing the new one. A taken key swaps, Escape cancels, and all of it is kept."""
    open_robot()
    side = page.locator("#simulationSide")
    key = lambda action: side.get_by_label(action)
    def change(action, pressed):
        key(action).click()
        assert key(action).inner_text() == "Press a key…", key(action).inner_text()
        page.keyboard.press(pressed)
    side.get_by_text("Change keys").click()
    change("Drive away", "Space")
    assert key("Drive away").inner_text() == "Space", key("Drive away").inner_text()
    change("Drive back", "a")
    assert (key("Drive back").inner_text(), key("Drive left").inner_text()) == ("A", "S")
    change("Button A", "Escape")
    assert key("Button A").inner_text() == "1"
    change("Button A", "F2")
    banner("The browser needs this key.")
    assert key("Button A").inner_text() == "1"

    page.keyboard.press("Control+s")  # or the robot is gone
    page.reload()
    tab("simulation")
    assert "Space, S, A, D drive" in side.inner_text(), side.inner_text()
    begin()
    press("Enable")  # it has the focus now, but Space only drives
    before = state()["pose"]["x"]
    page.keyboard.down("w")
    page.wait_for_timeout(300)
    page.keyboard.up("w")
    assert abs(state()["pose"]["x"] - before) < 0.01, "the old key still drives"
    page.keyboard.down("Space")
    wait_until(lambda: state()["pose"]["x"] > before + 0.3, "the new key does not drive")
    page.keyboard.up("Space")
    assert page.locator("#simulationSide button:text-is('Disable')").count() == 1, "Space pressed the button"
    side.get_by_text("Change keys").click()
    side.get_by_text("Reset keys").click()
    assert key("Drive away").inner_text() == "W"


def leaving_the_tab():
    """The world goes on while another tab is open, but no key stays pressed."""
    open_robot()
    begin()
    press("Enable")
    page.keyboard.down("w")
    wait_until(lambda: state()["speed"] > 0.5, "the robot does not drive")
    tab("hardware")
    wait_until(lambda: state()["speed"] < 0.05, "the robot drives on")
    tab("simulation")
    assert "robot at X" in readings(), readings()


def other_fields():
    """A dropdown chooses the field. Only that of 2023 has pieces and points. The one of the robot code is another choice."""
    open_robot()
    side = page.locator("#simulationSide")
    in_project = lambda: page.evaluate("async () => (await import('./src/core/store.ts')).list('subsystem')[0].swerve.field?.season ?? null")
    field = side.locator("[data-key=game] select")
    assert field.evaluate("el => [...el.options].map((option) => option.label)") == ["Rebuilt (2026)", "Reefscape (2025)", "Crescendo (2024)", "Charged Up (2023)"]
    assert field.input_value() == "2023" and "no pieces" not in side.inner_text(), side.inner_text()

    # The project starts with the field of 2026 on the Paths tab.
    assert "The Paths tab and the exported code have Rebuilt (2026)." in side.inner_text(), side.inner_text()
    press("Use Charged Up there too")
    assert in_project() == 2023 and "The Paths tab and the exported code" not in side.inner_text(), side.inner_text()
    page.keyboard.press("Control+z")
    assert in_project() is None and "The Paths tab and the exported code" in side.inner_text(), side.inner_text()

    field.select_option("2026")
    text = side.inner_text()
    assert "only for driving" in text and "The Paths tab and the exported code" not in text, text
    assert side.get_by_role("heading", name="Human players").count() == 0 and side.get_by_label("Starts with").count() == 0, text
    begin()
    wait_until(lambda: page.locator(".score-clock").count() == 1, "there is no clock")
    assert state()["pieces"] == [] and page.locator(".score-total").count() == 0, "a field for driving has pieces or points"
    assert "The human players have" not in readings(), readings()
    press("Enable")
    page.keyboard.down("w")
    wait_until(lambda: state()["speed"] > 0.5, "the robot does not drive on the field of 2026")
    page.keyboard.up("w")
    press("Stop")

    # The choice is kept in this browser.
    page.reload()
    tab("simulation")
    assert field.input_value() == "2026"


def not_simulated():
    """What has no constants is named, and the rest works. A project without a drive too."""
    start()
    tab("simulation")
    assert "The project has no swerve drive, so the robot stands still." in page.inner_text("#simulationSide")
    begin()
    press("Stop")


def missing_field():
    """Without the field, the simulation ends with a message."""
    open_robot()
    page.context.route("**/field23*.glb*", lambda route: route.abort())
    press("Start")
    banner("The field simulation ended.")
    assert state() is None


run([
    ("driving", driving),
    ("cameras", cameras),
    ("intake", intake),
    ("rollers of the intake", rollers_of_the_intake),
    ("robot with a model", robot_with_a_model),
    ("match", match),
    ("state machines", state_machines),
    ("view stays", view_stays),
    ("changing keys", changing_keys),
    ("leaving the tab", leaving_the_tab),
    ("other fields", other_fields),
    ("not simulated", not_simulated),
    ("missing field", missing_field),
])
