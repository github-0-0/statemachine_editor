"""Browser check of the finished build: checks the types, builds the editor, and opens it as a website would show it.
Usage: python3 tests/build_test.py [firefox]. Needs Playwright.
The other browser tests use the source files, so this one only checks what a build can break."""
import shutil
import subprocess
import sys
import tempfile

from playwright.sync_api import expect, sync_playwright

from server import ROOT, serve

BROWSER = "firefox" if "firefox" in sys.argv[1:] else "chromium"


def build(folder):
    """The type check is a part of `npm run build`."""
    command = [shutil.which("npm"), "run", "build", "--", "--outDir", folder]
    result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    if result.returncode:
        raise SystemExit(f"The build failed.\n{result.stdout}{result.stderr}")


def check_bare_address(page, address):
    page.goto(f"{address}/")
    expect(page.locator("#addStateBtn")).to_be_visible()


def check_editor(page, address):
    page.goto(f"{address}/idx.html")
    page.click("#addStateBtn")
    page.fill(".add-menu input", "READY")
    page.keyboard.press("Enter")
    expect(page.locator("#board .node", has_text="READY")).to_be_visible()
    page.keyboard.press("Control+s")
    page.reload()
    page.click("[data-view-tab=saves]")
    expect(page.locator("#savedProjectsGrid")).to_contain_text("2 states")


def check_preview(page):
    """Three.js is in a file of its own, which is loaded only now."""
    page.click("[data-view-tab=subsystems]")
    page.fill("#subsystemName", "ARM")
    page.press("#subsystemName", "Enter")
    page.click("[data-view-tab=preview3d]")
    expect(page.locator(".preview-host canvas")).to_be_visible()


CONTRAST = """(theme) => {
    document.documentElement.dataset.theme = theme;
    const { color, backgroundColor } = getComputedStyle(document.querySelector("#pathsList .subsystem"));
    const brightness = (text) => text.match(/[\\d.]+/g).slice(0, 3)
        .map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4))
        .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
    const [dark, light] = [brightness(color), brightness(backgroundColor)].sort((a, b) => a - b);
    return (light + 0.05) / (dark + 0.05);
}"""


def check_colors(page):
    """The build rewrites light-dark(), which once gave the Paths tab dark text on dark purple."""
    page.click("[data-view-tab=paths]")
    for theme in ("light", "dark"):
        contrast = page.evaluate(CONTRAST, theme)
        assert contrast >= 4.5, f"the text on the Paths tab is hard to read in {theme} mode: {contrast:.1f}"


def check_guide(page, address):
    page.goto(f"{address}/idx.html")
    with page.expect_popup() as popup:
        page.get_by_role("link", name="Guide").click()
    expect(popup.value.locator("h1").first).to_be_visible()


def main():
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as playwright:
        build(folder)
        browser = getattr(playwright, BROWSER).launch()
        context = browser.new_context()
        errors = []
        context.on("weberror", lambda error: errors.append(str(error.error)))
        context.on("requestfailed", lambda request: errors.append(f"not loaded: {request.url}"))
        context.on("response", lambda response: response.status < 400 or errors.append(f"{response.status}: {response.url}"))
        page = context.new_page()
        address = serve(folder)
        check_bare_address(page, address)
        check_editor(page, address)
        check_preview(page)
        check_colors(page)
        check_guide(page, address)
        browser.close()
        if errors:
            raise SystemExit("\n".join(errors))
        print("The build works.")


main()
