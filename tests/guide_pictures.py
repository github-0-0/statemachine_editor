"""Follows the tutorial in guide/ step by step, checks its result, and takes the guide's pictures.

Run from the project root: python3 tests/guide_pictures.py  (needs Playwright and Chromium)
Run it again when the editor looks different, then look at the changed pictures in guide/pictures.

The guide's example is the robot juan. Its project and CAD are in the robot code, which is not public. To renew the
pictures of the whole robot too, give the folder of the robot code: python3 tests/guide_pictures.py ../monophonic_robot
"""
import pathlib
import sys
import tempfile
import zipfile

from playwright.sync_api import sync_playwright

from server import serve

ROOT = pathlib.Path(__file__).resolve().parent.parent
PICTURES = ROOT / "guide" / "pictures"
WINDOW = {"width": 1400, "height": 800}
ROBOT_CODE = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None


ADDRESS = serve()
playwright = sync_playwright().start()
browser = playwright.chromium.launch()


def open_editor():
    context = browser.new_context(viewport=WINDOW, device_scale_factor=2, color_scheme="light", reduced_motion="reduce")
    editor = context.new_page()
    editor.goto(f"{ADDRESS}/idx.html")
    return editor


page = open_editor()


def picture(name, area=None):
    """Takes a picture of the window, or of the elements that match `area`, with some room around them."""
    page.evaluate("document.activeElement.blur()")  # no focus ring
    page.wait_for_timeout(300)
    clip = None
    if area:
        boxes = [found.bounding_box() for found in page.locator(area).all() if found.is_visible()]
        left, top = (max(0, min(box[side] for box in boxes) - 10) for side in ("x", "y"))
        right = min(WINDOW["width"], max(box["x"] + box["width"] for box in boxes) + 10)
        bottom = min(WINDOW["height"], max(box["y"] + box["height"] for box in boxes) + 10)
        clip = {"x": left, "y": top, "width": right - left, "height": bottom - top}
    page.screenshot(path=PICTURES / f"{name}.jpg", type="jpeg", quality=82, clip=clip)


def tab(name):
    page.locator(".nav-tab", has_text=name).click()


def close_message():
    if page.locator("#closeBannerBtn").is_visible():
        page.click("#closeBannerBtn")


def field(label, inside="#subsystemPane"):
    """The control in the row with this label."""
    return page.locator(f"{inside} label, {inside} .leftright").filter(has_text=label).locator("input, select").first


def add_motor(name):
    page.fill("#motorName", name)
    page.press("#motorName", "Enter")


def add_subsystem(name, unit, tolerance, template, substates, leader=None):
    page.fill("#subsystemName", name)
    page.press("#subsystemName", "Enter")
    if leader:
        field("Leader").select_option(label=leader)
    field("Unit basis").select_option(unit)
    kind, value = tolerance
    field(f"{kind} tolerance").fill(value)
    field(f"{kind} tolerance").press("Enter")
    for number, (substate, setpoint) in enumerate(substates):
        page.click("text=+ Add substate")
        box = page.locator(".substate-editor-row:has(select[aria-label^='Template of'])").nth(number)
        box.locator(".hw-name-input").fill(substate)
        box.locator(".hw-name-input").press("Enter")
        box.locator("select").first.select_option(label=template)
        box.locator("[data-param=setpoint] input").fill(setpoint)
        box.locator("[data-param=setpoint] input").press("Enter")


def add_state(name):
    page.click("#addStateBtn")
    page.fill(".add-menu input", name)
    page.keyboard.press("Enter")


def add_trigger(preset, name):
    page.click("#addTriggerBtn")
    page.locator(".add-menu").get_by_role("button", name=preset, exact=True).click()
    page.fill(".add-menu input", name)
    page.keyboard.press("Enter")


def name_machine(name):
    """Renames the open state machine."""
    page.click("#leftSide button[title='Settings of this state machine']")
    page.keyboard.type(name)
    page.keyboard.press("Enter")


def node(name, copy=0):
    """A node on the board. `copy` counts the nodes with the same name in the order in which they were added."""
    return page.locator("#board .node").filter(has=page.get_by_text(name, exact=True)).nth(copy)


def connect(*steps):
    """Connects each node to the next one. A step is a name, or a name and the number of its copy."""
    nodes = [node(*step) if isinstance(step, tuple) else node(step) for step in steps]
    page.keyboard.press("Escape")
    for source, target in zip(nodes, nodes[1:]):
        source.click()
        target.click()


def drag(target, x, y):
    """Drags something on the board to a place in the window."""
    box = target.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.mouse.move(x, y, steps=8)
    page.mouse.up()


def window_place(x, y):
    """Where a place on the board is in the window."""
    return page.evaluate("""([x, y]) => {
        const place = new DOMPoint(x, y).matrixTransform(document.getElementById('edges').getScreenCTM());
        return [place.x, place.y];
    }""", [x, y])


def problems():
    return page.evaluate("async () => (await import('./src/core/problems.ts')).findProblems().map(({ text }) => text)")


def arrows():
    """Every arrow on the board, as 'FROM > TO'."""
    return page.evaluate("""async () => {
        const project = JSON.parse((await import('./src/core/project.ts')).serializeGraph());
        const nameOf = (nodeId) => {
            const { itemId } = project.nodes.find(({ id }) => id === nodeId);
            return project.items.find(({ id }) => id === itemId).name;
        };
        return project.arrows.map(({ startNodeId, endNodeId }) => `${nameOf(startNodeId)} > ${nameOf(endNodeId)}`).sort();
    }""")


# --- Tutorial 1: the robot's parts ---
picture("start")
tab("Hardware")
for name in ("PIVOT", "EXTENSION", "WRIST", "ROLLER"):
    add_motor(name)
page.set_viewport_size({**WINDOW, "height": 1210})  # shows all cards
picture("hardware")
page.set_viewport_size(WINDOW)
tab("Subsystems")
POSITION = "Position voltage trapezoidal"
add_subsystem("PIVOT", "deg", ("Position", "3"), POSITION, [("START", "-45"), ("INTAKE", "-85"), ("CRYSTAL", "-60")])
picture("subsystem")
add_subsystem("EXTENSION", "in", ("Position", "0.25"), POSITION, [("START", "0"), ("INTAKE", "5"), ("L1", "20")])
add_subsystem("WRIST", "deg", ("Position", "3"), POSITION, [("START", "180"), ("INTAKE", "30"), ("CRYSTAL", "30")])
add_subsystem("INTAKE", "rot", ("Velocity", "1"), "Velocity current", [("IDLE", "0"), ("GRAB", "10"), ("EJECT", "-10")],
              leader="ROLLER")

# --- Tutorial 2: build the path on the board ---
tab("FSM Editor")
PATH = [("Controller button", "INTAKE BTN"), (None, "INTAKE"), ("Current spike", "PIECE DETECTED"), (None, "STOW CRYSTAL"),
        ("Controller button", "L1 BTN"), (None, "L1"), ("Controller button", "SCORE BTN"), (None, "SCORE"), ("Timer elapsed", "SCORED")]
for number, (preset, name) in enumerate(PATH, 1):  # four nodes in each column
    x, y = window_place(80 + 280 * (number // 4), 20 + 150 * (number % 4))
    if number == 1:
        node("DEFAULT").click()
        page.mouse.click(x, y)
        picture("menu")
    else:
        page.mouse.click(x, y)
    if preset:
        page.locator(".add-menu").get_by_role("button", name=preset, exact=True).click()
    page.keyboard.type(name)
    page.keyboard.press("Enter")
node("DEFAULT").locator(".node-label").click()
page.keyboard.press("Escape")
picture("connected")
page.click("#organizeBtn")
picture("loop")
LOOP = ["DEFAULT", *(name for _, name in PATH), "DEFAULT"]
assert arrows() == sorted(f"{source} > {target}" for source, target in zip(LOOP, LOOP[1:])), arrows()

# --- Tutorial 3: set the triggers ---
assert page.inner_text("#problemsBadge") == "1", page.inner_text("#problemsBadge")
for name, label, value in (("INTAKE BTN", "Button", "Left bumper"), ("PIECE DETECTED", "Subsystem", "INTAKE"), ("PIECE DETECTED", "Threshold", "20"),
                           ("L1 BTN", "Button", "A"), ("SCORE BTN", "Button", "Right trigger"), ("SCORED", "Duration", "0.5")):
    node(name).locator(".node-label").click()
    setting = field(label, "#inspectorContent")
    if setting.evaluate("control => control.tagName") == "SELECT":
        setting.select_option(label=value)
    else:
        setting.fill(value)
        setting.press("Enter")
    if label == "Threshold":
        picture("trigger-settings", "#inspectorContent > *")

# --- Tutorial 4: what the robot does in each state ---
tab("Substates")
SUBSYSTEMS = ("PIVOT", "EXTENSION", "WRIST", "INTAKE")
for state, *substates in (("DEFAULT", "START", "START", "START", "IDLE"), ("INTAKE", "INTAKE", "INTAKE", "INTAKE", "GRAB"),
                          ("L1", "CRYSTAL", "L1", "CRYSTAL", "IDLE"), ("SCORE", None, None, None, "EJECT")):
    for subsystem, substate in zip(SUBSYSTEMS, substates):
        if substate:  # the others stay "Unchanged"
            page.select_option(f"select[aria-label='{subsystem} in {state}']", label=substate)
page.click("[aria-label='Copy to STOW CRYSTAL from another state']")
page.locator("#choiceList button", has_text="DEFAULT").click()
page.wait_for_timeout(1500)
picture("substates")
tab("FSM Editor")
for state in ("SCORE", "INTAKE"):
    node(state).locator(".node-label").click()
    page.locator("#inspectorContent fieldset", has_text="Must be finished").get_by_label("INTAKE").uncheck()
picture("must-be-finished", "#inspectorContent fieldset")

# --- Tutorial 5: look at it, check it, save it ---
tab("3D Preview")
page.select_option("#previewStatePicker select", label="L1")
page.wait_for_timeout(1500)
picture("preview")
assert page.inner_text("#problemsBadge") == "✓", page.inner_text("#problemsBadge")
page.fill("#projectName", "juan")
page.press("#projectName", "Enter")
page.wait_for_selector("#statusBanner.visible:has-text('Project saved')")
picture("saved", "#nav")
close_message()

# --- Guides ---
tab("Hardware")
can_id = page.locator("#motorCards label:has-text('CAN ID') input").nth(1)
can_id.fill("0")
can_id.press("Enter")
tab("Problems")
picture("problems", ".nav, #problemsList section")
assert problems() == ["Duplicate CAN ID 0 on rio: PIVOT, EXTENSION"], problems()

page = open_editor()
for state in ("INTAKE", "GEMSTONE INTAKE", "STOW CRYSTAL", "STOW GEMSTONE"):
    add_state(state)
add_trigger("Current spike", "PIECE DETECTED")
page.click("#triggersList > :has([title='PIECE DETECTED']) .add-to-board")
for number, (intake, stow) in enumerate((("INTAKE", "STOW CRYSTAL"), ("GEMSTONE INTAKE", "STOW GEMSTONE"))):
    connect(intake, ("PIECE DETECTED", number), stow)
    for row, target in enumerate((node(intake), node("PIECE DETECTED", number), node(stow))):
        drag(target.locator(".node-label"), *window_place(420 + 280 * number, 80 + 140 * row))
page.click("#fitBtn")
page.mouse.click(*window_place(560, 560))
picture("trigger-copies")

page = open_editor()
for state in ("STOW CRYSTAL", "L1", "L2"):
    add_state(state)
for level in ("L1", "L2"):
    add_trigger("Decision", level)
    connect("STOW CRYSTAL", (level, 1), level)
for target, x, y in ((node("STOW CRYSTAL"), 330, 60), (node("L1", 1), 180, 200), (node("L2", 1), 480, 200), (node("L1"), 180, 340), (node("L2"), 480, 340)):
    drag(target.locator(".node-label"), *window_place(x, y))
page.mouse.click(*window_place(700, 500))
picture("decision", "#board .node")

page = open_editor()
tab("Hardware")
for name in ("PIVOT", "INTAKE"):
    add_motor(name)
tab("Subsystems")
for name in ("PIVOT", "INTAKE"):
    page.fill("#subsystemName", name)
    page.press("#subsystemName", "Enter")
    page.click("text=+ Add substate")
tab("FSM Editor")
for state in ("INTAKE", "L1"):
    add_state(state)
    node(state).click()
    for subsystem in ("PIVOT", "INTAKE"):
        field(subsystem, "#inspectorContent").select_option(label="SUBSTATE 1")
page.click("#leftSide button[title='Add a state machine']")
page.get_by_role("menuitem", name="Above MAIN").click()
name_machine("TELEOP")
for state in ("INTAKE", "L1"):
    add_state(state)
node("L1").click()
field("MAIN", "#inspectorContent").select_option(label="L1")
picture("state-machines")

page = open_editor()
tab("Subsystems")
page.select_option("#subsystemTypeSelect", label="Swerve drive")
page.click("#addSubsystemBtn")
page.set_input_files("#tunerConstantsFile", ROOT / "tests" / "TunerConstants.java")
page.wait_for_selector("text=8 motors, 4 CANcoders")
page.click("text=+ Add substate")
path = page.locator("#subsystemPane .substate-editor-row").last
path.locator("select").first.select_option(label="Follow path")
path.locator("[data-param=pathName] input").fill("A1S1")
path.locator("[data-param=pathName] input").press("Enter")
page.wait_for_selector("#statusBanner:not(.visible)", state="attached")
picture("swerve-drive")

page.evaluate("""async (text) => {
    const [{ parseSettings, showPaths }, { parsePath }] = [await import("/src/core/robot-paths.ts"), await import("/src/core/path-file.ts")];
    showPaths({ ...parseSettings(null), files: new Map([["A1S1", { text, path: parsePath(text), problem: "" }]]) });
}""", (ROOT / "tests" / "Score.path").read_text(encoding="utf-8"))
tab("Paths")
page.click("text=+ Add heading")
page.get_by_label("Heading 1 Robot heading (deg)").fill("60")
page.get_by_label("Heading 1 Robot heading (deg)").press("Enter")
page.get_by_label("New point name").fill("L1")
page.click("text=+ Add point")
page.click("#pathsList >> text=A1S1")
page.click("#pathSettings button:text-is('Waypoint 2')")
picture("paths")

# --- The whole robot, from the robot code ---
if ROBOT_CODE:
    page = open_editor()
    page.set_input_files("#projectImportFile", ROBOT_CODE / "monophonic" / "juan.mono")
    page.wait_for_selector("#statusBanner.visible:has-text('Loaded')")
    close_message()
    tab("FSM Editor")
    page.click("#fitBtn")
    picture("juan-main")
    tab("3D Preview")
    with tempfile.TemporaryDirectory() as folder:
        robot = pathlib.Path(folder) / "juan.zip"
        with zipfile.ZipFile(robot, "w") as archive:
            for file in (ROBOT_CODE / "assets" / "Robot_juan").iterdir():
                archive.write(file, f"Robot_juan/{file.name}")
        page.set_input_files("#robotModelFiles", robot)
        page.wait_for_selector("#removeRobotBtn", timeout=60000)
    page.select_option("#previewStatePicker select", label="HIGH")
    page.wait_for_timeout(5000)
    page.hover("#previewMain canvas")
    for _ in range(4):
        page.mouse.wheel(0, -200)
        page.wait_for_timeout(200)
    page.wait_for_timeout(1000)
    page.mouse.move(0, 0)
    picture("robot-model")
    picture("juan", "#previewMain canvas")

    # --- The field simulation ---
    def set_up(**changes):
        """Changes settings of the Simulation tab, such as where the robot starts."""
        page.evaluate("""async (changes) => {
            (await import('/src/views/field-simulation-settings.ts')).changeSettings(changes);
            (await import('/src/views/field-simulation-view.ts')).renderSimulation();
            (await import('/src/views/preview-view.ts')).refreshPreview();
        }""", changes)

    def zoom(steps):
        page.hover("#simulationMain canvas")
        for _ in range(abs(steps)):
            page.mouse.wheel(0, -200 if steps > 0 else 200)
            page.wait_for_timeout(200)
        page.mouse.move(0, 0)

    tab("Simulation")
    page.set_viewport_size({**WINDOW, "height": 1100})
    set_up(x=1.85, y=1.627, heading=180, preload="cone", camera="robot")
    zoom(9)
    page.locator("#simulationSide h2", has_text="Intake").scroll_into_view_if_needed()
    picture("simulation-intake")
    page.set_viewport_size(WINDOW)
    page.click("#simulationSide button:text-is('Start')")
    page.click("#simulationSide button:text-is('Start match')")
    page.wait_for_selector(".score-blue:text-is('6')", timeout=30000)
    picture("simulation")
    page.get_by_label("Show colliders").check()
    page.wait_for_timeout(1000)
    picture("simulation-colliders", "#simulationMain canvas")

browser.close()
playwright.stop()
print(f"The tutorial works. {len(list(PICTURES.glob('*.jpg')))} pictures are in {PICTURES.relative_to(ROOT)}.")
