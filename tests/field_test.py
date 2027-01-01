"""Browser test: the robot on the playing field in the 3D preview. Each check starts on a new page.

Run from the project root: python3 tests/field_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
"""
import math
import sys

sys.dont_write_bytecode = True
from pages import *

STATE = "#previewStatePicker label:has-text('State') select"
SHOW = "#previewStatePicker label:has-text('Show') select"
info = lambda: page.evaluate("async () => (await import('./src/views/preview-view.ts')).previewInfo()")
camera = lambda: page.evaluate("async () => (await import('./src/views/preview-view.ts')).previewCamera().position.toArray()")
status = lambda: page.inner_text(".view-panel.active .preview-status")
robot_is_at = lambda x, y: wait_until(lambda: info()["field"] and math.hypot(info()["field"]["x"] - x, info()["field"]["y"] - y) < 0.01,
                                      f"the robot is not at {x}, {y}: {info()}")

point = lambda name, x, y: {"id": name, "name": name, "source": "template", "templateId": "swerve.go_to_point",
                            "params": {"x": x, "y": y, "heading": 90, "mirrorForRed": True}}


def open_robot():
    """TOP runs the drive and the machine BELOW, which has an arm."""
    start()
    tab("subsystems")
    page.select_option("#subsystemTypeSelect", label="Swerve drive")
    page.click("#addSubsystemBtn")
    page.evaluate("""async (points) => {
        const store = await import('./src/core/store.ts');
        const { showMachine } = await import('./src/core/project.ts');
        const drive = store.list('subsystem')[0].id;
        const arm = store.add('subsystem', { name: 'ARM', port: 40, canBus: 'rio', unitBasis: 'deg', followers: [], config: {},
            substates: [{ ...points[0], id: 'out', name: 'OUT', templateId: 'talonfx.position_voltage', params: { setpoint: 90, slot: 0, enableFOC: false, feedforward: 0 } }] }).id;
        const below = store.add('machine', { name: 'BELOW' }).id;
        const lower = store.add('state', { name: 'REACHING', machineId: below, assignments: { [arm]: 'out' } }).id;
        store.edit(drive, () => ({ substates: points }));
        store.add('state', { name: 'FAR', machineId: 'main', assignments: { [drive]: 'FAR', [below]: lower } });
        store.add('state', { name: 'NEAR', machineId: 'main', assignments: { [drive]: 'NEAR' } });
        showMachine('main');
    }""", [point("NEAR", 3, 2), point("FAR", 12, 6)])


def states():
    """The robot stands where the drive goes in the chosen state, and the camera follows if it looks at the robot."""
    open_robot()
    tab("preview3d")
    page.select_option(STATE, label="NEAR")
    robot_is_at(3, 2)
    assert "NEAR, at X 3 m, Y 2 m, 90°" in status(), status()
    before = camera()
    page.select_option(STATE, label="FAR")
    robot_is_at(12, 6)
    assert camera() == before, "the camera of the whole field moved"
    page.select_option(SHOW, label="Robot on the field")
    wait_until(lambda: camera() != before, "the camera does not look at the robot")
    before = camera()
    page.select_option(STATE, label="NEAR")
    robot_is_at(3, 2)
    moved = [after - old for after, old in zip(camera(), before)]
    assert all(abs(a - b) < 0.05 for a, b in zip(moved, (-9, 0, 4))), moved
    page.select_option(SHOW, label="Robot only")
    wait_until(lambda: info()["field"] is None, "the field is still there")
    save_as("BOT")
    banner("Project saved")
    reload_page()
    tab("preview3d")
    assert page.eval_on_selector(SHOW, "(select) => select.selectedOptions[0].text") == "Robot only", "the choice was forgotten"


def moving_the_view():
    """Dragging with the right button or Shift moves the view. It stays moved in other states, until a double-click."""
    open_robot()
    page.set_viewport_size({"width": 800, "height": 400})  # drawing the field is slow without a graphics card
    tab("preview3d")
    wait_until(lambda: info()["values"] is not None, "the 3D view did not start")
    for shown in ("Robot on the field", "Robot only"):
        page.select_option(SHOW, label=shown)
        page.select_option(STATE, label="NEAR")
        before = camera_at_rest()
        drag_view("right")
        raised = camera_at_rest()[1] - before[1]
        assert raised > 0.05, f"{shown}: dragging moved the camera by {raised}"
        page.keyboard.down("Shift")
        drag_view("left")
        page.keyboard.up("Shift")
        assert camera_at_rest()[1] - before[1] > raised * 1.5, f"{shown}: Shift does not move the view"
        raised = camera_at_rest()[1] - before[1]
        page.select_option(STATE, label="FAR")
        camera_at_rest()
        page.select_option(STATE, label="NEAR")
        assert abs(camera_at_rest()[1] - before[1] - raised) < 0.01, f"{shown}: another state moved the view"
        page.mouse.dblclick(*middle_of_view())
        wait_until(lambda: abs(camera()[1] - before[1]) < 0.01, f"{shown}: a double-click does not put it back")


def camera_at_rest():
    """Where the camera is when some frames in a row did not move it. Without a graphics card, one can take a second."""
    frames = "async () => { for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame); }"
    page.evaluate(frames)
    while True:
        before = camera()
        page.evaluate(frames)
        if camera() == before:
            return before


def middle_of_view():
    box = page.locator(".preview-host canvas").bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def drag_view(button):
    """Down, which raises the camera, so that the robot is lower afterwards."""
    x, y = middle_of_view()
    page.mouse.move(x, y)
    page.mouse.down(button=button)
    page.mouse.move(x, y + 60, steps=4)
    page.mouse.up(button=button)


def without_a_drive():
    """A machine that does not run the drive shows no field."""
    open_robot()
    page.evaluate("async () => (await import('./src/core/project.ts')).showMachine((await import('./src/core/store.ts')).list('machine').find(({ name }) => name === 'BELOW').id)")
    tab("preview3d")
    wait_until(lambda: info()["values"] is not None, "the 3D view did not start")
    assert info()["field"] is None and page.locator(SHOW).count() == 0
    assert "DRIVETRAIN" not in status(), status()


def drive_substates():
    """The substates of the drive are shown on the field when their boxes are used, and follow their settings."""
    open_robot()
    tab("subsystems")
    page.locator("#subsystemPane, .hw-list-item").get_by_text("DRIVETRAIN", exact=True).first.click()
    robot_is_at(3, 2)
    page.locator(".substate-editor-row", has=page.locator("input[value='FAR'], input")).nth(1).click(position={"x": 4, "y": 4})
    robot_is_at(12, 6)
    x = page.locator(".substate-editor-row").nth(1).get_by_label("X (m)")
    x.fill("10")
    x.press("Enter")
    robot_is_at(10, 6)


def missing_model():
    """The robot is still on the field if the 3D field cannot be loaded, and a message says so."""
    open_robot()
    page.route("**/field26*.glb*", lambda route: route.abort())
    tab("preview3d")
    page.select_option(STATE, label="FAR")
    banner("The 3D field could not be loaded")
    robot_is_at(12, 6)


run([
    ("states", states),
    ("moving the view", moving_the_view),
    ("without a drive", without_a_drive),
    ("drive substates", drive_substates),
    ("missing model", missing_model),
])
