"""Follows the tutorial in guide/ step by step, checks its result, and takes the guide's pictures.

Run from the project root: python3 tests/guide_pictures.py  (needs Playwright and Chromium)
Run it again when the editor looks different, then look at the changed pictures in guide/pictures.
"""
import pathlib

from playwright.sync_api import sync_playwright

from server import serve

ROOT = pathlib.Path(__file__).resolve().parent.parent
PICTURES = ROOT / "guide" / "pictures"
WINDOW = {"width": 1400, "height": 800}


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


def add_subsystem(name, unit, template, substates):
    page.fill("#subsystemName", name)
    page.press("#subsystemName", "Enter")
    field("Unit basis").select_option(unit)
    for number, (substate, setpoint) in enumerate(substates):
        page.click("text=+ Add substate")
        box = page.locator(".substate-editor-row:has(select[aria-label^='Template of'])").nth(number)
        box.locator(".hw-name-input").fill(substate)
        box.locator(".hw-name-input").press("Enter")
        if setpoint is None:
            continue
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
for name in ("LIFT", "ARM", "ROLLERS"):
    add_motor(name)
page.select_option("#sensorTypeSelect", "DIO_DIGITAL_INPUT")
page.fill("#sensorName", "PIECE SENSOR")
page.press("#sensorName", "Enter")
page.set_viewport_size({**WINDOW, "height": 1210})  # shows all cards
picture("hardware")
page.set_viewport_size(WINDOW)
tab("Subsystems")
POSITION = "Position voltage trapezoidal"
add_subsystem("LIFT", "m", POSITION, [("DOWN", "0"), ("UP", "1.2")])
picture("subsystem")
add_subsystem("ARM", "deg", POSITION, [("IN", "80"), ("OUT", "0")])
add_subsystem("ROLLERS", "rot", "Duty cycle", [("STOPPED", None), ("GRAB", "0.6"), ("SPIT", "-0.6")])

# --- Tutorial 2: build the path on the board ---
tab("FSM Editor")
PATH = [("Controller button", "INTAKE BTN"), (None, "INTAKE"), ("Beam break", "HAS PIECE"), (None, "HOLD"),
        ("Controller button", "SCORE BTN"), (None, "SCORE"), ("Timer elapsed", "SCORED")]
for number, (preset, name) in enumerate(PATH, 1):  # four nodes in each column
    x, y = window_place(80 + 320 * (number // 4), 20 + 150 * (number % 4))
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
assert arrows() == sorted(["DEFAULT > INTAKE BTN", "INTAKE BTN > INTAKE", "INTAKE > HAS PIECE", "HAS PIECE > HOLD",
                           "HOLD > SCORE BTN", "SCORE BTN > SCORE", "SCORE > SCORED", "SCORED > DEFAULT"]), arrows()

# --- Tutorial 3: set the triggers ---
assert page.inner_text("#problemsBadge") == "1", page.inner_text("#problemsBadge")
node("INTAKE BTN").locator(".node-label").click()
field("Button", "#inspectorContent").select_option(label="Left bumper")
picture("trigger-settings", "#inspectorContent > *")
node("HAS PIECE").locator(".node-label").click()
field("Sensor", "#inspectorContent").select_option(label="PIECE SENSOR")
node("SCORE BTN").locator(".node-label").click()
field("Button", "#inspectorContent").select_option(label="Right bumper")
node("SCORED").locator(".node-label").click()
field("Duration", "#inspectorContent").fill("0.5")
field("Duration", "#inspectorContent").press("Enter")

# --- Tutorial 4: what the robot does in each state ---
tab("Substates")
for state, lift, arm, rollers in (("DEFAULT", "DOWN", "IN", "STOPPED"), ("INTAKE", "DOWN", "OUT", "GRAB"), ("HOLD", None, None, None),
                                  ("SCORE", "UP", "OUT", "SPIT")):
    if lift is None:  # HOLD does the same as DEFAULT
        page.click(f"[aria-label='Copy to {state} from another state']")
        page.locator("#choiceList button", has_text="DEFAULT").click()
        continue
    for subsystem, substate in (("LIFT", lift), ("ARM", arm), ("ROLLERS", rollers)):
        page.select_option(f"select[aria-label='{subsystem} in {state}']", label=substate)
page.wait_for_timeout(1500)
picture("substates")

# --- Tutorial 5: look at it, check it, save it ---
tab("3D Preview")
page.select_option("#previewStatePicker select", label="SCORE")
page.wait_for_timeout(1500)
picture("preview")
assert page.inner_text("#problemsBadge") == "✓", page.inner_text("#problemsBadge")
page.fill("#projectName", "My First Robot")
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
assert problems() == ["Duplicate CAN ID 0 on rio: LIFT, ARM"], problems()

page = open_editor()
for state in ("L1", "L2", "L3", "SCORE L1", "SCORE L2", "SCORE L3"):
    add_state(state)
add_trigger("Controller button", "SCORE")
for _ in range(2):
    page.click("#triggersList > :has([title=SCORE]) .add-to-board")
for level in range(3):
    connect(f"L{level + 1}", ("SCORE", level), f"SCORE L{level + 1}")
for level in range(3):
    drag(node(f"SCORE L{level + 1}").locator(".node-label"), *window_place(620, 80 + 160 * level))
page.click("#fitBtn")
page.mouse.click(*window_place(700, 500))
picture("trigger-copies")

page = open_editor()
for state in ("READY", "SCORE L3", "SCORE L4"):
    add_state(state)
for level in ("L3", "L4"):
    add_trigger("Decision", f"WANT {level}")
    connect("READY", f"WANT {level}", f"SCORE {level}")
for name, x, y in (("READY", 330, 60), ("WANT L3", 180, 200), ("WANT L4", 480, 200), ("SCORE L3", 180, 340), ("SCORE L4", 480, 340)):
    drag(node(name).locator(".node-label"), *window_place(x, y))
page.mouse.click(*window_place(700, 500))
picture("decision", "#board .node")

page = open_editor()
name_machine("ROBOT")
tab("Hardware")
for name in ("ARM", "CLAW"):
    add_motor(name)
tab("Subsystems")
for name in ("ARM", "CLAW"):
    page.fill("#subsystemName", name)
    page.press("#subsystemName", "Enter")
    page.click("text=+ Add substate")
tab("FSM Editor")
for state in ("IDLE", "SCORE"):
    add_state(state)
    node(state).click()
    for subsystem in ("ARM", "CLAW"):
        field(subsystem, "#inspectorContent").select_option(label="SUBSTATE 1")
page.click("#leftSide button[title='Add a state machine']")
page.get_by_role("menuitem", name="Above ROBOT").click()
name_machine("TELEOP")
for state in ("DRIVE", "PLACE"):
    add_state(state)
node("PLACE").click()
field("ROBOT", "#inspectorContent").select_option(label="SCORE")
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
path.locator("[data-param=pathName] input").fill("Left to Reef")
path.locator("[data-param=pathName] input").press("Enter")
page.wait_for_selector("#statusBanner:not(.visible)", state="attached")
picture("swerve-drive")

page.evaluate("""async (text) => {
    const [{ parseSettings, showPaths }, { parsePath }] = [await import("/src/core/robot-paths.ts"), await import("/src/core/path-file.ts")];
    showPaths({ ...parseSettings(null), files: new Map([["Left to Reef", { text, path: parsePath(text), problem: "" }]]) });
}""", (ROOT / "tests" / "Score.path").read_text(encoding="utf-8"))
tab("Paths")
page.click("text=+ Add heading")
page.get_by_label("Heading 1 Robot heading (deg)").fill("60")
page.get_by_label("Heading 1 Robot heading (deg)").press("Enter")
page.get_by_label("New point name").fill("Reef")
page.click("text=+ Add point")
page.click("#pathsList >> text=Left to Reef")
page.click("#pathSettings button:text-is('Waypoint 2')")
picture("paths")

browser.close()
playwright.stop()
print(f"The tutorial works. {len(list(PICTURES.glob('*.jpg')))} pictures are in {PICTURES.relative_to(ROOT)}.")
