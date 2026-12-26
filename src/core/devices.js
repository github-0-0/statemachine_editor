// Every wired device, for duplicate detection. Cameras have no port.
import * as store from "./store.js";

// CAN IDs go up to 62. DIO ports 0-9 are on the roboRIO and 10-25 on its MXP port.
export const maxPort = (deviceType) => (deviceType === "DIO_DIGITAL_INPUT" ? 25 : 62);
export const isPort = (port, deviceType) => Number.isInteger(port) && port >= 0 && port <= maxPort(deviceType);

// The bus a stored name means. No name is the roboRIO's bus.
function busOf(canBus) {
    const name = (canBus ?? "").trim();
    return name === "" || name.toLowerCase() === "rio" ? "rio" : name;
}

const addressOf = (bus, port, dio) => (dio ? `DIO port ${port}` : `CAN ID ${port} on ${busOf(bus)}`);

function addresses() {
    return store.list("motor", "sensor").filter(({ deviceType }) => deviceType !== "VISION").map(({ id, kind, name, deviceType, canBus, port }) => ({
        id, name, type: kind === "motor" ? "TALONFX" : deviceType,
        address: addressOf(canBus, port, deviceType === "DIO_DIGITAL_INPUT"),
    }));
}

// Devices of different types can share a CAN ID. Each conflict is a problem of the first device in it.
export function conflicts() {
    const used = new Map();
    for (const device of addresses()) {
        const key = `${device.type} ${device.address}`;
        used.set(key, [...(used.get(key) ?? []), device]);
    }
    return [...used.values()].filter((devices) => devices.length > 1).map((devices) => {
        const [{ id, address }] = devices;
        return { text: `Duplicate ${address}: ${devices.map(({ name }) => name).join(", ")}`, entityId: id, path: ["port"] };
    });
}

// The places where a motor is chosen: { subsystem, followerId }, without a `followerId` where it is the leader.
export function usesOf(motorId) {
    return store.list("subsystem").flatMap((subsystem) => [
        ...(subsystem.motorId === motorId ? [{ subsystem }] : []),
        ...(subsystem.followers ?? []).filter((follower) => follower.motorId === motorId).map(({ id }) => ({ subsystem, followerId: id })),
    ]);
}

// A motor can do only one thing. The problem is at the last place that uses it.
export function sharedMotors() {
    return store.list("motor").flatMap(({ id, name }) => {
        const uses = usesOf(id);
        if (uses.length < 2) return [];
        const { subsystem, followerId } = uses.at(-1);
        const owners = [...new Set(uses.map((use) => use.subsystem.name))].join(", ");
        return [{ text: `motor ${name} is used ${uses.length} times: ${owners}`, entityId: subsystem.id, path: [followerId, "motorId"].filter(Boolean) }];
    });
}

// "*" is any CANivore, so it can be the same bus as every name except rio.
const canBeSameBus = (a, b) => a === b || ([a, b].includes("*") && ![a, b].includes("rio"));

// A follower listens to its leader over CAN, so both must be on the same bus.
export function strayFollowers() {
    return store.list("subsystem").flatMap(({ motorId, followers = [] }) => {
        const leader = store.get(motorId);
        const motors = followers.map((follower) => store.get(follower.motorId)).filter(Boolean);
        return motors.filter(({ canBus }) => leader && !canBeSameBus(busOf(canBus), busOf(leader.canBus))).map(({ id, name, canBus }) => ({
            text: `${name} is on ${busOf(canBus)}, but its leader ${leader.name} is on ${busOf(leader.canBus)}`,
            entityId: id, path: ["canBus"],
        }));
    });
}

// The lowest port that no device uses, or the highest valid one if all are taken.
export function nextPort(bus, dio) {
    const max = maxPort(dio ? "DIO_DIGITAL_INPUT" : undefined);
    const used = new Set(addresses().map((d) => d.address));
    let port = 0;
    while (port < max && used.has(addressOf(bus, port, dio))) port++;
    return port;
}
