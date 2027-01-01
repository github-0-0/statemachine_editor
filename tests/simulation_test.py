"""Browser test: the Simulation tab, with the robot on the 2023 field. Each check starts on a new page.

Run from the project root: python3 tests/simulation_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
"""
import json
import sys

sys.dont_write_bytecode = True
from glb import make_glb
from pages import *

state = lambda: page.evaluate("async () => (await import('./src/simulation/session.ts')).currentSession()?.state ?? null")
camera = lambda: page.evaluate("async () => (await import('./src/views/preview-view.ts')).previewCamera().position.toArray()")
readings = lambda: page.inner_text(".simulation-readings")
press = lambda name: page.click(f"#simulationSide button:text-is('{name}')")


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
        const rollerId = store.add('motor', { name: 'ROLLER', port: 21, canBus: 'CV', model: 'X44', color: 'blue', config: {} }).id;
        store.add('subsystem', { name: 'INTAKE', unitBasis: 'rot', motorId: rollerId, followers: [], substates: [], simulation: { mechanism: 'roller', params: { momentOfInertia: 1.45 } } });
        store.add('sensor', { name: 'BEAM', deviceType: 'DIO_DIGITAL_INPUT', port: 3 });
    }""")
    tab("simulation")


def begin():
    press("Start")
    wait_until(state, "the simulation did not start")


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
    wait_until(lambda: state()["pose"]["x"] > before["x"] + 0.5, "the robot does not drive")
    page.keyboard.up("w")
    assert state()["battery"]["lowest"] < 12, "the battery does not feel the motors"
    press("Put back")
    wait_until(lambda: abs(state()["pose"]["x"] - before["x"]) < 0.05, "the robot is not back at its start")
    press("Stop")
    assert state() is None and "Press Start" in readings()


def intake():
    """The chosen intake pulls in the cone in front of the robot, holds it, and pushes it out."""
    open_robot()
    side = page.locator("#simulationSide")
    assert "BEAM sees the piece that the intake holds." in side.inner_text(), side.inner_text()
    choose = lambda label, option: side.get_by_label(label).select_option(label=option)
    choose("Sensor that sees the piece", "None")
    assert side.get_by_label("BEAM (DIO 3) is on").count() == 1, "a sensor that is not at the intake has no switch"
    side.get_by_label("X, forward (m)", exact=True).fill("-0.55")
    side.get_by_label("X, forward (m)", exact=True).press("Tab")
    assert side.get_by_label("Hold at X, forward (m)").input_value() == "-0.43", "the holding point does not follow"
    for label, value in (("Start X (m)", 6.45), ("Start Y (m)", 2.135), ("Start heading (°)", 180)):
        side.get_by_label(label).fill(str(value))
        side.get_by_label(label).press("Tab")
    begin()
    press("Enable")
    page.keyboard.down("7")
    wait_until(lambda: "The intake holds a cone" in readings(), "the intake holds nothing")
    roller = next(mechanism for mechanism in state()["mechanisms"] if mechanism["travel"] is None)
    assert roller["current"] > 100, "the motor does not stall"
    page.keyboard.up("7")
    page.keyboard.down("8")
    wait_until(lambda: "The intake is empty" in readings(), "the cone is not pushed out")
    press("Stop")


def place_of_the_intake():
    """A click on the 3D robot says on which part the intake is, and where. It is saved with the project."""
    open_robot()
    page.evaluate("""async () => {
        const store = await import('./src/core/store.ts');
        const lift = store.list('subsystem').find(({ name }) => name === 'E');
        store.edit(lift.id, () => ({ visualization: { jointName: 'lift', offset: 0.5 } })); }""")
    tab("preview3d")
    boxes = [((0.8, 0.2, 0.8), (0, 0.1, 0)), ((0.2, 0.2, 0.2), (0.3, 0.4, 0.1))]
    nodes = [{"name": "Frame", "mesh": 0, "children": [1]}, {"name": "Carriage", "mesh": 1}]
    joints = [{"name": "lift", "node": "Carriage", "motion": "linear", "axis": [0, 1, 0], "limits": [0, 1]}]
    page.set_input_files("#robotModelFiles", files=[
        {"name": "bot.glb", "mimeType": "model/gltf-binary", "buffer": make_glb(nodes, boxes)},
        {"name": "robot-model.json", "mimeType": "application/json",
         "buffer": json.dumps({"format": "monophonic-robot-model", "version": 1, "joints": joints}).encode()}])
    banner('Loaded "bot.glb"')
    tab("simulation")
    intake_now = lambda: page.evaluate("""async () =>
        (await import('./src/core/store.ts')).list('subsystem').find(({ name }) => name === 'INTAKE').intake ?? null""")
    pick = page.locator("#simulationSide [data-key='intake pick position'] button")
    pick.click()
    page.keyboard.press("Escape")
    assert pick.inner_text() == "Click where it takes pieces" and intake_now() is None, "Escape does not give up"
    pick.click()
    tab("hardware")
    tab("simulation")
    assert pick.inner_text() == "Click where it takes pieces", "another tab does not give up"
    pick.click()
    page.wait_for_timeout(300)
    middle_of_lift = lambda: page.evaluate("""async () => {
        const { loadedRobot, previewCamera } = await import('./src/views/preview-view.ts');
        const { boxOf } = await import('./src/preview/model-loader.ts');
        const { min, max } = boxOf(loadedRobot().parts.get('lift').node);
        const point = min.add(max).multiplyScalar(0.5).project(previewCamera());
        const { left, top, width, height } = document.querySelector('.preview-host canvas').getBoundingClientRect();
        return [left + ((point.x + 1) / 2) * width, top + ((1 - point.y) / 2) * height]; }""")
    page.mouse.click(*middle_of_lift())
    wait_until(intake_now, "the click says nothing")
    assert intake_now()["part"] == "lift", intake_now()
    # On the surface of the box where it is without the offset. Y is to the left, which is -Z in the file.
    for value, middle in zip(intake_now()["position"], (0.3, -0.1, 0.4)):
        assert abs(value - middle) <= 0.11, intake_now()

    assert "hold" not in intake_now(), intake_now()
    page.click("#simulationSide [data-key='intake pick hold'] button")
    page.wait_for_timeout(300)
    page.mouse.click(*middle_of_lift())
    wait_until(lambda: "hold" in intake_now(), "the click sets no holding point")
    for value, middle in zip(intake_now()["hold"], (0.3, -0.1, 0.4)):
        assert abs(value - middle) <= 0.11, intake_now()

    page.get_by_label("Height (m)").fill("0.3")
    page.get_by_label("Height (m)").press("Tab")
    page.get_by_label("Depth, front to back (m)").fill("0.4")
    page.get_by_label("Depth, front to back (m)").press("Tab")
    assert intake_now()["height"] == 0.3 and intake_now()["depth"] == 0.4
    page.get_by_label("Z, up (m)", exact=True).fill("0.25")
    page.get_by_label("Z, up (m)", exact=True).press("Tab")
    assert intake_now()["position"][2] == 0.25
    page.click("#undoBtn")
    wait_until(lambda: intake_now()["position"][2] != 0.25, "undo does not bring the place back")
    assert '"part": "lift"' in json.dumps(json.loads(snapshot())), "the project does not have it"


def view_stays():
    """The view that the user turned to stays while the intake takes a piece, and when the window changes."""
    open_robot()
    side = page.locator("#simulationSide")
    for label, value in (("Start X (m)", 6.45), ("Start Y (m)", 2.135)):
        side.get_by_label(label).fill(str(value))
        side.get_by_label(label).press("Tab")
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
    page.keyboard.down("7")
    wait_until(lambda: "The intake holds a cone" in readings(), "the intake holds nothing")
    page.keyboard.up("7")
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
    ("intake", intake),
    ("place of the intake", place_of_the_intake),
    ("view stays", view_stays),
    ("changing keys", changing_keys),
    ("leaving the tab", leaving_the_tab),
    ("not simulated", not_simulated),
    ("missing field", missing_field),
])
