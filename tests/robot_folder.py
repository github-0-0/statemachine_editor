"""A folder in the browser's own storage that stands for the robot project that a person would choose."""
from pages import page, question

MARK = ".wpilib/wpilib_preferences.json"  # every robot project has it
robot = lambda: page.locator("#robotProject")

FILES = """async ([path, text]) => {
    const names = path.split("/");
    let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("Robot", { create: true });
    for (const name of names.slice(0, -1)) folder = await folder.getDirectoryHandle(name, { create: true });
    const file = folder.getFileHandle(names.at(-1), { create: text !== null });
    if (text === null) {
        const handle = await file.catch(() => null);
        const content = async () => (await handle.getFile()).text();
        // The editor can replace the file between the two steps of reading it. Then it is read again.
        return handle && content().catch((error) => (error.name === "NotReadableError" ? content() : Promise.reject(error)));
    }
    const stream = await (await file).createWritable();
    await stream.write(text);
    await stream.close();
}"""


def read(path):
    """The text of this file in the robot project, or None if there is no such file."""
    return page.evaluate(FILES, [path, None])


def write(path, text):
    page.evaluate(FILES, [path, text])


def press_in_folder(name):
    robot().get_by_role("button", name=name, exact=True).click()


def answer(question_part, is_yes):
    page.wait_for_selector("#confirmDialogue[open]")
    assert question_part in question(), question()
    page.click("#confirmOkBtn" if is_yes else "#confirmCancelBtn")


def stand_in_for_dialog():
    page.evaluate("""() => { window.showDirectoryPicker = async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle("Robot", { create: true }); }""")


def delete(path):
    page.evaluate("""async (path) => {
        const names = path.split("/");
        let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("Robot");
        for (const name of names.slice(0, -1)) folder = await folder.getDirectoryHandle(name);
        await folder.removeEntry(names.at(-1));
    }""", path)
