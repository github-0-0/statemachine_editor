"""Browser test: a robot model loads from files, moves with the subsystems linked to it, and is remembered.

Run from the project root: python3 tests/model_test.py [firefox] [--shots FOLDER]  (needs Playwright)
"""
import base64
import functools
import http.server
import io
import json
import math
import pathlib
import struct
import sys
import threading
import time
import zipfile

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
arguments = sys.argv[1:]
SHOTS = pathlib.Path(arguments.pop(arguments.index("--shots") + 1)) if "--shots" in arguments else None
BROWSER = next((name for name in arguments if not name.startswith("--")), "chromium")


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # keeps connections open, instead of a new one for each of the app's many files

    def log_message(self, *args):
        pass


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


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128  # with the usual 5, the browser is refused when it asks for many files at once


server = Server(("localhost", 0), functools.partial(QuietHandler, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()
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
        self.page.goto(f"http://localhost:{server.server_port}/idx.html", timeout=20000)
        self.page.set_input_files("#projectImportFile", files=[
            {"name": "robot.mono.json", "mimeType": "application/json", "buffer": project.encode()}])
        until(lambda: self.page.input_value("#projectName") == "robot", "the project did not load")

    def tab(self, name):
        self.page.click(f"[data-view-tab={name}]")

    def snapshot(self):
        return self.page.evaluate("async () => (await import('./src/core/project.js')).serializeGraph()")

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
            const robot = (await import('./src/views/preview-view.js')).loadedRobot();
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
            (await import('./src/views/preview-view.js')).refreshPreview();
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

    def looks_like(self, *pictures):
        """Whether two screenshots are the same, except that edges can be smoothed a little differently."""
        return self.page.evaluate("""async (pictures) => {
            const [one, two] = await Promise.all(pictures.map(async (picture) => {
                const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
                const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
                context.drawImage(image, 0, 0);
                return context.getImageData(0, 0, image.width, image.height).data;
            }));
            return one.length === two.length && one.every((value, i) => Math.abs(value - two[i]) <= 8);
        }""", [base64.b64encode(picture).decode() for picture in pictures])

    def in_view(self, joint):
        """Whether all of a joint's part is inside the 3D view."""
        return self.page.evaluate("""async (joint) => {
            const { loadedRobot, previewCamera } = await import('./src/views/preview-view.js');
            const { Box3, Vector3 } = await import('./vendor/three/three.module.js');
            const { min, max } = new Box3().setFromObject(loadedRobot().parts.get(joint).node);
            return [min.x, max.x].every((x) => [min.y, max.y].every((y) => [min.z, max.z].every((z) =>
                new Vector3(x, y, z).project(previewCamera()).toArray().every((n) => Math.abs(n) <= 1))));
        }""", joint)

    def camera(self):
        return self.page.evaluate("""async () => {
            const camera = (await import('./src/views/preview-view.js')).previewCamera();
            return [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.near, camera.far].map((n) => Number(n.toFixed(6)));
        }""")

    def values(self):
        """Where each subsystem's joint is drawn now, once the 3D view has started."""
        def read():
            return self.page.evaluate("async () => (await import('./src/views/preview-view.js')).previewInfo().values")
        until(read, "the 3D view did not start")
        return read()

    def update(self, id, fields):
        self.page.evaluate("async ([id, fields]) => (await import('./src/core/store.js')).update(id, fields)", [id, fields])

    def turn(self, **degrees):
        """Moves joints by their offsets and waits until they stand still."""
        for id, offset in degrees.items():
            self.update(id, {"visualization": {"jointName": id, "offset": offset}})
        until(lambda: all(abs(self.values()[id] - math.radians(offset)) < 0.001 for id, offset in degrees.items()),
              lambda: f"the joints are not at {degrees}: {self.values()}")

    def frames(self, action="", count=30):
        """Runs an action, and returns the joints and the camera in the frames after it, with the time drawn so far."""
        return self.page.evaluate("""async ([action, count]) => {
            const { previewInfo, previewCamera } = await import('./src/views/preview-view.js');
            const store = await import('./src/core/store.js');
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
        assert editor.project_state() == before, "loading a model changed the project"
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
        page.evaluate("async () => { window.current = (await import('./src/views/preview-view.js')).loadedRobot(); }")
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
            kept = page.evaluate("async () => window.current === (await import('./src/views/preview-view.js')).loadedRobot()")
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
        editor.open()
        editor.tab("preview3d")
        until(lambda: editor.model_name() == "second.glb", "the last model was not stored")
        before = editor.project_state()
        editor.choose(("third.glb", GLB), ("robot-model.json", model_json()))
        page.click("#removeRobotBtn")
        until(lambda: "placeholder" in editor.model_name() and not page.is_visible("#removeRobotBtn"), "the model was not removed")
        assert editor.project_state() == before, "removing a model changed the project"
        assert "ARM: OUT, 90 deg" in editor.status() and editor.joint("ARM").count() == 0, "the placeholder is not back"
        editor.open()
        editor.tab("preview3d")
        page.wait_for_function("async () => (await import('./src/views/preview-view.js')).previewInfo().values")
        assert "placeholder" in editor.model_name() and editor.parts() is None, "the removed model came back"

    check("last action wins", last_action_wins)

    def broken_storage():
        editor.load()
        page.evaluate("""async () => {
            const { writeStoredModel } = await import('./src/preview/model-storage.js');
            await writeStoredModel({ name: 'old.glb', glb: new ArrayBuffer(9), json: '{}' });
        }""")
        editor.open()
        editor.tab("preview3d")
        editor.banner("stored robot model could not be read")
        assert "old.glb" in editor.model_name(), "the unreadable model is not named"
        page.wait_for_selector("#preview3dView canvas")
        page.click("#removeRobotBtn")
        until(lambda: "placeholder" in editor.model_name(), "the unreadable model cannot be removed")

    check("unreadable stored model", broken_storage)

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
        full.banner("will not be remembered")
        full.link("ARM", "arm")
        full.at(arm=(0, 1.05, 0))

    check("full storage", storage_full)

    def unlimited_travel():
        """The camera backs away for a part without limits, and only then."""
        lift = {key: value for key, value in JOINTS[0].items() if key != "limits"}
        free = Editor(browser)
        free.tab("preview3d")
        free.load(joints=[lift, *JOINTS[1:]])
        free.link("LIFT", "elevator")
        free.page.select_option("#previewStatePicker select", "")

        def offset(value):
            box = free.page.locator("#previewSetup .subsystem").first.locator("label:has-text('Offset') input")
            box.fill(str(value))
            box.blur()
            free.at(elevator=(0, 0.4 + value, 0))

        offset(0)
        usual = free.camera()
        for value in (20, -300, 5000):
            offset(value)
            assert free.in_view("elevator"), f"the part is out of view at {value} m"
            assert free.in_view("roller"), f"the rest of the robot is out of view at {value} m"
        offset(0)
        assert free.camera() == usual, "the usual view did not come back"

        view = free.page.locator("#preview3dView canvas").bounding_box()
        x, y = view["x"] + view["width"] / 2, view["y"] + view["height"] / 2
        free.page.mouse.move(x, y)
        free.page.mouse.down()
        free.page.mouse.move(x + 150, y + 40, steps=4)
        free.page.mouse.up()
        turned = free.camera()
        assert turned != usual, "dragging did not turn the view"
        offset(0.05)
        assert free.camera() == turned, "a small change turned the view back"
        offset(0)

        # Where the parts leave the sphere that the usual view is made for.
        border = free.page.evaluate("""async () => {
            const { loadedRobot, previewCamera } = await import('./src/views/preview-view.js');
            const { Sphere } = await import('./vendor/three/three.module.js');
            const { posedCorners } = await import('./src/preview/model-loader.js');
            const { center, radius } = loadedRobot().box.getBoundingSphere(new Sphere());
            const farthest = (up) => Math.max(...posedCorners(loadedRobot(), new Map([['elevator', up]])).map((corner) => corner.distanceTo(center)));
            let up = 0;
            while (farthest(up) <= radius) up += 0.001;
            return up;
        }""")
        offset(border - 0.025)
        free.page.mouse.move(x, y)
        free.page.mouse.wheel(0, 120)
        until(lambda: free.camera() != turned, "the wheel did not zoom")
        until(lambda: free.camera() == free.camera(), "zooming did not stop")
        zoomed = free.camera()
        offset(border + 0.025)
        assert free.in_view("elevator") and free.in_view("arm"), "a small change moved a part out of view"
        assert free.camera() == zoomed, "a change of 5 cm lost the zoom"
        offset(0)
        assert free.camera() == zoomed, "going back 5 cm lost the zoom"

        free.tab("subsystems")
        free.page.locator(".hw-list-item .hw-item-name", has_text="LIFT").click()
        free.at(elevator=(0, 0.9, 0))
        setpoint = free.page.locator("#subsystemPane .substate-editor-row").first.locator("[data-param=setpoint] input")
        setpoint.fill("0")
        free.at(elevator=(0, 0.4, 0))
        usual = free.camera()
        setpoint.fill("30")
        free.at(elevator=(0, 30.4, 0))
        assert free.in_view("elevator") and free.in_view("roller"), "the subsystem editor lost the part"
        setpoint.fill("0")
        free.at(elevator=(0, 0.4, 0))
        assert free.camera() == usual, "the usual view did not come back in the subsystem editor"

    def turning_joints():
        """Turned parts stay in view, and the camera moves only when it has to."""
        def link(name, x, limits):
            joint = {"name": name, "node": name, "motion": "rotational", "axis": [0, 0, 1], "pivot": [x, 0, 0]}
            return {**joint, "limits": limits} if limits else joint

        glb = make_glb([{"name": "Robot", "children": [1]}, {"name": "SHOULDER", "mesh": 0, "children": [2]}, {"name": "ELBOW", "mesh": 1}],
                       [((1, 0.1, 0.1), (0.5, 0, 0)), ((1, 0.1, 0.1), (1.5, 0, 0))])
        for limits, poses in ((None, [(90, 0), (180, 0), (0, 180), (45, 45), (-120, 0), (1000, 0)]), ([0, 180], [(90, 0), (180, 0), (90, 90), (60, 0)])):
            arm = Editor(browser, project=project({}, subsystem("SHOULDER", 1, "deg"), subsystem("ELBOW", 2, "deg"), subsystem("OTHER", 3, "deg")))
            arm.tab("preview3d")
            arm.load(glb=glb, joints=[link("SHOULDER", 0, limits), link("ELBOW", 1, limits)])
            arm.turn(SHOULDER=0, ELBOW=0)
            usual = arm.camera()
            for shoulder, elbow in poses:
                arm.turn(SHOULDER=shoulder, ELBOW=elbow)
                assert arm.in_view("SHOULDER") and arm.in_view("ELBOW"), f"out of view at {shoulder} and {elbow}, limits {limits}"
                if SHOTS:
                    arm.page.locator("#preview3dView").screenshot(path=SHOTS / f"turned_{'free' if not limits else 'limits'}_{shoulder}_{elbow}.png")
            arm.turn(SHOULDER=0, ELBOW=0)
            assert arm.camera() == usual, "the usual view did not come back"

        cameras = {seen["camera"] for seen in arm.frames(
            "store.update('SHOULDER', { visualization: { jointName: 'SHOULDER', offset: 90 } })")[1:]}
        assert len(cameras) == 1, f"the camera moved {len(cameras)} times while the joint turned"
        arm.turn(SHOULDER=90)
        arm.page.locator("#preview3dView canvas").hover()
        before = arm.camera()
        arm.page.mouse.wheel(0, -120)
        until(lambda: arm.camera() != before, "the wheel did not zoom")
        zoomed = arm.camera()
        for degrees in (91, 89, 92):
            arm.turn(SHOULDER=degrees)
            assert arm.camera() == zoomed, f"turning to {degrees} degrees lost the zoom"
        arm.update("OTHER", {"name": "RENAMED"})
        until(lambda: "RENAMED" in arm.status(), "the other subsystem was not renamed")
        assert arm.camera() == zoomed, "renaming another subsystem lost the zoom"

    check("turning joints", turning_joints)

    def many_turns():
        """Only a wheel that stops is brought back to a small angle."""
        full = 20 * math.pi
        turret = Editor(browser, project=TURNING)
        turret.tab("preview3d")
        turret.page.select_option(STATE, "ON")
        until(lambda: abs(turret.values()["TURRET"] - full) < 0.001, "the turret did not arrive")

        def stays(label, seen):
            lowest = min(values["TURRET"] for values in seen)
            assert lowest > full - 0.01, f"the turret went back to {lowest} after {label}"

        stays("renaming another subsystem", turret.frames("store.update('OTHER', { name: 'RENAMED' })"))
        turret.page.set_viewport_size({"width": 1100, "height": 700})
        stays("resizing the window", turret.frames())
        stays("a slightly different setpoint", turret.frames("""const [ten] = store.get('TURRET').substates;
            store.update('TURRET', { substates: [{ ...ten, params: { ...ten.params, setpoint: 10.5 } }] });"""))
        until(lambda: abs(turret.values()["TURRET"] - 21 * math.pi) < 0.001, "the turret did not turn on")

        # Stopping and renaming at once, so the model is rebuilt while the wheel stops.
        for name, action in (("stopped", ""), ("rebuilt", "name: 'STOPPED', ")):
            until(lambda: turret.values()["WHEEL"] > 5 * math.pi, "the wheel does not turn", 20)
            seen = turret.frames("const old = store.get('WHEEL').substates; window.oldSubstates = old;"
                                 f"store.update('WHEEL', {{ {action}substates: old.map((s) => ({{ ...s, params: {{ ...s.params, setpoint: 0 }} }})) }});")
            highest = max(values["WHEEL"] for values in seen[2:])
            assert highest < 2 * math.pi, f"the {name} wheel unwinds from {highest}"
            turret.frames("store.update('WHEEL', { substates: window.oldSubstates })", 2)
        turret.page.close()  # a turning wheel would slow down the other checks

    check("many turns", many_turns)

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

    def stops_drawing():
        """Nothing is drawn while nothing moves, also far away, and broken numbers do not stay."""
        calm = Editor(browser, "const next = requestAnimationFrame; window.asked = 0;"
                      "window.requestAnimationFrame = (action) => { window.asked++; return next(action); };")
        calm.tab("preview3d")
        calm.values()

        def settles(label):
            def quiet():
                before = calm.page.evaluate("window.asked")
                calm.page.wait_for_timeout(250)
                return calm.page.evaluate("window.asked") == before
            until(quiet, f"drawing does not stop {label}", 8)

        settles("at first")
        for scale, setpoint in ((1e20, 1), (-1e300, 1e7), (1e300, 1e7), (1e200, 1e200), (1, 1e16), (1, 1e16 + 1e4), (1, 10)):
            calm.update("SPARE", {"visualization": {"scale": scale}, "substates": [substate("ON", setpoint)]})
            calm.update("s", {"assignments": {"SPARE": "ON"}})
            settles(f"at {setpoint} times {scale}")
            assert calm.values()["SPARE"] is not None, f"the joint has no position at {setpoint} times {scale}"  # NaN arrives as None or nan
        assert abs(calm.values()["SPARE"] - math.radians(10)) < 0.001, f"the joint is at {calm.values()['SPARE']}"

    check("stops drawing", stops_drawing)

    def slow_resize():
        """Many small steps move the camera like one large step, and only if the view would cut something off."""
        slow = Editor(browser)
        slow.tab("preview3d")
        slow.values()

        def resize(start, end):
            slow.page.evaluate("""async ([start, end]) => {
                const { style } = document.querySelector('#preview3dView .preview-host');
                Object.assign(style, { flex: 'none', height: '600px' });
                for (let width = start; width !== end; width += Math.sign(end - start) * 4) {
                    style.width = `${width}px`;
                    await new Promise(requestAnimationFrame);
                }
                style.width = `${end}px`;
                for (let n = 0; n < 3; n++) await new Promise(requestAnimationFrame);
            }""", [start, end])

        resize(904, 900)
        assert slow.drawn()[1] == 0, "the placeholder is out of view before resizing"
        resize(900, 300)
        assert slow.drawn()[1] == 0, "the placeholder is cut off after a slow resize"
        slow.load()
        resize(304, 900)
        usual = slow.camera()
        resize(900, 300)
        assert all(slow.in_view(joint) for joint in REST) and slow.drawn()[1] == 0, "the robot is cut off after a slow resize"
        if SHOTS:
            slow.page.locator("#preview3dView").screenshot(path=SHOTS / "narrow.png")
        resize(300, 900)
        assert slow.camera() == usual, "the usual view did not come back"

        slow.page.locator("#preview3dView canvas").hover()
        slow.page.mouse.wheel(0, -120)
        until(lambda: slow.camera() != usual, "the wheel did not zoom")
        zoomed = slow.camera()
        resize(900, 640)
        assert slow.camera() == zoomed, "a resize that cuts nothing off lost the zoom"

        # A bar as wide as the view leaves no room for error.
        slow.load("bar.glb", make_glb([{"name": "Robot", "children": [1]}, {"name": "Bar", "mesh": 0}], [((2, 0.2, 0.2), (0, 0, 0))]),
                  [{"name": "bar", "node": "Bar", "motion": "rotational", "axis": [0, 0, 1], "pivot": [0, 0, 0]}])
        for width in range(400, 340, -4):
            resize(width + 4, width)
            assert slow.in_view("bar"), f"a wide robot is cut off at {width} px"

    check("slow resize", slow_resize)

    def zoom_stays_in_its_tab():
        """The inspector cannot be zoomed, so it must not show the 3D tab's zoom."""
        problems = []
        for count, with_robot in ((1, False), (2, False), (3, False), (2, True)):
            names = ["LIFT", "ARM", "SPARE"][:count]
            board = json.loads(project({"SCORE": {"LIFT": "LIFT UP"}}, *(subsystem(name, n, "m", substate(f"{name} UP", 0.5)) for n, name in enumerate(names))))
            board["nodes"] = [{"id": "n", "itemId": "SCORE", "position": [200, 200], "notSide": None}]
            for direction in (-1, 1):
                label = f"{count} subsystems, {'a robot' if with_robot else 'placeholder'}, zoomed {'in' if direction < 0 else 'out'}"
                tabs = Editor(browser, project=json.dumps(board), reduced_motion="reduce")
                if with_robot:
                    tabs.tab("preview3d")
                    tabs.load()
                    tabs.link("LIFT", "elevator")
                    tabs.tab("fsm")
                tabs.page.locator("#board .node", has_text="SCORE").click()
                tabs.page.wait_for_selector("#inspectorContent canvas")
                tabs.values()
                tabs.frames(count=3)
                usual = tabs.camera()

                tabs.tab("preview3d")
                tabs.frames(count=3)
                before = tabs.camera()
                tabs.page.locator("#preview3dView canvas").hover()
                for _ in range(3):
                    tabs.page.mouse.wheel(0, 240 * direction)
                until(lambda: tabs.camera() != before, f"the wheel did not zoom: {label}")
                tabs.page.wait_for_timeout(200)
                zoomed = tabs.camera()
                tabs.frames("store.update('LIFT', { name: 'RENAMED' })", 3)
                scale = tabs.page.locator("#previewSetup .subsystem").first.locator("label:has-text('Scale') input")
                scale.fill("1.1")
                scale.blur()
                tabs.frames(count=3)
                assert tabs.camera() == zoomed, f"an edit lost the zoom: {label}"

                tabs.tab("fsm")
                tabs.page.wait_for_selector("#inspectorContent canvas")
                tabs.frames(count=3)
                if tabs.camera() != usual:
                    problems.append(label)
                tabs.page.close()
        assert not problems, f"the inspector shows the 3D tab's zoom with {'; '.join(problems)}"

    check("zoom stays in its tab", zoom_stays_in_its_tab)

    def rest_warnings():
        """A joint drawn at the end of its travel says so, also without a substate."""
        lift = {**subsystem("LIFT", 1, "m"), "visualization": {"offset": 5}}
        rest = Editor(browser, project=project({"DEFAULT": {"LIFT": "gone"}}, lift))
        rest.tab("preview3d")
        assert "LIFT: Deleted substate, past the end" in rest.status(), rest.status()
        rest.tab("subsystems")
        rest.page.locator(".hw-list-item .hw-item-name", has_text="LIFT").click()
        assert "LIFT: No substates yet, past the end" in rest.status("#subsystemPane"), rest.status("#subsystemPane")

    check("rest warnings", rest_warnings)

    def restored_context():
        lost = Editor(browser)
        lost.tab("preview3d")
        lost.values()
        lost.page.wait_for_timeout(1200)
        lost.page.evaluate("async () => (await import('./src/ui/banner.js')).hideBanner()")  # it lies over the picture
        view = lost.page.locator("#preview3dView canvas")
        before = view.screenshot()
        lost.page.evaluate("""() => new Promise((done) => {
            const canvas = document.querySelector('#preview3dView canvas');
            const context = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
            canvas.addEventListener('webglcontextlost', () => setTimeout(() => context.restoreContext(), 100), { once: true });
            canvas.addEventListener('webglcontextrestored', () => done(), { once: true });
            context.loseContext();
        })""")
        until(lambda: lost.looks_like(view.screenshot(), before), "the picture did not come back")

    check("restored context", restored_context)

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

    def storage_without_answer():
        """A write that is undone late, and a database that never answers, do not hold up the editor."""
        late = Editor(browser, """const put = IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put = function (...values) {
                const request = put.apply(this, values);
                request.addEventListener('success', () => this.transaction.abort());
                return request;
            };""")
        late.tab("preview3d")
        late.choose(("robot.glb", GLB), ("robot-model.json", model_json()))
        late.banner("will not be remembered")

        # The editor's own 5 seconds are shortened, so the test does not have to wait.
        silent = Editor(browser, """IDBFactory.prototype.open = () => ({});
            const wait = window.setTimeout;
            window.setTimeout = (action, time, ...values) => wait(action, time === 5000 ? 50 : time, ...values);""")
        silent.tab("preview3d")
        silent.banner("storage could not be read")
        silent.values()
        silent.choose(("robot.glb", GLB), ("robot-model.json", model_json()))
        silent.banner("will not be remembered")
        silent.link("ARM", "arm")
        silent.at(arm=(0, 1.05, 0))

    check("storage without an answer", storage_without_answer)

    def load_while_typing():
        """A model that finishes loading does not drop text still being typed."""
        slow = Editor(browser)
        slow.tab("preview3d")
        slow.page.wait_for_selector("#preview3dView canvas")
        slow.page.locator("#previewSetup label:has-text('Offset') input").first.click()
        slow.page.keyboard.press("ControlOrMeta+a")
        slow.page.keyboard.type("0.25")
        slow.load()
        assert json.loads(slow.snapshot())["items"][0].get("visualization") == {"offset": 0.25}, "the typed offset was dropped"

    check("load while typing", load_while_typing)

    check("unlimited travel", unlimited_travel)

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
        target.page.wait_for_function("async () => (await import('./src/views/preview-view.js')).previewInfo().values")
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

    def stuck_storage():
        stuck = Editor(browser)
        stuck.tab("preview3d")
        stuck.load("old.glb")
        stuck.page.evaluate("IDBObjectStore.prototype.delete = () => { throw new DOMException('stuck', 'UnknownError'); };" + NO_STORAGE + "null")
        stuck.choose(("new.glb", GLB), ("robot-model.json", model_json()))
        stuck.banner("will not be remembered")
        stuck.banner("may come back")
        assert stuck.model_name() == "new.glb", "the new model is not used"
        stuck.open()
        stuck.tab("preview3d")
        until(lambda: stuck.model_name() == "old.glb", "the old model did not come back, so the message is wrong")

    check("stuck storage", stuck_storage)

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
                const { loadedRobot } = await import('./src/views/preview-view.js');
                const { boxOf } = await import('./src/preview/model-loader.js');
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
            return other.page.evaluate("""async () => (await import('./src/views/preview-view.js')).loadedRobot().meshes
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

        other.open(other.snapshot())
        other.tab("preview3d")
        until(lambda: other.model_name() == "Bot", "the robot was not remembered")
        until(lambda: middle("Roller <2>") == [0.7, 0.5, 0.1], "the settings were lost")
        attached.select_option("")
        until(lambda: middle("Roller <2>") == [0.5, 0.3, 0.1], "the roller did not go back to the frame")
        other.choose(("empty.zip", b"PK\x05\x06" + bytes(18)))
        other.banner("There is no config.json in empty.zip")
        other.page.context.close()

    check("robot folder", robot_folder)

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
        allowed = (f"http://localhost:{server.server_port}/", "blob:", "data:",
                   "https://fonts.googleapis.com/", "https://fonts.gstatic.com/")
        outside = {url for url in requests if not url.startswith(allowed)}
        assert not outside, f"requests left this computer: {outside}"

    check("offline", stays_offline)

    browser.close()
server.shutdown()

for problem in failures + errors:
    print("FAIL", problem)
print(f"{len(failures)} failed checks, {len(errors)} page errors")
raise SystemExit(1 if failures or errors else 0)
