// Creates and updates the motors and sensors of a swerve drive. Each function here is one undo step.
import { busOf, isSameAddress, nextPort, usesOf } from "./devices.ts";
import { newMotorLook } from "./motors.ts";
import * as store from "./store.ts";
import { slotsOf, withDevice, withModule, CORNERS, type DeviceSlot } from "./swerve.ts";
import { changeConfig } from "./talonfx-config.ts";
import type { TunerConstants } from "./tuner-constants.ts";
import type { Motor, MotorConfig, Sensor, Subsystem, Swerve } from "./types.ts";

function deviceIn({ deviceType, id }: DeviceSlot): Motor | Sensor | undefined {
    if (!deviceType) return store.getAs("motor", id);
    const sensor = store.getAs("sensor", id);
    return sensor?.deviceType === deviceType ? sensor : undefined;
}

const swerveOf = (subsystemId: string) => store.getAs("subsystem", subsystemId)?.swerve;
const save = (subsystemId: string, swerve: Swerve) => store.edit(subsystemId, (): Partial<Subsystem> => ({ swerve }));

function addDevice({ name: wanted, deviceType }: DeviceSlot, port: number, canBus: string) {
    const kind = deviceType ? "sensor" : "motor";
    const name = store.nameOrNext(wanted, store.list(kind).map((device) => device.name));
    if (deviceType) return store.add("sensor", { name, deviceType, port, canBus });
    return store.add("motor", { name, port, canBus, ...newMotorLook() });
}

// Adds a new device wherever none is chosen, on the bus of those that are.
export function addMissingDevices(subsystemId: string) {
    let swerve = swerveOf(subsystemId);
    if (!swerve) return;
    const slots = slotsOf(swerve);
    const canBus = slots.map(deviceIn).find((device) => device)?.canBus ?? store.list("motor").at(-1)?.canBus ?? "rio";
    for (const slot of slots) if (!deviceIn(slot)) swerve = withDevice(swerve, slot.path, addDevice(slot, nextPort(canBus, false), canBus).id);
    save(subsystemId, swerve);
}

// A device that the project has already, at this address and not used by anything.
function findUnused({ deviceType }: DeviceSlot, port: number, canBus: string) {
    const devices = deviceType ? store.list("sensor").filter((sensor) => sensor.deviceType === deviceType) : store.list("motor");
    return devices.find((device) => isSameAddress(device, { port, canBus }) && !usesOf(device.id).length);
}

// Everything in Slot0 is replaced. Settings that the file does not have stay.
function withTunerConfig(config: MotorConfig = {}, next: MotorConfig) {
    const others = Object.fromEntries(Object.entries(config).filter(([key]) => !key.startsWith("Slot0.")));
    return changeConfig(config, { ...others, ...next });
}

function wantedFor({ path: [place, device] }: DeviceSlot, { gyroPort, modules }: TunerConstants): { port: number; config?: MotorConfig } {
    if (place === "gyroId") return { port: gyroPort };
    const { driveMotorPort, steerMotorPort, encoderPort, driveConfig, steerConfig } = modules[place];
    if (device === "driveMotorId") return { port: driveMotorPort, config: driveConfig };
    if (device === "steerMotorId") return { port: steerMotorPort, config: steerConfig };
    return { port: encoderPort };
}

// Gives a drive what a TunerConstants.java says. Its devices keep their names, so a file can be loaded again.
export function applyTunerConstants(subsystemId: string, constants: TunerConstants) {
    let swerve = swerveOf(subsystemId);
    if (!swerve) return;
    const canBus = busOf(constants.canBus);
    for (const slot of slotsOf(swerve)) {
        const { port, config } = wantedFor(slot, constants);
        const { id } = deviceIn(slot) ?? findUnused(slot, port, canBus) ?? addDevice(slot, port, canBus);
        store.edit(id, (device: Motor | Sensor) => ({ port, canBus, ...(config && withTunerConfig((device as Motor).config, config)) }));
        swerve = withDevice(swerve, slot.path, id);
        save(subsystemId, swerve); // so that the next one does not use the same device
    }
    for (const { corner } of CORNERS) swerve = withModule(swerve, corner, { params: constants.modules[corner].params });
    save(subsystemId, { ...swerve, params: constants.params });
}
