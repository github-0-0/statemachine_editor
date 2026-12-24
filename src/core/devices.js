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

// `entityId` and `path` say where to change the address, see problems.js.
function addresses() {
    const result = [];
    const add = (name, type, bus, port, entityId, path) =>
        result.push({ name, type, address: addressOf(bus, port, type === "DIO_DIGITAL_INPUT"), entityId, path });

    for (const s of store.list("subsystem")) {
        add(s.name, "TALONFX", s.canBus, s.port, s.id, ["port"]);
        for (const f of s.followers ?? []) add(f.name, "TALONFX", f.canBus, f.port, s.id, [f.id, "port"]);
    }
    for (const s of store.list("sensor")) {
        if (s.deviceType !== "VISION") add(s.name, s.deviceType, s.canBus, s.port, s.id, ["port"]);
    }
    return result;
}

// Devices of different types can share a CAN ID. Each conflict is a problem of the first device in it.
export function conflicts() {
    const used = new Map();
    for (const device of addresses()) {
        const key = `${device.type} ${device.address}`;
        used.set(key, [...(used.get(key) ?? []), device]);
    }
    return [...used.values()].filter((devices) => devices.length > 1).map((devices) => {
        const [{ address, entityId, path }] = devices;
        return { text: `Duplicate ${address}: ${devices.map(({ name }) => name).join(", ")}`, entityId, path };
    });
}

// "*" is any CANivore, so it can be the same bus as every name except rio.
const canBeSameBus = (a, b) => a === b || ([a, b].includes("*") && ![a, b].includes("rio"));

// A follower listens to its leader over CAN, so both must be on the same bus.
export function strayFollowers() {
    return store.list("subsystem").flatMap(({ id, name, canBus, followers }) => (followers ?? [])
        .filter((f) => !canBeSameBus(busOf(f.canBus), busOf(canBus)))
        .map((f) => ({
            text: `${f.name} is on ${busOf(f.canBus)}, but its leader ${name} is on ${busOf(canBus)}`,
            entityId: id, path: [f.id, "canBus"],
        })));
}

// The lowest port that no device uses, or the highest valid one if all are taken.
export function nextPort(bus, dio) {
    const max = maxPort(dio ? "DIO_DIGITAL_INPUT" : undefined);
    const used = new Set(addresses().map((d) => d.address));
    let port = 0;
    while (port < max && used.has(addressOf(bus, port, dio))) port++;
    return port;
}
