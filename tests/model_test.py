"""Browser test: a robot model loads from files, moves with the subsystems linked to it, and is remembered.

Run from the project root: python3 tests/model_test.py [firefox] [--shots FOLDER]  (needs Playwright)
"""
import io
import json
import math
import pathlib
import struct
import sys
import time
import zipfile

from playwright.sync_api import sync_playwright

from server import serve

arguments = sys.argv[1:]
SHOTS = pathlib.Path(arguments.pop(arguments.index("--shots") + 1)) if "--shots" in arguments else None
BROWSER = next((name for name in arguments if not name.startswith("--")), "chromium")


def box_corners(size, center):
    """Flat-shaded triangles of a box: positions and normals."""
    points, normals = [], []
    for axis in range(3):
        for side in (-1, 1):
            corners = []
            for u, v in ((-1, -1), (1, -1), (1, 1), (-1, -1), (1, 1), (-1, 1)):
                corner = [0, 0, 0]
                corner[axis], corner[(axis + 1) % 3], corner[(axis + 2) % 3] = side, u * side, v
                corners.append([center[i] + corner[i] * size[i] / 2 for i in range(3)])
            points += corners
            normals += [[side if i == axis else 0 for i in range(3)]] * 6
    return points, normals


def make_glb(nodes, boxes, **extra):
    """A .glb with one mesh per (size, center) box, all with the same material."""
    data, views, accessors, meshes = b"", [], [], []
    for size, center in boxes:
        points, normals = box_corners(size, center)
        for vectors in (points, normals):
            views.append({"buffer": 0, "byteOffset": len(data), "byteLength": 12 * len(vectors)})
            accessors.append({"bufferView": len(views) - 1, "componentType": 5126, "count": len(vectors), "type": "VEC3",
                              "min": [min(v[i] for v in vectors) for i in range(3)], "max": [max(v[i] for v in vectors) for i in range(3)]})
            data += b"".join(struct.pack("<3f", *v) for v in vectors)
        meshes.append({"primitives": [{"attributes": {"POSITION": len(accessors) - 2, "NORMAL": len(accessors) - 1}, "material": 0}]})
    contents = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": nodes, "meshes": meshes,
                "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [0.1, 0.3, 0.8, 1]}}],
                "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(data)}], **extra}
    text = json.dumps(contents).encode()
    text += b" " * (-len(text) % 4)
    chunks = struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(data), 0x004E4942) + data
    return struct.pack("<III", 0x46546C67, 2, 12 + len(chunks)) + chunks


# The frame is at half scale, so its children have doubled numbers. At rest the arm's own origin is at
# (0.25, 0.8, 0), and it turns about (0, 0.8, 0).
NODES = [
    {"name": "Frame", "mesh": 0, "scale": [0.5, 0.5, 0.5], "children": [1, 3]},
    {"name": "Elevator Stage.1", "mesh": 1, "translation": [0, 0.8, 0], "children": [2]},
    {"name": "Arm", "mesh": 2, "translation": [0.5, 0.8, 0]},
    {"name": "Roller", "mesh": 3, "translation": [-0.8, 0.5, 0]},
]
BOXES = [((2, 0.2, 1.4), (0, 0, 0)), ((0.5, 1.4, 0.5), (0, 0, 0)), ((1.2, 0.2, 0.2), (0, 0, 0)), ((0.3, 0.3, 1), (0, 0, 0))]
JOINTS = [
    {"name": "elevator", "node": "Elevator Stage.1", "motion": "linear", "axis": [0, 1, 0], "limits": [0, 1.2]},
    {"name": "arm", "node": "Arm", "motion": "rotational", "axis": [0, 0, 1], "pivot": [0, 0.8, 0], "limits": [-90, 90]},
    {"name": "roller", "node": "Roller", "motion": "rotational", "axis": [0, 0, 1], "pivot": [-0.4, 0.25, 0]},
]
GLB = make_glb(NODES, BOXES)


def model_json(joints=JOINTS):
    return json.dumps({"format": "monophonic-robot-model", "version": 1, "joints": joints}).encode()


def substate(name, setpoint):
    return {"id": name, "name": name, "source": "template", "templateId": "talonfx.position_voltage",
            "params": {"setpoint": setpoint, "slot": 0, "enableFOC": False, "feedforward": 0}}


def subsystem(name, port, unit, *substates):
    return {"id": name, "kind": "subsystem", "name": name, "port": port, "canBus": "rio", "unitBasis": unit,
            "followers": [], "substates": list(substates), "config": {}}


PROJECT = json.dumps({
    "format": "monophonic-project", "version": 3, "arrows": [], "notBlocks": [],
    "items": [subsystem("LIFT", 1, "m", substate("UP", 0.5), substate("FAR", 5)), subsystem("ARM", 2, "deg", substate("OUT", 90)),
              subsystem("SPARE", 3, "deg", substate("ON", 10)),
              {"id": "s", "kind": "state", "name": "DEFAULT", "assignments": {"LIFT": "UP", "ARM": "OUT"}}],  # the 3D tab shows it first
    "nodes": [{"id": "n", "itemId": "s", "position": [200, 200], "notSide": None}],
})
NO_WEBGL = """const original = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    return type.startsWith('webgl') ? null : original.call(this, type, ...rest);
};"""
NO_STORAGE = "IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); };"


def velocity(name, setpoint):
    return {**substate(name, setpoint), "templateId": "talonfx.velocity_voltage"}


def project(states, *subsystems):
    return json.dumps({"format": "monophonic-project", "version": 3, "arrows": [], "notBlocks": [], "nodes": [], "items": [
        *subsystems, *({"id": name, "kind": "state", "name": name, "assignments": assignments} for name, assignments in states.items())]})


TURNING = project({"ON": {"TURRET": "TEN", "WHEEL": "FAST"}, "SLOW": {"WHEEL": "CALM"}},
                  subsystem("TURRET", 1, "rot", substate("TEN", 10)),
                  subsystem("WHEEL", 2, "rot_rpm", velocity("FAST", 5000), velocity("CALM", 30)), subsystem("OTHER", 3, "deg"))
STATE = "#previewStatePicker select"


ADDRESS = serve()
errors, failures, requests = [], [], []


class Editor:
    """One page with the test project open."""

    def __init__(self, browser, script=None, project=None, **options):
        self.page = browser.new_context(viewport={"width": 1400, "height": 900}, **options).new_page()
        self.page.set_default_timeout(10000)  # Firefox can be slow when the computer is busy
        self.page.on("pageerror", lambda error: errors.append(str(error)))
        self.page.on("request", lambda request: requests.append(request.url))
        if script:
            self.page.add_init_script(script)
        self.open(project or PROJECT)

    def open(self, project=PROJECT):
        self.page.goto(f"{ADDRESS}/idx.html", timeout=20000)
        self.page.set_input_files("#projectImportFile", files=[
            {"name": "robot.mono.json", "mimeType": "application/json", "buffer": project.encode()}])
        self.banner('Loaded "robot')  # or "robot 2", if this browser has another one

    def tab(self, name):
        self.page.click(f"[data-view-tab={name}]")

    def snapshot(self):
        return self.page.evaluate("async () => (await import('./src/core/project.ts')).serializeGraph()")

    def project_state(self):
        """Everything that loading a model must leave alone."""
        return [self.snapshot(), self.page.is_enabled("#undoBtn"), self.page.is_enabled("#redoBtn"),
                self.page.is_visible("#projectDirtyBadge")]

    def choose(self, *files):
        self.page.evaluate("document.getElementById('statusBannerText').textContent = ''")
        self.page.set_input_files("#robotModelFiles", files=[
            {"name": name, "mimeType": "application/octet-stream", "buffer": data} for name, data in files])

    def banner(self, text):
        until(lambda: text in self.page.text_content("#statusBannerText"),
              lambda: f"no message with '{text}': {self.page.text_content('#statusBannerText')}")

    def load(self, name="robot.glb", glb=GLB, joints=JOINTS):
        self.choose((name, glb), ("robot-model.json", model_json(joints)))
        self.banner(f'Loaded "{name}"')

    def confirm(self):
        """Answers yes if there is a question, such as about replacing a project."""
        if self.page.is_visible("#confirmDialogue"):
            self.page.click("#confirmOkBtn")

    def save(self, name="robot"):
        """Saves the project, and waits until its robot model is stored too."""
        self.page.evaluate("document.getElementById('statusBannerText').textContent = ''")
        self.page.fill("#projectName", name)
        self.page.click("#saveProjectBtn")
        self.confirm()
        self.banner("Project saved")
        until(lambda: not self.page.is_visible("#projectDirtyBadge"), "the project still counts as unsaved")

    def import_file(self, name, content):
        self.page.evaluate("document.getElementById('statusBannerText').textContent = ''")
        self.page.set_input_files("#projectImportFile", files=[
            {"name": name, "mimeType": "application/octet-stream", "buffer": content}])
        until(lambda: self.page.is_visible("#confirmDialogue") or "Loaded" in self.page.text_content("#statusBannerText"), "the file was not read")
        self.confirm()
        self.banner("Loaded")

    def export(self):
        self.tab("saves")
        with self.page.expect_download() as download:
            self.page.click("#exportFileBtn")
        return pathlib.Path(download.value.path()).read_bytes()

    def model_name(self):
        return self.page.inner_text("#robotModelName")

    def status(self, place="#preview3dView"):
        return self.page.inner_text(f"{place} .preview-status")

    def joint(self, name):
        return self.page.locator("#previewSetup .subsystem", has=self.page.locator(f"h3:text-is('{name}')")).locator(
            "label:has-text('Part') select")

    def link(self, name, joint):
        self.joint(name).select_option(joint)

    def parts(self):
        """Where each joint's part is on screen, and its color."""
        return self.page.evaluate("""async () => {
            const robot = (await import('./src/views/preview-view.ts')).loadedRobot();
            return robot && Object.fromEntries([...robot.parts].map(([name, { node }]) =>
                [name, [node.matrixWorld.elements.slice(12, 15), node.material.color.getHexString()]]));
        }""")

    def at(self, **expected):
        def close():
            parts = self.parts()
            return parts and all(abs(a - b) < 0.002 for name, point in expected.items() for a, b in zip(parts[name][0], point))
        until(close, lambda: f"the parts are not at {expected}: {self.parts()}")

    def drawn(self, place="#preview3dView"):
        """How much of the 3D view the model fills, and how many pixels touch the view's edge."""
        return self.page.evaluate("""async (place) => {
            (await import('./src/views/preview-view.ts')).refreshPreview();
            await new Promise(requestAnimationFrame); // right after the 3D view has drawn
            const copy = new OffscreenCanvas(100, 100);
            const context = copy.getContext('2d');
            context.drawImage(document.querySelector(`${place} canvas`), 0, 0, 100, 100);
            const { data } = context.getImageData(0, 0, 100, 100);
            let filled = 0, edge = 0;
            for (let n = 0; n < 10000; n++) {
                const x = n % 100, y = Math.floor(n / 100);
                if (!data[n * 4 + 3]) continue;
                filled++;
                if (!x || !y || x === 99 || y === 99) edge++;
            }
            return [filled / 10000, edge];
        }""", place)

    def camera(self):
        return self.page.evaluate("""async () => {
            const camera = (await import('./src/views/preview-view.ts')).previewCamera();
            return [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.near, camera.far].map((n) => Number(n.toFixed(6)));
        }""")

    def values(self):
        """Where each subsystem's joint is drawn now, once the 3D view has started."""
        def read():
            return self.page.evaluate("async () => (await import('./src/views/preview-view.ts')).previewInfo().values")
        until(read, "the 3D view did not start")
        return read()

    def update(self, id, fields):
        self.page.evaluate("async ([id, fields]) => (await import('./src/core/store.ts')).update(id, fields)", [id, fields])

    def turn(self, **degrees):
        """Moves joints by their offsets and waits until they stand still."""
        for id, offset in degrees.items():
            self.update(id, {"visualization": {"jointName": id, "offset": offset}})
        until(lambda: all(abs(self.values()[id] - math.radians(offset)) < 0.001 for id, offset in degrees.items()),
              lambda: f"the joints are not at {degrees}: {self.values()}")

    def frames(self, action="", count=30):
        """Runs an action, and returns the joints and the camera in the frames after it, with the time drawn so far."""
        return self.page.evaluate("""async ([action, count]) => {
            const { previewInfo, previewCamera } = await import('./src/views/preview-view.ts');
            const store = await import('./src/core/store.ts');
            await new Function('store', action)(store);
            const seen = [];
            let time = 0, last = null;
            while (seen.length < count) {
                const now = await new Promise(requestAnimationFrame);
                if (last !== null) time += Math.min(0.05, (now - last) / 1000); // a slow frame counts as 50 ms in the 3D view
                last = now;
                seen.push({ time, camera: previewCamera().position.toArray().join(), ...previewInfo().values });
            }
            return seen;
        }""", [action, count])

    def colors(self):
        return {name: color for name, (_, color) in self.parts().items()}


def until(condition, message, seconds=5):
    end = time.monotonic() + seconds
    while not condition():
        if time.monotonic() > end:
            raise AssertionError(message() if callable(message) else message)
        time.sleep(0.03)


def check(label, action):
    try:
        action()
    except Exception as error:
        failures.append(f"{label}: {str(error).splitlines()[0]}")


with sync_playwright() as playwright:
    browser = getattr(playwright, BROWSER).launch()
    editor = Editor(browser)
    page = editor.page

    REST = {"elevator": (0, 0.4, 0), "arm": (0.25, 0.8, 0), "roller": (-0.4, 0.25, 0)}
    SCORE = {"elevator": (0, 0.9, 0), "arm": (0, 1.55, 0), "roller": (-0.4, 0.25, 0)}

    def load_model():
        assert not any("/vendor/three" in url for url in requests), "Three.js was loaded before a preview was needed"
        editor.tab("preview3d")
        page.wait_for_selector("#preview3dView canvas")
        if SHOTS:
            page.wait_for_timeout(1000)
            page.screenshot(path=SHOTS / "placeholder.png")
        assert "placeholder" in editor.model_name() and not page.is_visible("#removeRobotBtn"), "a model is loaded at first"
        assert editor.joint("ARM").count() == 0, "joints can be linked without a model"
        before = editor.project_state()
        editor.load()
        assert editor.project_state()[:3] == before[:3], "loading a model changed the project or its history"
        assert page.is_visible("#projectDirtyBadge"), "a loaded model does not count as unsaved"
        assert editor.model_name() == "robot.glb" and page.is_visible("#removeRobotBtn"), "the model's name is not shown"
        assert "ARM: OUT, Not linked to a part" in editor.status(), editor.status()
        assert page.locator("#preview3dView .is-uncertain").count() == 3, "unlinked subsystems are not marked"
        editor.at(**REST)

    check("load a model", load_model)

    def link_joints():
        before = editor.snapshot()
        editor.link("ARM", "arm")
        after = editor.snapshot()
        assert json.loads(after)["items"][1]["visualization"] == {"jointName": "arm"}, "the joint is not stored"
        editor.at(elevator=REST["elevator"], arm=(0, 1.05, 0))
        page.click("#undoBtn")
        assert editor.snapshot() == before, "one undo did not unlink it"
        editor.at(**REST)
        page.click("#redoBtn")
        assert editor.snapshot() == after, "redo did not link it"
        editor.link("LIFT", "elevator")
        editor.at(**SCORE)  # the arm follows the elevator it is attached to
        assert editor.drawn()[1] == 0, "a raised part is out of view"
        page.select_option("#previewStatePicker select", "")
        editor.at(**REST)
        page.select_option("#previewStatePicker select", "s")
        editor.at(**SCORE)

    check("link joints", link_joints)

    def setup_cards():
        card = page.locator("#previewSetup .subsystem").nth(1)
        assert "Motion" not in card.inner_text() and "Axis" not in card.inner_text(), "a linked joint still asks how it moves"
        scale = card.locator("label:has-text('Scale') input")
        scale.fill("0.5")
        scale.blur()
        assert json.loads(editor.snapshot())["items"][1]["visualization"] == {"jointName": "arm", "scale": 0.5}, "an edit lost the joint"
        editor.at(arm=(0.25 * 0.5 ** 0.5, 1.3 + 0.25 * 0.5 ** 0.5, 0))
        page.click("#undoBtn")
        assert "arm (used by ARM)" in editor.joint("SPARE").text_content(), "a used joint is not marked"
        editor.link("SPARE", "arm")
        assert 'SPARE: Part "arm" is already used by ARM' in editor.status(), editor.status()
        editor.link("SPARE", "")
        assert "visualization" not in json.loads(editor.snapshot())["items"][2] or \
            json.loads(editor.snapshot())["items"][2]["visualization"] == {}, "unlinking left the joint name"
        assert "SPARE: Not linked to a part" in editor.status(), editor.status()

    check("setup cards", setup_cards)

    def link_to_part():
        """Where a subsystem has no part, its line in a preview goes to the setting for it."""
        assert page.locator("#preview3dView .preview-status a").all_text_contents() == ["SPARE: Not linked to a part"], "wrong links"
        before = editor.snapshot()
        for view in ("assign", "preview3d"):
            editor.tab(view)
            page.locator(".view-panel.active").get_by_role("link", name="SPARE").click()
            assert page.is_visible("#preview3dView"), f"the link in {view} does not open the 3D Preview tab"
            until(lambda: editor.joint("SPARE").evaluate("el => el === document.activeElement"), f"the link in {view} does not go to the part")
        assert editor.snapshot() == before, "the link changes the project"

    check("link to the part", link_to_part)
    if SHOTS:
        page.wait_for_timeout(300)
        page.screenshot(path=SHOTS / "model.png")

    def other_places():
        editor.tab("fsm")
        page.locator("#board .node", has_text="DEFAULT").click()
        page.wait_for_selector("#inspectorContent canvas")
        assert "LIFT: UP, 0.5 m" in editor.status("#inspectorContent"), "wrong status in the inspector"
        assert "SPARE: Not linked" in editor.status("#inspectorContent"), "the inspector ignores the model"
        editor.at(**SCORE)
        plain = editor.colors()["arm"]

        editor.tab("subsystems")
        page.locator(".hw-list-item .hw-item-name", has_text="LIFT").click()
        page.wait_for_selector("#subsystemPane canvas")
        editor.at(elevator=SCORE["elevator"], arm=(0.25, 1.3, 0))
        colors = editor.colors()
        assert colors["elevator"] != plain and colors["elevator"] != colors["arm"], f"the part does not stand out: {colors}"
        assert colors["arm"] == colors["roller"] != plain, f"the rest is not dimmed: {colors}"
        if SHOTS:
            page.wait_for_timeout(300)
            page.screenshot(path=SHOTS / "model_editor.png")
        arm = page.locator("#subsystemPane [data-key=others] label", has_text="ARM").locator("select")
        arm.select_option(label="OUT")
        editor.at(**SCORE)
        arm.select_option(label="At rest")
        editor.at(elevator=SCORE["elevator"], arm=(0.25, 1.3, 0))
        page.locator("#subsystemPane .substate-editor-row").nth(1).locator("[data-param=setpoint] input").click()
        assert "past the joint's limit" in editor.status("#subsystemPane"), "no warning at the limit"
        editor.at(elevator=(0, 1.6, 0))
        assert editor.drawn("#subsystemPane")[1] == 0, "a part at its limit is out of view"
        page.locator(".hw-list-item .hw-item-name", has_text="SPARE").click()
        assert "SPARE: ON, Not linked to a part" in editor.status("#subsystemPane"), editor.status("#subsystemPane")
        until(lambda: set(editor.colors().values()) == {plain}, "an unlinked subsystem dims the robot")
        page.click("#subsystemPane button[title='Delete substate']")
        assert "Not linked to a part" in editor.status("#subsystemPane"), "having no substates hides the unlinked message"
        page.click("#undoBtn")
        editor.tab("preview3d")
        editor.at(**SCORE)
        assert set(editor.colors().values()) == {plain}, "the 3D tab kept the editor's colors"

    check("all preview places", other_places)

    def bad_files():
        good = ("robot-model.json", model_json())
        before = editor.project_state()
        page.evaluate("async () => { window.current = (await import('./src/views/preview-view.ts')).loadedRobot(); }")
        renamed = [{**JOINTS[0], "node": "Elevator_Stage1"}]
        twice = [*NODES[:3], {**NODES[3], "name": "Arm"}]
        cases = [
            ([("robot.glb", GLB)], "robot-model.json is missing"),
            ([good], ".glb is missing"),
            ([("a.glb", GLB), ("b.glb", GLB), good], "more than one .glb"),
            ([("robot.glb", GLB), ("bad.json", b"{")], "bad.json could not be used. It is not valid JSON"),
            ([("robot.glb", GLB), ("bad.json", b"{}")], "not a Monophonic robot model"),
            ([("bad.glb", b"solid robot" * 9), good], "bad.glb could not be used. It is not a .glb file"),
            ([("bad.glb", GLB[:-50]), good], "incomplete"),
            ([("robot.glb", GLB), ("robot-model.json", model_json(renamed))], 'no part named "Elevator_Stage1"'),
            ([("bad.glb", make_glb(twice, BOXES)), good], '2 parts named "Arm"'),
            ([("bad.glb", make_glb(NODES, BOXES, images=[{"uri": "https://example.com/a.png"}])), good], "needs other files"),
            ([("bad.glb", make_glb(NODES, BOXES, extensionsUsed=["KHR_draco_mesh_compression"])), good], "compressed"),
        ]
        for files, message in cases:
            editor.choose(*files)
            editor.banner(message)
            kept = page.evaluate("async () => window.current === (await import('./src/views/preview-view.ts')).loadedRobot()")
            assert kept and editor.model_name() == "robot.glb", f"the model was replaced: {message}"
        assert editor.project_state() == before, "a bad model changed the project"
        editor.load("robot.glb")  # the same file again after an error

    check("bad files", bad_files)

    def missing_joint():
        editor.choose(("small.glb", GLB), ("robot-model.json", model_json(JOINTS[:1])))
        editor.banner('Loaded "small.glb"')
        assert 'ARM: OUT, Part "arm" is not in the robot model' in editor.status(), editor.status()
        assert editor.joint("ARM").input_value() == "arm", "the missing joint was dropped"
        assert "Missing: arm" in editor.joint("ARM").text_content(), "the missing joint is not marked"

    check("missing joint", missing_joint)

    def reload_page():
        editor.save()
        linked = editor.snapshot()
        before = len(requests)
        editor.open(linked)
        page.wait_for_timeout(200)
        assert not any("/vendor/three" in url for url in requests[before:]), "Three.js was loaded for a stored model before a preview"
        editor.tab("preview3d")
        until(lambda: editor.model_name() == "small.glb", "the model was not remembered")
        editor.at(elevator=SCORE["elevator"])

    check("reload", reload_page)

    def last_action_wins():
        for name in ("first.glb", "second.glb"):
            editor.choose((name, GLB), ("robot-model.json", model_json()))
        editor.banner('Loaded "second.glb"')
        editor.save()
        editor.open()
        editor.tab("preview3d")
        until(lambda: editor.model_name() == "second.glb", "the last model was not stored")
        before = editor.project_state()
        editor.choose(("third.glb", GLB), ("robot-model.json", model_json()))
        page.click("#removeRobotBtn")
        until(lambda: "placeholder" in editor.model_name() and not page.is_visible("#removeRobotBtn"), "the model was not removed")
        assert editor.project_state()[:3] == before[:3], "removing a model changed the project"
        assert "ARM: OUT, 90 deg" in editor.status() and editor.joint("ARM").count() == 0, "the placeholder is not back"
        editor.save()
        editor.open()
        editor.tab("preview3d")
        page.wait_for_function("async () => (await import('./src/views/preview-view.ts')).previewInfo().values")
        assert "placeholder" in editor.model_name() and editor.parts() is None, "the removed model came back"

    check("last action wins", last_action_wins)

    def broken_storage():
        """Also the one model that the browser kept for all projects before they had their own."""
        page.evaluate("""async () => {
            const { SHARED_MODEL, writeStoredModel } = await import('./src/preview/model-storage.ts');
            await writeStoredModel(SHARED_MODEL, { name: 'old.glb', glb: new ArrayBuffer(9), json: '{}' });
            localStorage.clear();
            sessionStorage.clear();
        }""")
        editor.open()
        editor.tab("preview3d")
        editor.banner("stored robot model could not be read")
        assert "old.glb" in editor.model_name(), "the unreadable model is not named"
        page.wait_for_selector("#preview3dView canvas")
        page.click("#removeRobotBtn")
        until(lambda: "placeholder" in editor.model_name(), "the unreadable model cannot be removed")
        editor.save()
        editor.open()
        editor.tab("preview3d")
        page.wait_for_function("async () => (await import('./src/views/preview-view.ts')).previewInfo().values")
        assert "placeholder" in editor.model_name(), "the removed model came back"

    check("unreadable stored model", broken_storage)

    def own_models():
        """Each saved project has its own model. An older one has the model that the browser kept for all of them."""
        own = Editor(browser)
        shows = lambda name: until(lambda: name in own.model_name(), lambda: f"{own.model_name()} is shown, not {name}")
        stored = lambda: own.page.evaluate("""() => new Promise((resolve) => {
            indexedDB.open('monophonic_robot_model').onsuccess = ({ target: { result } }) => {
                result.transaction('models').objectStore('models').getAllKeys().onsuccess = ({ target }) => { result.close(); resolve(target.result); };
            }; })""")

        def load_project(name):
            own.tab("saves")
            own.page.locator(".save-project-card", has=own.page.locator(f"strong:text-is('{name}')")).get_by_role("button", name="Load").click()
            own.banner(f'Loaded "{name}"')
            own.tab("preview3d")

        own.tab("preview3d")
        own.load("one.glb")
        own.save("one")
        own.load("two.glb", make_glb(NODES, BOXES, extras=2))
        assert own.page.is_visible("#projectDirtyBadge"), "another model does not count as a change"
        own.save("two")
        own.page.click("#removeRobotBtn")
        shows("placeholder")
        own.save("none")
        for name, model in (("one", "one.glb"), ("two", "two.glb"), ("none", "placeholder"), ("one", "one.glb")):
            load_project(name)
            shows(model)
            assert not own.page.is_visible("#projectDirtyBadge"), f"opening {name} counts as a change"
        own.page.reload()
        shows("one.glb")
        assert len(stored()) == 2, stored()
        own.tab("saves")
        own.page.click("#newProjectBtn")
        own.tab("preview3d")
        shows("placeholder")

        # As an earlier editor left it: one model for all, and projects that do not name one.
        own.page.evaluate("""async () => {
            const { SHARED_MODEL, readStoredModel, writeStoredModel } = await import('./src/preview/model-storage.ts');
            const { STORAGE_KEY, modelOf, readProjects } = await import('./src/core/saved-projects.ts');
            const saves = Object.fromEntries(readProjects());
            await writeStoredModel(SHARED_MODEL, { ...await readStoredModel(modelOf(saves.one)), name: "shared.glb" });
            delete saves.none.model;
            localStorage.setItem(STORAGE_KEY, JSON.stringify(saves));
        }""")
        load_project("none")
        shows("shared.glb")
        assert not own.page.is_visible("#projectDirtyBadge"), "opening an older project counts as a change"
        own.save("none")
        until(lambda: own.page.evaluate("""async () => {
            const { modelOf, readProjects } = await import('./src/core/saved-projects.ts');
            return typeof modelOf(readProjects().get("none")) === "string"; }"""), "the older project did not get the model")
        load_project("two")
        load_project("none")
        shows("shared.glb")

    check("own models", own_models)

    def no_subsystems():
        editor.open(json.dumps({"format": "monophonic-project", "version": 3, "items": [], "nodes": [], "arrows": [], "notBlocks": []}))
        editor.tab("preview3d")
        assert page.is_visible("#previewEmpty") and not page.is_visible("#previewJoints"), "wrong contents without subsystems"
        editor.load()
        page.wait_for_selector("#preview3dView canvas")
        editor.at(**REST)
        page.click("#removeRobotBtn")
        until(lambda: page.locator("canvas").count() == 0, "a removed model is still shown")

    check("no subsystems", no_subsystems)

    def sizes():
        """The camera fits models from centimeters to many meters."""
        editor.open()
        editor.tab("preview3d")
        for scale in (0.01, 40):
            nodes = [{**NODES[0], "scale": [scale / 2] * 3}, *NODES[1:]]
            joints = [{**joint, "pivot": [scale * n for n in joint.get("pivot", [0, 0, 0])]} for joint in JOINTS]
            joints[0]["limits"] = [0, 1e9]  # in effect no limit
            editor.load(f"size {scale}.glb", make_glb(nodes, BOXES), joints)
            filled, edge = editor.drawn()
            assert filled > 0.02 and edge == 0, f"a model of size {scale} fills {filled} of the view, {edge} pixels at its edge"

    check("model sizes", sizes)

    def storage_full():
        full = Editor(browser, NO_STORAGE)
        full.tab("preview3d")
        full.choose(("robot.glb", GLB), ("robot-model.json", model_json()))
        full.banner('Loaded "robot.glb"')
        full.page.click("#saveProjectBtn")
        full.banner("Project saved. This browser could not store its robot model")
        assert full.page.is_visible("#projectDirtyBadge"), "a project without its model counts as saved"
        full.link("ARM", "arm")
        full.at(arm=(0, 1.05, 0))

    check("full storage", storage_full)

    def spinning():
        """A wheel turns at its own speed, but never faster than can be seen."""
        wheel = Editor(browser, project=TURNING)
        wheel.tab("preview3d")

        def speed():
            seen = wheel.frames(count=45)[2:]
            return (seen[-1]["WHEEL"] - seen[0]["WHEEL"]) / (seen[-1]["time"] - seen[0]["time"])

        def turns_at(expected):
            wheel.values()
            actual = speed()
            assert abs(actual - expected) < 0.12 * expected, f"the wheel turns at {actual} instead of {expected} rad/s"

        wheel.page.select_option(STATE, "ON")
        assert "WHEEL: FAST, 5000 rpm, shown slower" in wheel.status(), wheel.status()
        turns_at(9)
        wheel.page.select_option(STATE, "SLOW")
        assert "WHEEL: CALM, 30 rpm" in wheel.status() and "slower" not in wheel.status(), wheel.status()
        turns_at(math.pi)
        scale = wheel.page.locator("#previewSetup .subsystem", has_text="WHEEL").locator("label:has-text('Scale') input")
        scale.fill("0.5")
        scale.blur()
        turns_at(math.pi / 2)
        wheel.page.close()

    check("spinning", spinning)

    def reduced_motion():
        still = Editor(browser, project=TURNING, reduced_motion="reduce")
        still.tab("preview3d")
        still.page.select_option(STATE, "")
        assert still.values()["TURRET"] == 0, "the turret is not at rest"
        seen = still.frames(f"const list = document.querySelector('{STATE}'); list.value = 'ON'; list.dispatchEvent(new Event('change'));", 10)
        assert {values["WHEEL"] for values in seen} == {0}, "the wheel turns"
        angles = {round(values["TURRET"], 6) for values in seen}
        assert angles <= {0, round(20 * math.pi, 6)} and seen[-1]["TURRET"] > 62, f"the turret does not jump: {angles}"

    check("reduced motion", reduced_motion)

    def wheel_scrolls():
        """The wheel zooms in the 3D tab only. Elsewhere it scrolls."""
        small = Editor(browser)
        small.page.set_viewport_size({"width": 1400, "height": 500})
        small.tab("subsystems")
        small.page.locator(".hw-list-item .hw-item-name", has_text="LIFT").click()
        small.values()
        small.page.locator("#subsystemPane canvas").scroll_into_view_if_needed()
        small.page.locator("#subsystemPane canvas").hover()
        before = small.camera()
        scrolled = "[...document.querySelectorAll('*')].reduce((sum, item) => sum + item.scrollTop, 0)"
        top = small.page.evaluate(scrolled)
        small.page.mouse.wheel(0, 120)
        until(lambda: small.page.evaluate(scrolled) != top, "the wheel did not scroll the page")
        assert small.camera() == before, "the wheel zoomed in the subsystem editor"

    check("wheel scrolls", wheel_scrolls)

    def unknown_keys():
        typo = Editor(browser)
        typo.tab("preview3d")
        arm = {("limit" if key == "limits" else key): value for key, value in JOINTS[1].items()}
        typo.choose(("robot.glb", GLB), ("robot-model.json", model_json([arm])))
        typo.banner('Loaded "robot.glb"')
        typo.banner('robot-model.json has unknown keys, which were ignored: "limit" in joint "arm"')
        assert typo.model_name() == "robot.glb", "the model was refused"

    check("unknown keys", unknown_keys)

    def unchanged_fields():
        """Leaving a 3D setup field empty or as it was is not an edit."""
        plain = Editor(browser)
        plain.tab("saves")
        plain.page.click("#saveProjectBtn")
        plain.tab("preview3d")

        def box(label):
            return plain.page.locator("#previewSetup .subsystem").nth(2).locator(f"label:has-text('{label}') input")

        def enter(label, value):
            box(label).fill(value)
            box(label).blur()

        saved = plain.snapshot()
        enter("Offset", "5")
        assert plain.snapshot() != saved, "the offset is not stored"
        plain.page.click("#undoBtn")
        before = plain.project_state()
        assert before == [saved, False, True, False], f"undoing did not give a saved project: {before[1:]}"
        for label, value in (("Scale", "1"), ("Offset", "0")):
            enter(label, "")
            assert plain.project_state() == before, f"emptying {label} changed the project or its history"
            assert box(label).input_value() == value, f"{label} does not show its value again"
            box(label).dispatch_event("change")
            assert plain.project_state() == before, f"confirming {label} changed the project or its history"
        plain.page.click("#redoBtn")
        enter("Offset", "3")
        kept = plain.project_state()
        enter("Offset", "")
        assert plain.project_state() == kept and box("Offset").input_value() == "3", "a stored value was not kept"
        enter("Offset", "0")
        assert plain.snapshot() == saved, "going back to the default left something behind"

    check("unchanged fields", unchanged_fields)

    def clear_banner(target):
        """So that an earlier message cannot pass for a new one."""
        target.page.evaluate("document.getElementById('statusBannerText').textContent = ''")

    def shown_without_model(target):
        """Opens the 3D tab and waits until the stored model, if any, has been dealt with."""
        clear_banner(target)
        target.tab("preview3d")
        target.page.wait_for_function("async () => (await import('./src/views/preview-view.ts')).previewInfo().values")
        assert "placeholder" in target.model_name() and target.parts() is None, "the placeholder is not used"

    def nothing_stored():
        fresh = Editor(browser)
        shown_without_model(fresh)
        text = fresh.page.text_content("#statusBannerText")
        assert text == "", f"a message without a stored model: {text}"

    check("nothing stored", nothing_stored)

    def unreadable_storage():
        blocked = Editor(browser)
        blocked.tab("preview3d")
        blocked.load("old.glb")
        blocked.page.add_init_script("IDBObjectStore.prototype.get = () => { throw new DOMException('broken', 'UnknownError'); };")
        blocked.open()
        shown_without_model(blocked)
        blocked.banner("storage could not be read")
        blocked.load("new.glb")
        assert blocked.model_name() == "new.glb", "no model can be loaded after a failed read"
        blocked.link("ARM", "arm")
        blocked.at(arm=(0, 1.05, 0))

    check("unreadable storage", unreadable_storage)

    def robot_folder():
        """A .zip as FRCShaper exports it: Z up, the front at -Y, one part with a joint and one without."""
        turned = [{"axis": "z", "degrees": 90}]
        files = {
            "config.json": json.dumps({"name": "Bot", "rotations": turned, "position": [0, 0, 0], "cameras": [], "components": [
                {"zeroedRotations": turned, "zeroedPosition": at} for at in ([-0.5, 0, -0.5], [0, 0, 0])]}),
            "FRCShaper.md": "# Bot\n\n## 0: Arm <1> (model_0.glb)\n- Joint: Revolute 1: turns about (0, -1, 0)\n- Pivot: (0.5, 0, 0.5)\n"
                            "\n## 1: Roller <2> (model_1.glb)\n- Fastened (Fastened 1)\n",
            "model.glb": make_glb([{"name": "Frame", "mesh": 0}], [((1, 1, 0.2), (0, 0, 0.1))]),
            "model_0.glb": make_glb([{"name": "A", "mesh": 0}], [((0.1, 0.4, 0.1), (0, -0.7, 0.5))]),
            "model_1.glb": make_glb([{"name": "R", "mesh": 0}], [((0.5, 0.1, 0.1), (0, 0, 0.3))]),
        }
        packed = io.BytesIO()
        with zipfile.ZipFile(packed, "w", zipfile.ZIP_DEFLATED) as folder:
            folder.writestr("__MACOSX/Robot_Bot/config.json", b"\0")
            for name, contents in files.items():
                folder.writestr(f"Robot_Bot/{name}", contents)
        other = Editor(browser)
        other.tab("preview3d")
        other.choose(("Robot_Bot.zip", packed.getvalue()))
        other.banner('Loaded "Bot"')

        def middle(part):
            return other.page.evaluate("""async (name) => {
                const { loadedRobot } = await import('./src/views/preview-view.ts');
                const { boxOf } = await import('./src/preview/model-loader.ts');
                const { min, max } = boxOf(loadedRobot().parts.get(name).node);
                return [(min.x + max.x) / 2, (min.y + max.y) / 2, max.y - min.y].map((n) => Math.round(n * 100) / 100); }""", part)

        def fields(name):
            card = other.page.locator("#previewSetup .subsystem", has=other.page.locator(f"h3:text-is('{name}')"))
            return [label.split("\n")[0].upper() for label in card.locator("label").all_inner_texts()]

        assert middle("Arm <1>") == [0.7, 0.5, 0.1], f"the arm is not where it is in the CAD: {middle('Arm <1>')}"
        assert fields("ARM") == ["PART"], f"an unlinked subsystem asks for {fields('ARM')}"
        other.link("ARM", "Arm <1>")
        until(lambda: middle("Arm <1>") == [0.5, 0.7, 0.4], lambda: f"the arm does not turn up about its pivot: {middle('Arm <1>')}")
        assert "MOTION" not in fields("ARM") and "SCALE" in fields("ARM"), f"a part with a joint asks for {fields('ARM')}"

        other.link("LIFT", "Roller <2>")
        until(lambda: middle("Roller <2>")[1] == 0.8, lambda: f"the roller does not slide up: {middle('Roller <2>')}")
        assert "MOTION" in fields("LIFT"), "nobody asks how a part without a joint moves"
        axis = other.page.locator("#previewSetup label:has-text('Axis') select")
        axis.select_option(label="Front to back")
        until(lambda: middle("Roller <2>") == [0.5, 0.3, 0.1], lambda: f"the roller does not slide forward: {middle('Roller <2>')}")

        def colors():
            return other.page.evaluate("""async () => (await import('./src/views/preview-view.ts')).loadedRobot().meshes
                .map(({ mesh }) => mesh.material.color.getHexString())""")
        axis.focus()
        until(lambda: colors()[0] == colors()[1] != colors()[2], lambda: f"the part of the used card does not stand out: {colors()}")
        axis.blur()
        until(lambda: len(set(colors())) == 1, lambda: f"the colors stay: {colors()}")

        def part_card(name):
            return other.page.locator(".robot-part", has=other.page.locator(f"h3:text-is('{name}')"))
        project = other.project_state()
        attached = part_card("Roller <2>").locator("label:has-text('Attached to') select")
        attached.select_option("Arm <1>")
        until(lambda: middle("Roller <2>") == [0.7, 0.5, 0.1], lambda: f"the roller does not turn with the arm: {middle('Roller <2>')}")
        assert other.project_state() == project, "how the robot is built changed the project"
        assert "(moves with Arm <1>" in other.joint("LIFT").text_content(), "the list of parts does not say what it sits on"

        other.save()
        other.open(other.snapshot())
        other.tab("preview3d")
        until(lambda: other.model_name() == "Bot", "the robot was not remembered")
        until(lambda: middle("Roller <2>") == [0.7, 0.5, 0.1], "the settings were lost")

        # On another computer, the exported file has the robot and what its parts sit on.
        file = other.export()
        elsewhere = Editor(browser)
        elsewhere.tab("preview3d")
        elsewhere.import_file("Bot.mono", file)
        until(lambda: elsewhere.model_name() == "Bot", "the exported file does not have the robot")
        until(lambda: "(moves with Arm <1>" in elsewhere.joint("LIFT").text_content(), "the exported file lost what the parts sit on")
        assert elsewhere.snapshot() == other.snapshot(), "the exported file gives another project"
        elsewhere.save("Bot")
        elsewhere.page.reload()
        until(lambda: elsewhere.model_name() == "Bot", "the imported robot was not saved")
        elsewhere.page.context.close()

        other.tab("preview3d")
        attached.select_option("")
        until(lambda: middle("Roller <2>") == [0.5, 0.3, 0.1], "the roller did not go back to the frame")
        other.choose(("empty.zip", b"PK\x05\x06" + bytes(18)))
        other.banner("There is no config.json in empty.zip")
        other.page.context.close()

    check("robot folder", robot_folder)

    def robot_with_mates():
        """A folder with a mates.json: a slanted slide with a second stage that goes twice as far, a gear, and a 4-bar."""
        placed = [{"position": at, "quaternion": [0, 0, 0, 1]} for at in ([0, 0, 0], [0, 0, 0.5], [0, 0, 1])]
        turn = math.radians(30)  # from up, toward the front
        slanted = {"position": [0, 0, 0], "quaternion": [0, math.sin(turn / 2), 0, math.cos(turn / 2)]}

        def mate(id, bodies, limits):
            return {"id": id, "name": id, "type": "slider", "bodies": bodies, "frameInRobot": slanted, "frameInBodies": [
                {**slanted, "position": [-n for n in placed[int(body[-1])]["position"]]} for body in bodies],
                "degreesOfFreedom": [{"kind": "translation", "axis": "z", "limits": limits}]}
        mates = {"formatVersion": 1, "robot": "Slant", "units": {"length": "meter", "angle": "radian"},
                 "bodies": [
                     {"id": "b0", "file": "model.glb", "name": "Base", "parent": None, "parentMate": None, "poseInRobot": placed[0]},
                     {"id": "b1", "file": "model_0.glb", "name": "Stage 1", "parent": "b0", "parentMate": "first", "poseInRobot": placed[1]},
                     {"id": "b2", "file": "model_1.glb", "name": "Stage 2", "parent": "b1", "parentMate": "second", "poseInRobot": placed[2]}],
                 "mates": [mate("first", ["b0", "b1"], [0, 0.4]), mate("second", ["b1", "b2"], [0, None])],
                 "relations": [{"name": "Linear 1", "type": "linear", "mates": ["first", "second"], "ratio": 2},
                               {"name": "Gear 1", "type": "gear", "mates": ["first", "second"], "ratio": 3}]}
        files = {
            "config.json": json.dumps({"name": "Slant", "components": [{"zeroedPosition": [0, 0, -0.5]}, {"zeroedPosition": [0, 0, -1]}]}),
            "mates.json": json.dumps(mates),
            **{name: make_glb([{"name": "N", "mesh": 0}], [((0.2, 0.2, 0.2), (0, 0, height))])
               for name, height in (("model.glb", 0), ("model_0.glb", 0.5), ("model_1.glb", 1))},
        }
        packed = io.BytesIO()
        with zipfile.ZipFile(packed, "w", zipfile.ZIP_DEFLATED) as folder:
            for name, contents in files.items():
                folder.writestr(f"Robot_Slant/{name}", contents)
        other = Editor(browser)
        other.tab("preview3d")
        other.choose(("Robot_Slant.zip", packed.getvalue()))
        other.banner('Loaded "Slant"')

        def is_out(first, second):
            """Whether the stages are that far along the slant, from their places in the CAD."""
            def moved():
                positions = other.page.evaluate("""async () => [...(await import('./src/views/preview-view.ts')).loadedRobot().parts.values()]
                    .map(({ node }) => node.matrixWorld.elements.slice(12, 14))""")
                expected = [[way * math.sin(turn), way * math.cos(turn)] for way in (first, second)]
                return all(abs(a - b) < 0.002 for pair in zip(positions, expected) for a, b in zip(*pair)) or positions
            until(lambda: moved() is True, lambda: f"the stages are not {first} and {second} m out: {moved()}")

        def check_pose():
            assert "MOTION" not in other.page.locator("#previewSetup .subsystem").first.inner_text().upper(), "a slanted slide asks for its axis"
            assert "past the joint's limit" in other.status(), other.status()
            is_out(0.4, 1.2)  # LIFT is at 0.5 m, and the second stage goes 0.8 m further

        other.link("LIFT", "Stage 1")
        check_pose()
        other.save()
        setup = other.page.inner_text("#previewSetup")
        assert 'The relation "Gear 1" is not supported' in setup, "nothing says that the gear is left out"
        assert "slides together with Stage 1: 200 mm for each 100 mm" in setup, "nothing says what the second stage follows"
        other.link("ARM", "Stage 2")
        assert 'ARM: OUT, Part "Stage 2" moves with Stage 1, which is already used by LIFT' in other.status(), other.status()
        other.link("ARM", "")
        other.link("LIFT", "Stage 2")
        is_out(0.5 / 3, 0.5)  # the setpoint is the whole distance of the second stage
        assert "LIFT: UP, 0.5 m\n" in other.status() + "\n", other.status()
        other.joint("LIFT").focus()

        def colors():
            return other.page.evaluate("""async () => (await import('./src/views/preview-view.ts')).loadedRobot().meshes
                .map(({ mesh }) => mesh.material.color.getHexString())""")  # of the base, then the stages
        until(lambda: colors()[0] == colors()[1] != colors()[2], lambda: f"the chosen stage does not stand out: {colors()}")
        other.joint("LIFT").blur()
        other.link("LIFT", "Stage 1")
        is_out(0.4, 1.2)
        if SHOTS:
            other.page.screenshot(path=SHOTS / "mates.png")

        other.open(other.snapshot())
        other.tab("preview3d")
        until(lambda: other.model_name() == "Slant", "the robot was not remembered")
        check_pose()

        def choose_files():
            other.choose(*((name, contents if isinstance(contents, bytes) else contents.encode()) for name, contents in files.items()))

        # Without the relation and with an upper limit, it is a continuous elevator: the last stage slides first.
        files["mates.json"] = json.dumps({**mates, "relations": [], "mates": [mates["mates"][0], mate("second", ["b1", "b2"], [0, 0.3])]})
        choose_files()
        other.banner('Loaded "Slant"')
        other.link("LIFT", "Stage 2")
        is_out(0.2, 0.5)
        assert "At its upper limit, it lifts Stage 1" in other.page.inner_text("#previewSetup"), "nothing says that it lifts the first stage"
        other.link("LIFT", "Stage 1")

        def fill_in():
            other.tab("subsystems")
            other.page.click("#subsystemPane >> text=Fill in from 3D robot")

        other.tab("subsystems")
        other.page.locator("#subsystemPane [data-key=mechanism] select").select_option("elevator")
        fill_in()
        other.banner("This export of the robot has no masses")
        weighed = {"inertial": {"mass": 0.45359237, "centerOfMassInRobot": [0, 0, 1], "inertia": [[1, 0, 0], [0, 1, 0], [0, 0, 1]]}}
        bodies = [mates["bodies"][0], {**mates["bodies"][1], **weighed}, {**mates["bodies"][2], **weighed, "partsWithoutMass": ["Bolt <1>"]}]
        files["mates.json"] = json.dumps({**mates, "bodies": bodies, "units": {**mates["units"], "mass": "kilogram"}})
        other.tab("preview3d")
        choose_files()
        other.banner('Loaded "Slant"')
        fill_in()
        other.banner("these parts have no mass in the CAD: Bolt <1>")
        mass = lambda: other.page.input_value("#subsystemPane [data-key=carriageMass] input")
        # LIFT is linked to the first stage, and the second one goes three times as far: 1 lb + 3 * 1 lb.
        assert mass() == "4", f"the elevator carries {mass()} lb"
        if SHOTS:
            other.page.screenshot(path=SHOTS / "masses.png")
        other.tab("preview3d")

        files["mates.json"] = json.dumps({**mates, "formatVersion": 2})
        choose_files()
        other.banner("mates.json: It was made for a newer version of this editor")

        # A parallel 4-bar: two links that turn about the base, and a coupler between their upper ends.
        def hinge(id, bodies, x, z):
            at = {"position": [x, 0, z], "quaternion": [-math.sqrt(0.5), 0, 0, math.sqrt(0.5)]}  # about Y, to the left
            return {"id": id, "name": id, "type": "revolute", "bodies": bodies, "frameInRobot": at, "frameInBodies": [at, at],
                    "degreesOfFreedom": [{"kind": "rotation", "axis": "z", "limits": [0, 1] if id == "back" else None}]}

        def link(id, file, name, parent, mate):
            return {"id": id, "file": file, "name": name, "parent": parent, "parentMate": mate, "poseInRobot": placed[0]}
        files.update({
            "config.json": json.dumps({"name": "Bars", "components": [{}, {}, {}]}),
            "mates.json": json.dumps({**mates, "relations": [], "bodies": [
                link("b0", "model.glb", "Base", None, None), link("b1", "model_0.glb", "Front link", "b0", "front"),
                link("b2", "model_1.glb", "Back link", "b0", "back"), link("b3", "model_2.glb", "Coupler", "b1", "upper")],
                "mates": [hinge("front", ["b0", "b1"], 0.5, 0), hinge("back", ["b0", "b2"], 0, 0),
                          hinge("upper", ["b1", "b3"], 0.5, 0.4), hinge("closing", ["b2", "b3"], 0, 0.4)]}),
            "model.glb": make_glb([{"name": "N", "mesh": 0}], [((0.7, 0.2, 0.05), (0.25, 0, -0.05))]),
            "model_0.glb": make_glb([{"name": "N", "mesh": 0}], [((0.05, 0.05, 0.4), (0.5, 0, 0.2))]),
            "model_1.glb": make_glb([{"name": "N", "mesh": 0}], [((0.05, 0.05, 0.4), (0, 0, 0.2))]),
            "model_2.glb": make_glb([{"name": "N", "mesh": 0}], [((0.6, 0.1, 0.05), (0.25, 0, 0.4))]),
        })
        choose_files()
        other.banner('Loaded "Bars"')
        other.link("ARM", "Front link")  # at 90 deg, but the back link stops at 1 rad

        def coupler():
            return other.page.evaluate("""async () => {
                const { min, max } = (await import('./src/preview/model-loader.ts'))
                    .boxOf((await import('./src/views/preview-view.ts')).loadedRobot().parts.get('Coupler').node);
                return [(min.x + max.x) / 2, (min.y + max.y) / 2, max.y - min.y]; }""")
        expected = [0.25 + 0.4 * math.sin(1), 0.4 * math.cos(1), 0.05]
        until(lambda: all(abs(a - b) < 0.002 for a, b in zip(coupler(), expected)), lambda: f"the coupler is at {coupler()}, not {expected}")
        assert "ARM: OUT, 90 deg, past the joint's limit" in other.status(), other.status()
        assert "It forms a linkage with" in other.page.inner_text("#previewSetup"), "nothing says that the parts form a linkage"
        other.link("LIFT", "Coupler")
        assert 'ARM: OUT, Part "Front link" moves with Coupler, which is already used by LIFT' in other.status(), other.status()
        if SHOTS:
            other.page.screenshot(path=SHOTS / "linkage.png")
        other.page.context.close()

    check("robot with mates", robot_with_mates)

    def without_webgl():
        plain = Editor(browser, NO_WEBGL)
        plain.tab("preview3d")
        plain.page.wait_for_selector("text=WebGL may be turned off")
        assert "ARM: OUT, 90 deg" in plain.status(), "no text status without WebGL"
        plain.load()
        before = plain.snapshot()
        plain.link("ARM", "arm")
        assert "ARM: OUT, 90 deg" in plain.status() and "LIFT: UP, Not linked" in plain.status(), plain.status()
        plain.page.click("#undoBtn")
        assert plain.snapshot() == before and "ARM: OUT, Not linked" in plain.status(), "undo does not work without WebGL"
        plain.choose(("bad.glb", b"bad"), ("robot-model.json", model_json()))
        plain.banner("not a .glb file")

    check("without WebGL", without_webgl)

    def stays_offline():
        # The page itself asks Google Fonts for its lettering, and works without it.
        allowed = (f"{ADDRESS}/", "blob:", "data:",
                   "https://fonts.googleapis.com/", "https://fonts.gstatic.com/")
        outside = {url for url in requests if not url.startswith(allowed)}
        assert not outside, f"requests left this computer: {outside}"

    check("offline", stays_offline)

    browser.close()

for problem in failures + errors:
    print("FAIL", problem)
print(f"{len(failures)} failed checks, {len(errors)} page errors")
raise SystemExit(1 if failures or errors else 0)
