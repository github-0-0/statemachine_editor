// Creates and updates the motors and sensors of a swerve drive. Each function here is one undo step.
import { busOf, isSameAddress, nextPort, usesOf } from "./devices.ts";
import { newMotorLook } from "./motors.ts";
import * as store from "./store.ts";
import { slotsOf, withDevice, withModule, CORNERS, type DeviceSlot } from "./swerve.ts";
import { changeConfig } from "./talonfx-config.ts";
import type { TunerConstants } from "./tuner-constants.ts";
import type { DeviceType, Motor, MotorConfig, MotorModel, Sensor, Subsystem, Swerve } from "./types.ts";

function deviceIn({ deviceTypes, id }: DeviceSlot): Motor | Sensor | undefined {
    if (!deviceTypes) return store.getAs("motor", id);
    const sensor = store.getAs("sensor", id);
    return sensor && deviceTypes.includes(sensor.deviceType) ? sensor : undefined;
}

const swerveOf = (subsystemId: string) => store.getAs("subsystem", subsystemId)?.swerve;
const save = (subsystemId: string, swerve: Swerve) => store.edit(subsystemId, (): Partial<Subsystem> => ({ swerve }));

function addDevice({ name: wanted, deviceTypes }: DeviceSlot, port: number, canBus: string) {
    const [deviceType] = deviceTypes ?? [];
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
function findUnused({ deviceTypes }: DeviceSlot, port: number, canBus: string) {
    const devices = deviceTypes ? store.list("sensor").filter((sensor) => deviceTypes.includes(sensor.deviceType)) : store.list("motor");
    return devices.find((device) => isSameAddress(device, { port, canBus }) && !usesOf(device.id).length);
}

interface Wanted {
    readonly port: number;
    readonly deviceType?: DeviceType; // if the file says which one of those that fit
    readonly model?: MotorModel;
    readonly config?: MotorConfig;
}
function wantedFor({ path: [place, device] }: DeviceSlot, { gyroPort, gyroType, driveModel, steerModel, modules }: TunerConstants): Wanted {
    if (place === "gyroId") return { port: gyroPort, deviceType: gyroType };
    const { driveMotorPort, steerMotorPort, encoderPort, driveConfig, steerConfig } = modules[place];
    if (device === "driveMotorId") return { port: driveMotorPort, model: driveModel, config: driveConfig };
    if (device === "steerMotorId") return { port: steerMotorPort, model: steerModel, config: steerConfig };
    return { port: encoderPort };
}

// Gives a drive what a TunerConstants.java says. What could not be read stays as it is. Its devices keep their names, so a file can be loaded again.
export function applyTunerConstants(subsystemId: string, constants: TunerConstants) {
    let swerve = swerveOf(subsystemId);
    if (!swerve) return;
    const canBus = busOf(constants.canBus);
    for (const slot of slotsOf(swerve)) {
        const { port, config, deviceType, model } = wantedFor(slot, constants);
        const { id } = deviceIn(slot) ?? findUnused(slot, port, canBus) ?? addDevice(slot, port, canBus);
        store.edit(id, (device: Motor | Sensor) => ({
            port, canBus, ...(deviceType && { deviceType }), ...(model && { model }),
            ...(config && changeConfig((device as Motor).config, { ...(device as Motor).config, ...config })),
        }));
        swerve = withDevice(swerve, slot.path, id);
        save(subsystemId, swerve); // so that the next one does not use the same device
    }
    for (const { corner } of CORNERS) swerve = withModule(swerve, corner, { params: { ...swerve.modules[corner].params, ...constants.modules[corner].params } });
    save(subsystemId, { ...swerve, tunerFile: constants.java, params: { ...swerve.params, ...constants.params } });
}
