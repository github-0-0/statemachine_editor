// Every wired device, for duplicate detection. Cameras have no port.
import * as store from "./store.js";

// CAN IDs go up to 62. DIO ports 0-9 are on the roboRIO and 10-25 on its MXP port.
export const maxPort = (deviceType) => (deviceType === "DIO_DIGITAL_INPUT" ? 25 : 62);
export const isPort = (port, deviceType) => Number.isInteger(port) && port >= 0 && port <= maxPort(deviceType);

function addresses() {
    const result = [];
    const add = (name, bus, port, dio = false) =>
        result.push({ name, address: dio ? `DIO port ${port}` : `CAN ID ${port} on ${bus || "rio"}` });

    for (const s of store.list("subsystem")) {
        add(s.name, s.canBus, s.port);
        for (const f of s.followers ?? []) add(f.name, f.canBus, f.port);
    }
    for (const s of store.list("sensor")) {
        if (s.deviceType !== "VISION") add(s.name, s.canBus, s.port, s.deviceType === "DIO_DIGITAL_INPUT");
    }
    return result;
}

export function conflicts() {
    const used = new Map();
    for (const { name, address } of addresses()) used.set(address, [...(used.get(address) ?? []), name]);
    return [...used].filter(([, names]) => names.length > 1).map(([address, names]) => `${address}: ${names.join(", ")}`);
}

// The lowest free port, or the highest valid one if all are taken.
export function nextPort(bus, dio) {
    const max = maxPort(dio ? "DIO_DIGITAL_INPUT" : undefined);
    const used = new Set(addresses().map((d) => d.address));
    let port = 0;
    while (port < max && used.has(dio ? `DIO port ${port}` : `CAN ID ${port} on ${bus}`)) port++;
    return port;
}
