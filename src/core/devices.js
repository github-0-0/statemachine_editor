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
    const result = [];
    const add = (name, type, bus, port) =>
        result.push({ name, type, address: addressOf(bus, port, type === "DIO_DIGITAL_INPUT") });

    for (const s of store.list("subsystem")) {
        add(s.name, "TALONFX", s.canBus, s.port);
        for (const f of s.followers ?? []) add(f.name, "TALONFX", f.canBus, f.port);
    }
    for (const s of store.list("sensor")) {
        if (s.deviceType !== "VISION") add(s.name, s.deviceType, s.canBus, s.port);
    }
    return result;
}

// Devices of different types can share a CAN ID.
export function conflicts() {
    const used = new Map();
    for (const { name, type, address } of addresses()) {
        const key = `${type} ${address}`;
        used.set(key, { address, names: [...(used.get(key)?.names ?? []), name] });
    }
    return [...used.values()].filter(({ names }) => names.length > 1).map(({ address, names }) => `${address}: ${names.join(", ")}`);
}

// "*" is any CANivore, so it can be the same bus as every name except rio.
const canBeSameBus = (a, b) => a === b || ([a, b].includes("*") && ![a, b].includes("rio"));

// A follower listens to its leader over CAN, so both must be on the same bus.
export function strayFollowers() {
    return store.list("subsystem").flatMap(({ name, canBus, followers }) => (followers ?? [])
        .filter((f) => !canBeSameBus(busOf(f.canBus), busOf(canBus)))
        .map((f) => `${f.name} is on ${busOf(f.canBus)}, but its leader ${name} is on ${busOf(canBus)}`));
}

// The lowest port that no device uses, or the highest valid one if all are taken.
export function nextPort(bus, dio) {
    const max = maxPort(dio ? "DIO_DIGITAL_INPUT" : undefined);
    const used = new Set(addresses().map((d) => d.address));
    let port = 0;
    while (port < max && used.has(addressOf(bus, port, dio))) port++;
    return port;
}
