// Every wired device, for duplicate detection. Cameras have no port.
import * as store from "./store.js";

export function addresses() {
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

export function nextPort(bus, dio) {
    const used = new Set(addresses().map((d) => d.address));
    let port = 0;
    while (used.has(dio ? `DIO port ${port}` : `CAN ID ${port} on ${bus}`)) port++;
    return port;
}
