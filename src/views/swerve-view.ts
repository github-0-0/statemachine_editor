// The cards of a swerve drive on the Subsystems tab: loading a file, its settings, and the devices of each wheel.
import { usesOf } from "../core/devices.ts";
import { usersOf } from "../core/machines.ts";
import type { Param } from "../core/registry.ts";
import * as store from "../core/store.ts";
import {
    CORNERS, DRIVETRAIN_SETTINGS, MODULE_SETTINGS, MOTION_SETTINGS, slotsOf, withDevice, withModule, type DeviceSlot, type SwerveSubsystem,
} from "../core/swerve.ts";
import { addMissingDevices, applyTunerConstants } from "../core/swerve-devices.ts";
import { parseTunerConstants, type TunerConstants } from "../core/tuner-constants.ts";
import type { Params, ParamValue, Subsystem, Swerve } from "../core/types.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import { button, buttonRow, element, field, ignoreHeldKeys, named, select, type SelectOption } from "../ui/controls.ts";
import { keyed } from "../ui/redraw.ts";
import { devicePicture, inMotorColor } from "./device-look.ts";
import { goToDevice } from "./go-to.ts";
import { paramControl, withLinked } from "./param-fields.ts";
import { selectedSubsystem } from "./selected-subsystem.ts";

const editSwerve = (id: string, change: (swerve: Swerve) => Swerve) =>
    store.edit(id, ({ swerve }: Subsystem): Partial<Subsystem> => (swerve ? { swerve: change(swerve) } : {}));

function settingRows(schema: readonly Param[], params: Params, place: string, save: (key: string, value: ParamValue) => void) {
    return schema.map((param) => {
        const [key, label] = param;
        const control = paramControl(param, params, (value) => save(key, value));
        return keyed(key, field(label, place ? named(`${place} ${label}`, control) : control));
    });
}

const driveSettings = ({ id, swerve }: SwerveSubsystem, schema: readonly Param[]) =>
    settingRows(schema, swerve.params, "", (key, value) => editSwerve(id, (current) => ({ ...current, params: { ...current.params, [key]: value } })));

// The row to choose a motor or sensor, and to go to its card.
function deviceField(subsystem: SwerveSubsystem, { path, role, deviceTypes, id }: DeviceSlot, label = role) {
    const devices = deviceTypes ? store.list("sensor").filter((sensor) => deviceTypes.includes(sensor.deviceType)) : store.list("motor");
    const options = devices.map((device): SelectOption => {
        const [use] = usesOf(device.id).filter((other) => other.subsystem.id !== subsystem.id || other.role !== role);
        return [device.id, use ? `${device.name} (${use.role.toLowerCase()} of ${use.subsystem.name})` : device.name];
    });
    const control = select(withLinked([["", "Choose…"], ...options], id, deviceTypes ? "sensor" : "motor"), id,
        (next) => editSwerve(subsystem.id, (swerve) => withDevice(swerve, path, next)));
    const row = field(label, named(role, control));
    row.classList.add("motor-row");
    const device = devices.find((other) => other.id === id);
    if (device) {
        control.before(devicePicture(device));
        row.append(named(`Edit the ${role.toLowerCase()}`, button("Edit", "Open this device on the Hardware tab", () => goToDevice(device.id))));
        if (device.kind === "motor") inMotorColor(device, row);
    }
    return keyed(path.at(-1)!, row);
}

function setupCard(subsystem: SwerveSubsystem, slots: readonly DeviceSlot[]) {
    const { id, name } = subsystem;
    const card = keyed("setup", element("div", "", "subsystem glass no-active"));
    const missing = slots.filter((slot) => !slot.id).length;
    const load = button("Load CTRE file", "Choose the TunerConstants.java that Tuner X generated", () => byId("tunerConstantsFile").click());
    const add = button("Add missing devices", "Add a motor or sensor for each one that is not chosen", () => {
        addMissingDevices(id);
        clearError();
    });
    add.disabled = !missing;
    const users = usersOf(id).map((machine) => machine.name).join(", ");
    card.append(
        element("h3", `${name} swerve drive`),
        element("p", "Load the TunerConstants.java of Tuner X, or choose 8 motors, 4 CANcoders and a Pigeon yourself.", "inspector-hint"),
        buttonRow(load, ignoreHeldKeys(add)),
        element("p", users ? `Used by ${users}.`
            : "Use it in the state machines on top, such as TELEOP and each auto routine. The machine below them then moves only the rest of the robot.", "inspector-hint"),
        deviceField(subsystem, slots.find(({ path }) => path[0] === "gyroId")!),
        ...driveSettings(subsystem, DRIVETRAIN_SETTINGS),
    );
    return card;
}

function motionCard(subsystem: SwerveSubsystem) {
    const card = keyed("motion", element("div", "", "subsystem glass no-active"));
    card.append(
        element("h3", "How it moves"),
        element("p", "Point is for going to a point, and Path for following a path. Turn is for the heading of the robot.", "inspector-hint"),
        ...driveSettings(subsystem, MOTION_SETTINGS),
    );
    return card;
}

const DEVICE_LABELS = { gyroId: "Gyro", driveMotorId: "Drive motor", steerMotorId: "Steer motor", encoderId: "Encoder" };

export function swerveCards(subsystem: SwerveSubsystem) {
    const slots = slotsOf(subsystem.swerve);
    const moduleCards = CORNERS.map(({ corner, label }) => {
        const card = keyed(corner, element("div", "", "subsystem glass no-active"));
        card.append(
            element("h3", label),
            ...slots.filter(({ path }) => path[0] === corner).map((slot) => deviceField(subsystem, slot, DEVICE_LABELS[slot.path.at(-1) as keyof typeof DEVICE_LABELS])),
            ...settingRows(MODULE_SETTINGS, subsystem.swerve.modules[corner].params, label, (key, value) => editSwerve(subsystem.id, (swerve) =>
                withModule(swerve, corner, { params: { ...swerve.modules[corner].params, [key]: value } }))),
        );
        return card;
    });
    return [setupCard(subsystem, slots), ...moduleCards, motionCard(subsystem)];
}

async function loadTunerConstants(subsystemId: string, file: File) {
    let constants: TunerConstants;
    try {
        constants = parseTunerConstants(await file.text());
    } catch (error) {
        return showBanner(`"${file.name}" was not loaded. ${(error as Error).message}`);
    }
    applyTunerConstants(subsystemId, constants);
    const { skipped } = constants;
    const note = skipped.length ? ` The editor could not work out these values, so check them: ${skipped.join(", ")}.` : "";
    showBanner(`Loaded "${file.name}": 8 motors, 4 CANcoders and a Pigeon.${note}`, !note);
}

export function setupTunerFile() {
    const input = byId<HTMLInputElement>("tunerConstantsFile");
    input.addEventListener("change", () => {
        const [file] = input.files!;
        input.value = ""; // so the same file can be chosen again
        const drive = selectedSubsystem();
        if (file && drive) loadTunerConstants(drive.id, file);
    });
}
