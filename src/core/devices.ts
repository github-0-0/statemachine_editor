// Every wired device, for duplicate detection. Cameras have no port.
import * as store from "./store.ts";
import type { DeviceType, Finding, Subsystem } from "./types.ts";

// CAN IDs go up to 62. DIO ports 0-9 are on the roboRIO and 10-25 on its MXP port.
// Leave out the type for a motor.
export const maxPort = (deviceType?: DeviceType) => (deviceType === "DIO_DIGITAL_INPUT" ? 25 : 62);
export const isPort = (port: number, deviceType?: DeviceType) => Number.isInteger(port) && port >= 0 && port <= maxPort(deviceType);

// The bus a stored name means. No name is the roboRIO's bus.
function busOf(canBus: string | undefined) {
    const name = (canBus ?? "").trim();
    return name === "" || name.toLowerCase() === "rio" ? "rio" : name;
}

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

export interface MotorUse {
    subsystem: Subsystem;
    followerId?: string; // missing where the motor is the leader
}

// The places where a motor is chosen.
export function usesOf(motorId: string): MotorUse[] {
    return store.list("subsystem").flatMap((subsystem) => [
        ...(subsystem.motorId === motorId ? [{ subsystem }] : []),
        ...(subsystem.followers ?? []).filter((follower) => follower.motorId === motorId).map(({ id }) => ({ subsystem, followerId: id })),
    ]);
}

// A motor can do only one thing. The problem is at the last place that uses it.
export function sharedMotors(): Finding[] {
    return store.list("motor").flatMap(({ id, name }) => {
        const uses = usesOf(id);
        if (uses.length < 2) return [];
        const { subsystem, followerId } = uses.at(-1)!;
        const owners = [...new Set(uses.map((use) => use.subsystem.name))].join(", ");
        return [{ text: `motor ${name} is used ${uses.length} times: ${owners}`, entityId: subsystem.id, path: followerId ? [followerId, "motorId"] : ["motorId"] }];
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

// The lowest port that no device uses, or the highest valid one if all are taken.
export function nextPort(bus: string, dio: boolean) {
    const max = maxPort(dio ? "DIO_DIGITAL_INPUT" : undefined);
    const used = new Set(addresses().map((d) => d.address));
    let port = 0;
    while (port < max && used.has(addressOf(bus, port, dio))) port++;
    return port;
}
