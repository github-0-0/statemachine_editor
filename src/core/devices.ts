// Every wired device, for duplicate detection. Cameras have no port.
import * as store from "./store.ts";
import { slotsOf } from "./swerve.ts";
import type { DeviceType, Finding, Motor, Subsystem } from "./types.ts";

// CAN IDs go up to 62. DIO ports 0-9 are on the roboRIO and 10-25 on its MXP port.
// Leave out the type for a motor.
export const maxPort = (deviceType?: DeviceType) => (deviceType === "DIO_DIGITAL_INPUT" ? 25 : 62);
export const isPort = (port: number, deviceType?: DeviceType) => Number.isInteger(port) && port >= 0 && port <= maxPort(deviceType);

// The bus a stored name means. No name is the roboRIO's bus.
export function busOf(canBus: string | undefined) {
    const name = (canBus ?? "").trim();
    return name === "" || name.toLowerCase() === "rio" ? "rio" : name;
}

type Place = Pick<Motor, "port" | "canBus">;
export const isSameAddress = (a: Place, b: Place) => a.port === b.port && busOf(a.canBus) === busOf(b.canBus);

const addressOf = (bus: string | undefined, port: number, dio: boolean) => (dio ? `DIO port ${port}` : `CAN ID ${port} on ${busOf(bus)}`);

function addresses() {
    return store.list("motor", "sensor").map((device) => ({ device, type: device.kind === "motor" ? "TALONFX" as const : device.deviceType }))
        .filter(({ type }) => type !== "VISION").map(({ device: { id, name, canBus, port }, type }) => ({
            id, name, type, address: addressOf(canBus, port, type === "DIO_DIGITAL_INPUT"),
        }));
}
type Address = ReturnType<typeof addresses>[number];

// Devices of different types can share a CAN ID. Each conflict is a problem of the first device in it.
export function conflicts(): Finding[] {
    const used = new Map<string, Address[]>();
    for (const device of addresses()) {
        const key = `${device.type} ${device.address}`;
        used.set(key, [...(used.get(key) ?? []), device]);
    }
    return [...used.values()].filter((devices) => devices.length > 1).map((devices) => {
        const [{ id, address }] = devices;
        return { text: `Duplicate ${address}: ${devices.map(({ name }) => name).join(", ")}`, entityId: id, path: ["port"] };
    });
}

export interface DeviceUse {
    readonly subsystem: Subsystem;
    readonly role: string;
    readonly path: readonly string[]; // to the field where it is chosen
}

function* devicesOf(subsystem: Subsystem): Generator<DeviceUse & { readonly id: string | undefined }> {
    const { motorId, followers = [], swerve } = subsystem;
    yield { subsystem, id: motorId, role: "Leader", path: ["motorId"] };
    for (const follower of followers) yield { subsystem, id: follower.motorId, role: "Follower", path: [follower.id, "motorId"] };
    if (swerve) for (const { id, role, path } of slotsOf(swerve)) yield { subsystem, id, role, path };
}

// The places where subsystems use a motor or sensor.
export const usesOf = (deviceId: string): DeviceUse[] =>
    store.list("subsystem").flatMap((subsystem) => [...devicesOf(subsystem)].filter(({ id }) => id === deviceId));

// Such a motor has the settings of its leader, and its own are not used.
export function isOnlyFollower(motorId: string) {
    const uses = usesOf(motorId);
    return uses.length > 0 && uses.every(({ role }) => role === "Follower");
}

// A device can do only one thing. The problem is at the last place that uses it.
export function sharedDevices(): Finding[] {
    return store.list("motor", "sensor").flatMap(({ id, kind, name }) => {
        const uses = usesOf(id);
        if (uses.length < 2) return [];
        const { subsystem, path } = uses.at(-1)!;
        const owners = [...new Set(uses.map((use) => use.subsystem.name))].join(", ");
        return [{ text: `${kind} ${name} is used ${uses.length} times: ${owners}`, entityId: subsystem.id, path }];
    });
}

// "*" is any CANivore, so it can be the same bus as every name except rio.
const canBeSameBus = (a: string, b: string) => a === b || ([a, b].includes("*") && ![a, b].includes("rio"));

// A follower listens to its leader over CAN, so both must be on the same bus.
export function strayFollowers(): Finding[] {
    return store.list("subsystem").flatMap(({ motorId, followers = [] }) => {
        const leader = store.getAs("motor", motorId);
        if (!leader) return [];
        const motors = followers.map((follower) => store.getAs("motor", follower.motorId)).filter((motor) => motor !== undefined);
        return motors.filter(({ canBus }) => !canBeSameBus(busOf(canBus), busOf(leader.canBus))).map(({ id, name, canBus }) => ({
            text: `${name} is on ${busOf(canBus)}, but its leader ${leader.name} is on ${busOf(leader.canBus)}`,
            entityId: id, path: ["canBus"],
        }));
    });
}

// All devices of a swerve drive must be on the same bus, because Phoenix reads them together.
export function straySwerveDevices(): Finding[] {
    return store.list("subsystem").flatMap(({ name: driveName, swerve }) => {
        if (!swerve) return [];
        const devices = slotsOf(swerve).map(({ id }) => store.getAs("motor", id) ?? store.getAs("sensor", id)).filter((device) => device !== undefined);
        const [first, ...others] = devices;
        return others.filter(({ canBus }) => !canBeSameBus(busOf(canBus), busOf(first.canBus))).map(({ id, name, canBus }) => ({
            text: `${name} is on ${busOf(canBus)}, but ${first.name}, which ${driveName} uses too, is on ${busOf(first.canBus)}`,
            entityId: id, path: ["canBus"],
        }));
    });
}

// The lowest port that no device uses, or the highest valid one if all are taken.
export function nextPort(bus: string, dio: boolean) {
    const max = maxPort(dio ? "DIO_DIGITAL_INPUT" : undefined);
    const used = new Set(addresses().map((d) => d.address));
    let port = 0;
    while (port < max && used.has(addressOf(bus, port, dio))) port++;
    return port;
}
