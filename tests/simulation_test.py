"""Browser test: the Simulation tab, with the robot on the 2023 field. Each check starts on a new page.

Run from the project root: python3 tests/simulation_test.py [firefox] [--times] [words of a check's name]  (needs Playwright)
"""
import sys

sys.dont_write_bytecode = True
from pages import *

state = lambda: page.evaluate("async () => (await import('./src/simulation/session.ts')).currentSession()?.state ?? null")
readings = lambda: page.inner_text(".simulation-readings")
press = lambda name: page.click(f"#simulationSide button:text-is('{name}')")


def open_robot():
    """A robot with a swerve drive D, an elevator E and a sensor."""
    start()
    tab("subsystems")
    page.select_option("#subsystemTypeSelect", label="Swerve drive")
    page.click("#addSubsystemBtn")
    page.evaluate("""async () => {
        const store = await import('./src/core/store.ts');
        const [drive] = store.list('subsystem');
        store.edit(drive.id, ({ swerve }) => ({ name: 'D', swerve: { ...swerve, params: { ...swerve.params, coupleRatio: 3.5714286,
            driveGearRatio: 6.75, steerGearRatio: 21.4285714, speedAt12Volts: 4.6 } } }));
        const motorId = store.add('motor', { name: 'LIFT', port: 20, canBus: 'CV', model: 'X60', color: 'black',
            config: { 'Feedback.SensorToMechanismRatio': 5 } }).id;
        store.add('subsystem', { name: 'E', unitBasis: 'rot', motorId, followers: [], substates: [], simulation: { mechanism: 'elevator', params: { sprocketRadius: 1, carriageMass: 10, minHeight: 0, maxHeight: 60 } } });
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
    ("leaving the tab", leaving_the_tab),
    ("not simulated", not_simulated),
    ("missing field", missing_field),
])
