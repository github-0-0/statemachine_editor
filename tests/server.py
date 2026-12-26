"""Serves the editor to a browser test. Needs Node and the packages from `npm install`."""
import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent.parent


def serve(*arguments):
    """Starts tests/serve.js and returns the address of the editor's folder. The server ends with this program."""
    if not (ROOT / "node_modules").exists():
        raise SystemExit("Run `npm install` first.")
    # Its input closes when this program ends, also after a crash.
    process = subprocess.Popen(["node", ROOT / "tests" / "serve.js", *arguments], cwd=ROOT,
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    port = process.stdout.readline().strip()
    if not port:
        raise SystemExit("The server for the test did not start.")
    return f"http://localhost:{port}"
