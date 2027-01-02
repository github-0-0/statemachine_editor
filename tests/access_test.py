"""Browser test: the editor is readable, and usable without a mouse. Each check starts on a new page.

Run from the project root: python3 tests/access_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
"""
import base64
import json
import re
import sys

sys.dont_write_bytecode = True
from pages import *

LONG_NAME = "SCORE_CORAL_LEVEL_FOUR_LEFT_AA"
LINKED = json.loads(project(("DEFAULT", "state", 100, 20), ("IDLE", "state", 100, 100), ("AT L4", "trigger", 100, 300), ("SCORE", "state", 100, 500), items=[
    {**SUBSYSTEM, "substates": [*SUBSYSTEM["substates"][:2], {"id": "own", "name": "OWN", "source": "custom", "symbol": "own"}],
     "followers": [{"id": "f", "name": "F1", "port": 1, "canBus": "rio", "motorAlignment": "Aligned"}]},  # a conflict
    {"id": "beam", "kind": "sensor", "name": "BEAM", "port": 3, "deviceType": "DIO_DIGITAL_INPUT"},
    {"id": "camera", "kind": "sensor", "name": "CAMERA", "port": 0, "deviceType": "VISION"},
    {"id": "want", "kind": "trigger", "name": "WANT", "source": "template", "templateId": "decision", "params": {}},
    {"id": "spare", "kind": "state", "name": "SPARE", "assignments": {"gone": "gone"}}]))
# Before the state below it, because Tab reaches the nodes in the order of the project.
LINKED["nodes"].insert(3, {"id": "node-want", "itemId": "want", "position": [400, 300], "notSide": None})
LINKED["nodes"][2]["notSide"] = "left"
LINKED["notBlocks"] = [{"id": "not", "position": [400, 100]}]
LINKED = json.dumps(LINKED)


WIDTH, HEIGHT = 1400, 2200  # as tall as the longest tab


def start_tall(text=LINKED):
    """Everything fits, so nothing has to be scrolled into view."""
    start(text)
    page.set_viewport_size({"width": WIDTH, "height": HEIGHT})
    page.add_style_tag(content="*, ::before, ::after { transition: none !important; animation: none !important; }"
                               " ::details-content { transition: none !important; }")
    page.evaluate("for (const el of document.querySelectorAll('details')) el.open = true;")


# A path of a robot project, without its folder.
SHOW_PATH = """async () => {
    const { parseSettings, showPaths, addPath } = await import('./src/core/robot-paths.ts');
    showPaths({ ...parseSettings(null), files: new Map([["Broken", { text: "{", path: null, problem: "It is not valid JSON." }]]) });
    addPath("Left to Reef");
}"""


def show_message(text, *options):
    page.evaluate("async (options) => { (await import('./src/ui/banner.ts')).showBanner(...options); }", [text, *options])


# --- Contrast ---

# Visible texts below a root, with their declared color: where, what, color and minimum contrast.
TEXTS = """(root) => {
    const pixel = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    const opacityOf = (el) => (el ? getComputedStyle(el).opacity * opacityOf(el.parentElement) : 1);
    const colorOf = (css, el) => {
        pixel.clearRect(0, 0, 1, 1);
        pixel.fillStyle = css;
        pixel.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
        let alpha = a / 255;
        return [r, g, b, alpha * opacityOf(el)];
    };
    const found = [];
    const add = (el, text, { left, top, right, bottom }, css) => {
        const [x, y] = [(left + right) / 2, (top + bottom) / 2];
        const hit = document.elementFromPoint(x, y);
        const isBoardText = getComputedStyle(el).pointerEvents === 'none';
        if (!opacityOf(el) || !el.checkVisibility({ visibilityProperty: true })) return; // nobody sees it, like the buttons of a row that is not pointed at
        if (right - left < 2 || el.closest(':disabled, .look-switch') || !(isBoardText || hit === el || el.contains(hit) || hit?.contains(el))) return;
        const { fontSize, fontWeight } = getComputedStyle(el);
        const isLarge = parseFloat(fontSize) >= 24 || (parseFloat(fontSize) >= 18.66 && fontWeight >= 700);
        found.push({ text: text.trim().slice(0, 30), box: [left, top, right, bottom], color: colorOf(css, el), least: isLarge ? 3 : 4.5 });
    };
    const area = document.querySelector(root);
    const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
        const { data, parentElement: el } = walker.currentNode;
        if (!data.trim() || el.closest('option, title, template, script')) continue;
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        const { fill, color } = getComputedStyle(el);
        for (const box of range.getClientRects()) add(el, data, box, el.closest('svg') ? fill : color);
    }
    for (const el of [area, ...area.querySelectorAll('*')]) {
        if (!el.matches('select, input:not([type=checkbox], [type=file])') || !el.checkVisibility()) continue;
        const { left, top, bottom } = el.getBoundingClientRect();
        const box = { left: left + 12, right: left + 40, top: top + 7, bottom: bottom - 7 };
        if (!el.placeholder || el.value) add(el, el.value || 'an empty field', box, getComputedStyle(el).color);
        else add(el, el.placeholder, box, getComputedStyle(el, '::placeholder').color);
    }
    return found;
}"""
# Firefox still draws the underline of transparent text.
HIDE_TEXT = ("*, ::placeholder { -webkit-text-fill-color: transparent !important; text-decoration-color: transparent !important; }"
             " svg text { fill: transparent !important; }")
PIXELS = """const pixelsOf = async (image) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${image}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height);
};"""
# The lowest contrast of each text with the pixels behind it.
CONTRASTS = "async ([texts, image, originX, originY]) => {" + PIXELS + """
    const { data, width, height } = await pixelsOf(image);
    const part = (value) => ((value /= 255) <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    const light = ([r, g, b]) => 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b);
    return texts.map(({ box, color: [r, g, b, alpha] }) => {
        const [left, top, right, bottom] = box.map((side, i) => Math.round(side - (i % 2 ? originY : originX)));
        let lowest = 21;
        let behind = null;
        for (let y = Math.max(top, 0); y < Math.min(bottom, height); y += 2) {
            for (let x = Math.max(left, 0); x < Math.min(right, width); x += 2) {
                const back = [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)];
                const front = [r, g, b].map((value, i) => value * alpha + back[i] * (1 - alpha));
                const [low, high] = [light(front), light(back)].sort((a, b) => a - b);
                if ((high + 0.05) / (low + 0.05) < lowest) [lowest, behind] = [(high + 0.05) / (low + 0.05), back];
            }
        }
        return [lowest, behind];
    });
}"""
unreadable = {}  # text and look: contrast


def measure(scene, root="body"):
    """Notes every text below `root` that is too close to its background, in all four looks."""
    page.wait_for_function("!document.querySelector('.loading-message')")  # it fades in, so its contrast changes
    for theme in ("light", "dark"):
        for style in ("original", "flat"):
            page.evaluate("(look) => Object.assign(document.documentElement.dataset, look)", {"theme": theme, "style": style})
            texts = page.evaluate(TEXTS, root)
            assert texts, f"no text found in {scene}"
            left, top = (min(text["box"][i] for text in texts) for i in (0, 1))
            right, bottom = (max(text["box"][i] for text in texts) for i in (2, 3))
            left, top = max(int(left) - 1, 0), max(int(top) - 1, 0)
            hiding = page.add_style_tag(content=HIDE_TEXT)
            image = page.screenshot(clip={"x": left, "y": top, "width": min(right + 1, WIDTH) - left, "height": min(bottom + 1, HEIGHT) - top})
            hiding.evaluate("el => el.remove()")
            contrasts = page.evaluate(CONTRASTS, [texts, base64.b64encode(image).decode(), left, top])
            for text, (contrast, behind) in zip(texts, contrasts):
                if contrast < text["least"]:
                    unreadable.setdefault((theme, style, scene, text["text"]), (round(contrast, 2), text["color"], behind))


def readable():
    """Every text has the contrast that WCAG AA asks for: its declared color against what is drawn behind it."""
    unreadable.clear()
    start_tall(None)
    measure("an empty board", "#boardGuide")
    start_tall()
    measure("the button that adds a state", "#addStateBtn")
    page.add_style_tag(content=".add-menu { max-height: none !important; }")  # a text cut off at its edge cannot be measured
    page.click("#addTriggerBtn")
    measure("the menu of + Trigger", ".add-menu")
    page.keyboard.press("Escape")
    node("IDLE").click()
    measure("a selected state")
    for name, root in (("tab", ".nav-tab:not(.active)"), ("list button", "#statesList button")):
        page.locator(root).first.hover()
        measure(f"{name} under the pointer", root)
    for name in ("AT L4", "SPARE"):  # on the board, and not
        row = f"#leftSide .board-row:has([title='{name}'])"
        page.click(f"{row} .scrolling-name")
        measure(f"the selected row of {name}", row)
    row_button("#statesList > *", "Rename").click()
    page.keyboard.press("End")  # selected text has other colors
    measure("the row of a state that is renamed", "#statesList")
    page.keyboard.press("Escape")
    click_empty_board()
    node("AT L4").click()
    measure("a selected trigger", "#rightSide")
    click_empty_board()
    measure("the settings of the state machine", "#rightSide")
    tab("problems")
    page.hover("#problemsList button")
    measure("the problems")
    tab("fsm")
    page.click("#toggleLeftSide")
    measure("a collapsed side", "#leftSide")
    tab("assign")
    page.get_by_label("ARM in SCORE").select_option(label="S1")
    measure("the substates table", "#assignView")
    page.click("#assignArea td button")
    measure("a choice", "#choiceDialogue")
    page.keyboard.press("Escape")
    tab("hardware")
    page.evaluate("for (const el of document.querySelectorAll('details')) el.open = true;")
    measure("hardware")
    page.hover(".device-card button >> nth=0")
    measure("a motor's button under the pointer", ".device-card button")
    tab("subsystems")
    page.click("#addSubsystemBtn")
    page.click("text=+ Add follower")
    measure("subsystems")
    page.hover(".hw-list-item.active")
    measure("the open subsystem under the pointer", ".hw-list-item.active")
    page.evaluate(SHOW_PATH)
    tab("paths")
    page.click("#pathsList >> text=Left to Reef")
    page.click("text=+ Add heading")
    measure("a path")
    tab("preview3d")
    measure("the 3D tab", "#preview3dView")
    save_as("robot")
    page.fill("#projectName", "")
    page.mouse.move(700, 1900)
    measure("saves")
    for is_success in (True, False):
        show_message("A message", is_success, True)
        measure("a message", "#statusBanner")
    page.click(".save-project-card >> text=Delete")
    measure("a question", "#confirmDialogue")
    if "--all" in arguments:
        for (theme, style, *where), (contrast, color, behind) in sorted(unreadable.items(), key=lambda entry: entry[1][0]):
            print(contrast, theme, style, where, color, behind)
    worst = sorted((contrast, *where) for where, (contrast, *_) in unreadable.items())
    assert not worst, f"{len(worst)} texts are hard to read, such as {worst[:4]}"


# --- Keyboard ---

FOCUSED = """() => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const areas = '.nav, #leftSide, .workspace, #rightSide, .assign-view, .problems-view, .hw-sidebar, .field-area, .hw-column, .device-card, .device-adder, .saves-shell, .save-project-card, .preview-main, '
        + '.preview-side, .inline-banner';
    const { left, top, right, bottom } = el.getBoundingClientRect();
    return { name: el.id || el.ariaLabel || el.title || el.textContent.trim().slice(0, 30) || el.closest('label')?.textContent || el.value,
        look: `${el.tagName} ${el.type} ${el.className}`, area: [...document.querySelectorAll(areas)].indexOf(el.closest(areas)), box: [left, top, right, bottom] };
}"""
# How much of the width and height is spanned by the pixels that differ.
SPAN = "async (images) => {" + PIXELS + """
    const [one, two] = await Promise.all(images.map(pixelsOf));
    const xs = [];
    const ys = [];
    for (let i = 0; i < one.data.length; i += 4) {
        const difference = [0, 1, 2].reduce((sum, part) => sum + Math.abs(one.data[i + part] - two.data[i + part]), 0);
        if (difference > 60) {
            xs.push((i / 4) % one.width);
            ys.push(Math.floor(i / 4 / one.width));
        }
    }
    const span = (values) => values.reduce((a, b) => Math.max(a, b), 0) - values.reduce((a, b) => Math.min(a, b), 1e6);
    return xs.length ? [span(xs), span(ys)] : [0, 0];
}"""


def ring_is_shown(box):
    left, top = max(box[0] - 6, 0), max(box[1] - 6, 0)
    clip = {"x": left, "y": top, "width": min(box[2] + 6, WIDTH) - left, "height": min(box[3] + 6, HEIGHT) - top}
    shown = page.screenshot(clip=clip)
    hiding = page.add_style_tag(content="* { outline: none !important; }")
    images = [base64.b64encode(image).decode() for image in (shown, page.screenshot(clip=clip))]
    hiding.evaluate("el => el.remove()")
    width, height = page.evaluate(SPAN, images)
    return width >= 0.6 * (box[2] - box[0]) and height >= 0.6 * (box[3] - box[1])


def keyboard():
    """Tab goes through each view in the order that is seen, and every stop shows the focus."""
    def walk(view):
        page.evaluate("document.activeElement.blur()")
        page.locator(".nav-brand").click()  # Tab starts from here
        stops = []
        while len(stops) < 150:
            page.keyboard.press("Tab")
            stop = page.evaluate(FOCUSED)
            if not stop or (stops and stop["name"] == stops[0]["name"] and stop["box"] == stops[0]["box"]):
                break
            before = stops[-1] if stops else stop
            is_next = stop["area"] > before["area"] or (stop["area"] == before["area"] and (
                stop["box"][1] >= before["box"][3] - 2 or (stop["box"][0] >= before["box"][0] and stop["box"][3] > before["box"][1])))
            if stop is not before and not is_next:
                problems.append(f"{view}: {stop['name']} comes after {before['name']}")
            if stop["look"] not in looks and not ring_is_shown(stop["box"]):  # slow, so once for each kind of control
                problems.append(f"{view}: no focus shown on {stop['name']}")
            looks.add(stop["look"])
            stops.append(stop)
        return [stop["name"] for stop in stops]

    problems = []
    looks = set()
    start_tall()
    node("IDLE").click()
    names = walk("fsm")
    assert "theme-toggle" in names and "style-toggle" in names, "Tab does not reach the switches"
    assert {f"Connect {name}" for name in ("state IDLE", "trigger AT L4", "trigger WANT", "state SCORE")} <= {*names}, "Tab does not reach every handle"
    page.click("#toggleLeftSide")
    page.click("#toggleRightSide")
    assert "expandLeftTab" in walk("collapsed"), "Tab does not reach a collapsed side"
    for view in ("assign", "hardware", "subsystems", "paths", "preview3d", "problems", "saves"):
        if view == "saves":
            save_as("robot")
            banner("Project saved")
            show_message("A message", True, True)  # stays, so that the walk always reaches its button
        if view == "paths":
            page.evaluate(SHOW_PATH)
        tab(view)
        assert len(walk(view)) > 8, f"only a few stops in {view}"
    assert not problems, "; ".join(problems[:6])


def connect_by_keyboard():
    """Enter and Space start an arrow and finish it, without a pointer."""
    start(project(("IDLE", "state", 100, 100), ("SEEN", "trigger", 100, 300), ("DONE", "state", 100, 500)))
    kinds = {"IDLE": "state", "SEEN": "trigger", "DONE": "state"}
    button = lambda name: page.get_by_role("button", name=f"Connect {kinds[name]} {name}", exact=True)
    waiting = lambda: page.locator("#board .pulse").all_text_contents()
    ends = lambda: [(a["startNodeId"], a["endNodeId"]) for a in json.loads(snapshot())["arrows"]]
    button("IDLE").focus()
    before = snapshot()
    page.keyboard.press("Enter")
    assert waiting() == ["IDLE"] and button("IDLE").get_attribute("aria-pressed") == "true", "Enter does not start an arrow"
    page.keyboard.press("Tab")
    page.keyboard.press("Enter")
    assert ends() == [("node-1", "node-2")] and not waiting(), f"Enter does not finish it: {ends()}, {waiting()}"
    page.keyboard.press("Space")
    page.keyboard.press("Tab")
    page.keyboard.press("Space")
    assert ends() == [("node-1", "node-2"), ("node-2", "node-3")] and not waiting(), f"Space does not finish it: {ends()}, {waiting()}"
    page.keyboard.press("Space")
    page.keyboard.press("Space")
    assert not waiting() and button("DONE").get_attribute("aria-pressed") is None, "the node it waits at does not end it"
    page.keyboard.press("Enter")
    page.keyboard.press("Escape")
    assert not waiting() and len(ends()) == 2, "Escape does not end it"
    for key in ("Enter", "Space"):
        for expected in (["DONE"], []):
            for _ in range(4):  # held down, so the key repeats
                page.keyboard.down(key)
            page.keyboard.up(key)
            assert waiting() == expected, f"holding {key} gives {waiting()}, not {expected}"
    for left in (1, 0):
        page.keyboard.press("ControlOrMeta+z")
        assert len(ends()) == left, "each arrow is not one undo step"
        assert page.evaluate("document.activeElement.ariaLabel") == "Connect state DONE", "undo moved the focus"
    assert snapshot() == before, "something is left after undo"


def switches():
    start()
    page.set_viewport_size({"width": 1366, "height": 768})
    assert page.locator("#nav").bounding_box()["height"] < 50, "the header takes two lines on a small laptop"
    tab("hardware")  # they are in the header, so they work on every tab
    assert page.is_visible(".guide-link"), "the guide cannot be reached from the Hardware tab"
    for switch, read in (("#theme-toggle", "theme"), ("#style-toggle", "style")):
        look = lambda: page.evaluate("(name) => document.documentElement.dataset[name]", read)
        page.focus(switch)
        page.keyboard.press("Space")
        first = look()
        page.keyboard.press("Space")
        assert look() != first, f"Space does not work on {switch}"
        page.click(f"label:has({switch})")
        assert look() == first, f"clicking {switch} does not work"


def flat_by_default():
    style = lambda: page.evaluate("document.documentElement.dataset.style")
    start()
    assert style() == "flat" and page.is_checked("#style-toggle"), "the style is not flat at first"
    page.click("label:has(#style-toggle)")
    reload_page()
    assert style() == "original" and not page.is_checked("#style-toggle"), "a reload forgets the chosen style"


# --- Names ---

def control_names():
    """The role and accessible name of every control on screen."""
    lines = page.locator("body").aria_snapshot().splitlines()
    pattern = r"\s*- '?(button|textbox|spinbutton|combobox|checkbox)(?: \"((?:[^\"\\]|\\.)*)\")?"
    return [(match[1], match[2] or "") for match in (re.match(pattern, line) for line in lines) if match]


def names_of_controls():
    """Every control has a name in words, and buttons in a list say which item they act on."""
    def check(*expected):
        found = control_names()
        bad = [entry for entry in found if not re.search(r"\w{2}", entry[1])]
        assert not bad, f"controls without a name: {bad}"
        missing = set(expected) - {name for _, name in found}
        assert not missing, f"no control is called {missing}, only {found}"
        buttons = [name for role, name in found if role == "button"]
        twice = {name for name in buttons if buttons.count(name) > 1}
        assert not twice, f"several buttons are called {twice}"

    start_tall()
    node("IDLE").click()
    check("Connect state IDLE", "Connect trigger AT L4", "Rename state IDLE", "Delete state IDLE", "Rename trigger AT L4",
          "Add state SPARE to board", "Add another copy of trigger AT L4 to the board", "+ State", "+ Trigger", "Dark mode")
    page.click("#addStateBtn")
    check("Name of the new state", "Add state")
    page.click("#addTriggerBtn")
    check("Controller button", "Custom code", "NOT block")
    choose("Custom code")
    check("Name of the new trigger", "Add trigger")
    page.keyboard.press("Escape")
    row_button("#statesList > *", "Rename").click()
    check("New name for IDLE", "Save new name", "Cancel renaming")
    page.keyboard.type("ready")
    page.keyboard.press("Enter")
    check("Rename state READY", "Delete state READY", "Connect state READY")
    tab("assign")
    check("ARM in READY", "Copy to READY from another state", "Remove the deleted subsystem from SPARE")
    tab("hardware")
    page.evaluate("for (const el of document.querySelectorAll('details')) el.open = true;")
    check("Name of motor F1", "Delete motor F1", "New motor name", "Delete sensor BEAM", "Sensor type", "New sensor name",
          "Gains (slot 0) kP", "Reset Gains (slot 0) kP", "Reset group Gains (slot 0)")
    tab("subsystems")
    check("Rename subsystem ARM", "Subsystem type", "New subsystem name", "Edit the motor of Leader", "Delete Follower 1",
          "Name of S1", "Template of S1", "Delete S1")
    tab("preview3d")
    check()
    assert page.locator("#preview3dView").get_by_role("img", name="3D preview").count() == 1, "the 3D view has no role"
    save_as("robot")
    save_as("robot two")
    check("Load robot", "Rename robot two", "Duplicate robot", "Delete robot two", "Project name", "NEW PROJECT")
    rename_card("robot", "arm")
    check("Load arm", "Delete arm")
    tab("fsm")
    page.click("#addTriggerBtn")
    choose("Custom code")
    assert page.get_by_role("dialog", name="Add to the board").locator("input:focus").count() == 1, "the menu does not start in its field"


def headings():
    """Every section has a heading, and the page title shows the project and unsaved changes."""
    start()
    for view, expected in (("fsm", {"States & Triggers", "Inspector"}), ("assign", {"Substate of each subsystem in each state"}), ("saves", {"Saved in This Browser"}),
                           ("hardware", {"Motors (TalonFX)", "Sensors"}), ("subsystems", {"SUBSYSTEMS"}), ("preview3d", {"Robot model"})):
        tab(view)
        found = {text.strip().lower() for text in page.locator("h1:visible, h2:visible").all_text_contents()}
        missing = {text for text in expected if text.lower() not in found}
        assert not missing and page.get_by_role("heading", level=1, name="Monophonic").count() == 1, f"{view} has no heading for {missing}"
    title = lambda: page.title()
    assert title().startswith("Untitled Project"), f"the title is '{title()}'"
    edit("idle")
    assert title().startswith("* Untitled Project"), f"the title is '{title()}' after an edit"
    save_as("robot")
    wait_until(lambda: title().startswith("robot"), "the title does not follow a save")
    rename_card("robot", "arm")
    wait_until(lambda: title().startswith("arm"), "the title does not follow a rename")
    page.fill("#projectName", "typed")
    assert title().startswith("* typed"), "the title does not follow the name field"


# --- Layout ---

def message_place():
    """A message leaves the header free, however narrow the window is, and a success also the zoom buttons."""
    start()
    for text in ("Short.", "A long message about a file that could not be read. " * 4):
        show_message(text, False, True)
        for width in (600, 700, 800, 911, 1100, 1400):
            page.set_viewport_size({"width": width, "height": 700})
            message, header = (page.locator(selector).bounding_box() for selector in ("#statusBanner", "#nav"))
            assert message["y"] >= header["y"] + header["height"], f"it covers the header at {width}px"
            assert message["x"] >= 0 and message["x"] + message["width"] <= width, f"it does not fit at {width}px"
            for button in page.locator("#nav > :not(#statusBanner) button").all():
                box = button.bounding_box()
                assert box["y"] + box["height"] <= message["y"], f"it covers a header button at {width}px"
        show_message(text, True, True)
        for width in (600, 1100, 1330, 1331, 1366, 1920):
            page.set_viewport_size({"width": width, "height": 768})
            message, zoom = (page.locator(selector).bounding_box() for selector in ("#statusBanner", "#zoomControls"))
            assert message["x"] + message["width"] < zoom["x"] or message["y"] + message["height"] < zoom["y"], f"it covers the zoom buttons at {width}px"


def reduced_motion():
    start(TWO_NODES)
    page.emulate_media(reduced_motion="reduce")
    before = node("IDLE").evaluate("el => getComputedStyle(el).filter")
    node("IDLE").click()
    style = node("IDLE").evaluate("el => { const { animationName, filter } = getComputedStyle(el); return [animationName, filter]; }")
    assert style[0] == "none", "a waiting node still pulses"
    assert style[1] != before, "a waiting node does not look different"
    seconds = page.locator(".side").first.evaluate("el => getComputedStyle(el).transitionDuration")
    assert seconds == "0s", "the side panels still slide"


def long_names():
    """A long name without spaces leaves the inspector's dropdowns usable."""
    start(project(("IDLE", "state", 100, 100), items=[{**SUBSYSTEM, "name": LONG_NAME},
        {"id": "beam", "kind": "sensor", "name": LONG_NAME * 2, "port": 3, "deviceType": "DIO_DIGITAL_INPUT"},
        {"id": "ask", "kind": "trigger", "name": LONG_NAME * 3, "source": "template", "templateId": "decision", "params": {}}]))
    node("IDLE").click()
    dropdown = page.locator("#inspectorContent select")
    side, box = page.locator("#inspectorContent").bounding_box(), dropdown.bounding_box()
    assert box["width"] >= 100 and box["x"] + box["width"] <= side["x"] + side["width"], f"the dropdown is at {box}"
    fits = lambda area: page.locator(area).evaluate("el => el.scrollWidth <= el.clientWidth")
    for view, area in (("fsm", "#inspectorContent"), ("hardware", "#hardwareView"), ("subsystems", "#subsystemPane .hw-column >> nth=0"), ("preview3d", "#previewSetup")):
        tab(view)
        assert fits(area), f"{view} must be scrolled sideways"
    tab("subsystems")
    assert fits("#subsystemsView .hw-sidebar"), "the list of subsystems must be scrolled sideways"
    tab("fsm")
    dropdown.select_option(label="S1")
    assert item("IDLE")["assignments"] == {"arm": "s1"}, "choosing a substate does not work"


def narrow_hardware():
    """In a narrow window, the labels of motors and subsystems still break between words only."""
    start(LINKED)
    for view in ("hardware", "subsystems"):
        tab(view)
        page.evaluate("for (const el of document.querySelectorAll('.view-panel.active details')) el.open = true;")
        for width in (600, 683, 1101):
            page.set_viewport_size({"width": width, "height": 768})
            count, broken = page.evaluate("""() => {
                const words = [];
                for (const label of document.querySelectorAll('.view-panel.active label')) {
                    const text = label.firstChild;
                    for (const { 0: word, index } of text.data.matchAll(/\\S+/g)) {
                        const range = document.createRange();
                        range.setStart(text, index);
                        range.setEnd(text, index + word.length);
                        words.push([word, new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size]);
                    }
                }
                return [words.length, words.filter(([, lines]) => lines > 1).map(([word]) => word)];
            }""")
            assert count > 15 and not broken, f"{len(broken)} of {count} words are broken at {width}px in {view}, such as {broken[:4]}"


run([
    ("readable text", readable),
    ("keyboard", keyboard),
    ("connecting by keyboard", connect_by_keyboard),
    ("switches", switches),
    ("flat by default", flat_by_default),
    ("names of controls", names_of_controls),
    ("headings and title", headings),
    ("place of messages", message_place),
    ("reduced motion", reduced_motion),
    ("long names", long_names),
    ("narrow hardware", narrow_hardware),
])
