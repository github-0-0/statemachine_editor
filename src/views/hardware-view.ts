// The Hardware tab: a card for each motor and sensor.
import { CAMERA_SETTINGS, WHY_PHOTON_WAITS, cameraSettings, changeCamera, isPhotonVision, newCameraSettings } from "../core/cameras.ts";
import { isOnlyFollower, maxPort, nextPort, usesOf, type DeviceUse } from "../core/devices.ts";
import { MOTOR_MODELS, newMotorLook } from "../core/motors.ts";
import { removeEntity } from "../core/project.ts";
import * as store from "../core/store.ts";
import { TALON_FX_CONFIG_SCHEMA, changeConfig, isChoice, type ConfigChanges, type ConfigField } from "../core/talonfx-config.ts";
import type { ConfigValue, DeviceType, Motor, MotorConfig, MotorModel, ParamValue, Sensor } from "../core/types.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import {
    addOnEnter, button, buttonRow, checkbox, element, emptyField, field, named, numberInput, select, textInput,
} from "../ui/controls.ts";
import { keyed, on, redraw } from "../ui/redraw.ts";
import { GROUP_NAMES, isShown, optionLabel, settingLabel } from "./config-names.ts";
import { goToSubsystem } from "./go-to.ts";
import { devicePicture, inMotorColor } from "./device-look.ts";
import { issueMark } from "./issues.ts";
import { paramControl } from "./param-fields.ts";

const openGroups = new Set<string>(); // stays open across re-renders
let copiedConfig: MotorConfig | null = null;

function nameInput({ id, kind, name: value }: Motor | Sensor) {
    const input = textInput(value, (text) => store.rename(id, text));
    input.classList.add("hw-name-input");
    return named(`Name of ${kind} ${value}`, input);
}

// The card of a motor or sensor: a line with its picture and name, then its fields.
function deviceCard(device: Motor | Sensor, className: string, fields: readonly HTMLElement[]) {
    const card = element("div", "", `device-card ${className} glass no-active`);
    const header = element("div", "", "leftright");
    const remove = named(`Delete ${device.kind} ${device.name}`, button("×", "Delete", () => removeEntity(device.id)));
    header.append(...[devicePicture(device), nameInput(device), issueMark(device.id), remove].filter((el) => el !== null));
    card.append(header, ...fields);
    return keyed(device.id, card);
}

const setter = (id: string) => (changes: Partial<Sensor>) => store.edit(id, () => changes);

function portField(label: string, device: Motor | Sensor) {
    const limits = { min: 0, max: maxPort(device.kind === "sensor" ? device.deviceType : undefined), integer: true };
    return keyed("port", field(label, numberInput(device.port, limits, (next) => setter(device.id)({ port: next }))));
}

const busField = ({ id, canBus }: Motor | Sensor) => keyed("canBus", field("CAN bus", textInput(canBus ?? "rio", (next) => setter(id)({ canBus: next }))));

function configControl(key: string, allowed: ConfigField[2], value: ConfigValue, save: (next: ConfigValue) => void) {
    if (typeof value === "boolean") return checkbox(value, save);
    if (isChoice(allowed)) return select(allowed.map((option) => [String(option), optionLabel(key, option)]), value as string, save);
    return numberInput(value as number, allowed, save);
}

function configGroups(motor: Motor) {
    const config = motor.config ?? {};
    const set = (changes: ConfigChanges) => store.edit(motor.id, (current: Motor) => changeConfig(current.config, { ...current.config, ...changes }));
    const reset = (keys: readonly string[]) => set(Object.fromEntries(keys.map((key) => [key, undefined])));

    return Object.entries(TALON_FX_CONFIG_SCHEMA).map(([group, fields]) => {
        const groupName = GROUP_NAMES[group];
        const groupId = `${motor.id}.${group}`;
        const details = element("details");
        details.open = openGroups.has(groupId);
        on(details, "toggle", ({ currentTarget }) => openGroups[currentTarget.open ? "add" : "delete"](groupId));
        details.append(element("summary", groupName));
        for (const [name, fallback, allowed] of fields) {
            const key = `${group}.${name}`;
            if (!isShown(key)) continue;
            const value = config[key] ?? fallback;
            const label = settingLabel(key);
            const row = field(label, named(`${groupName} ${label}`, configControl(key, allowed, value, (next) => set({ [key]: next }))));
            row.append(named(`Reset ${groupName} ${label}`, button("↺", `Reset ${label}`, () => reset([key]))));
            details.append(keyed(key, row));
        }
        details.append(buttonRow(named(`Reset group ${groupName}`,
            button("Reset group", `Reset ${groupName}`, () => reset(fields.map(([n]) => `${group}.${n}`))))));
        return details;
    });
}

// Which subsystems use the motor or sensor. A click opens the subsystem.
function useLine(uses: readonly DeviceUse[]) {
    const line = element("p", uses.length ? "" : "No subsystem uses it yet.", "motor-use");
    for (const { subsystem, role, path } of uses) {
        line.append(keyed(`${subsystem.id} ${path.join(" ")}`,
            button(`${role} of ${subsystem.name}`, "Open this subsystem", () => goToSubsystem(subsystem.id, path))));
    }
    return line;
}

function settings(motor: Motor) {
    const paste = button("Paste config", "Replace these settings with the copied ones",
        () => store.edit(motor.id, ({ config }: Motor) => changeConfig(config, copiedConfig!)));
    paste.disabled = !copiedConfig;
    return [
        ...configGroups(motor),
        buttonRow(button("Copy config", "Copy these TalonFX settings", () => store.edit(motor.id, ({ config }: Motor) => {
            copiedConfig = { ...config };
            return {}; // redraws, which turns on "Paste config"
        })), paste),
    ];
}

function motorCard(motor: Motor) {
    const uses = usesOf(motor.id);
    const models = Object.entries(MOTOR_MODELS);
    return inMotorColor(motor, deviceCard(motor, "motor", [
        keyed("model", field("Model", select(models, motor.model, (model) => store.edit(motor.id, () => ({ model: model as MotorModel }))))),
        portField("CAN ID", motor),
        busField(motor),
        useLine(uses),
        ...(uses.some(({ path }) => path[1] === "driveMotorId")
            ? [element("p", "The slip current of the swerve drive replaces its StatorCurrentLimit.", "inspector-hint")] : []),
        ...(isOnlyFollower(motor.id) ? [element("p", "It has the settings of its leader.", "inspector-hint")] : settings(motor)),
    ]));
}

const hint = (text: string) => element("p", text, "inspector-hint");

function cameraFields(sensor: Sensor) {
    const settings = cameraSettings(sensor);
    const rows = CAMERA_SETTINGS.map((param) => {
        const [key, label] = param;
        const save = (value: ParamValue) => store.edit(sensor.id, (current: Sensor) => ({ camera: changeCamera(current, key, value) }));
        return keyed(key, field(label, paramControl(param, settings, save)));
    });
    const [about, place] = isPhotonVision(sensor)
        ? [`Its name is on PhotonVision's web page. The robot cannot use it yet, because ${WHY_PHOTON_WAITS}.`, "PhotonVision does not know this place."]
        : ["A Limelight, or a USB camera on Systemcore. Those are called limelightsc0 to limelightsc3.", "If all are 0, the position on the camera's own web page counts."];
    return [hint(about), ...rows, hint(`Measure from the middle of the robot on the floor. ${place}`)];
}

function sensorCard(sensor: Sensor) {
    const { deviceType } = sensor;
    const type = element("p", deviceType, "device-type");
    if (deviceType === "VISION") return deviceCard(sensor, "sensor-block", [type, ...cameraFields(sensor)]);
    if (deviceType === "CANANDCOLOR") {
        // Its library, ReduxLib, takes only an ID.
        return deviceCard(sensor, "sensor-block", [type, portField("CAN ID", sensor), hint("Connect it to the roboRIO's own CAN bus.")]);
    }
    const uses = usesOf(sensor.id);
    const isDio = deviceType === "DIO_DIGITAL_INPUT";
    return deviceCard(sensor, "sensor-block", [
        type,
        portField(isDio ? "DIO port" : "CAN ID", sensor),
        isDio ? field("Inverted", checkbox(sensor.inverted, (inverted) => setter(sensor.id)({ inverted }))) : busField(sensor),
        ...(uses.length ? [useLine(uses)] : []),
    ]);
}

export function renderHardware() {
    redraw(byId("motorCards"), "", () => store.list("motor").map(motorCard));
    redraw(byId("sensorCards"), "", () => store.list("sensor").map(sensorCard));
}

export function setupHardwareAdders() {
    const types: DeviceType[] = ["DIO_DIGITAL_INPUT", "CANRANGE", "CANANDCOLOR", "CANCODER", "PIGEON2", "PIGEON3", "VISION"];
    byId("sensorTypeSelect").replaceChildren(...types.map((type) => new Option(type)));

    // `add` puts the device with this name in the store.
    function addDevice(kind: "motor" | "sensor", input: HTMLInputElement, add: (name: string) => void) {
        const name = input.value.trim().toUpperCase() || store.freeName(kind.toUpperCase(), store.list(kind).map((e) => e.name));
        if (store.isNameTaken({ kind, name })) return showBanner(`"${name}" already exists.`);
        add(name);
        emptyField(input);
        clearError();
    }
    byId("addMotorBtn").addEventListener("click", () => {
        const canBus = store.list("motor").at(-1)?.canBus ?? "rio"; // most robots have all motors on one bus
        addDevice("motor", byId("motorName"), (name) => store.add("motor", { port: nextPort(canBus, false), canBus, name, ...newMotorLook() }));
    });
    byId("addSensorBtn").addEventListener("click", () => {
        const deviceType = byId<HTMLSelectElement>("sensorTypeSelect").value as DeviceType;
        addDevice("sensor", byId("sensorName"), (name) =>
            store.add("sensor", {
                deviceType, port: nextPort("rio", deviceType === "DIO_DIGITAL_INPUT"), name,
                ...(deviceType === "VISION" && { camera: newCameraSettings() }),
            }));
    });
    addOnEnter(byId("addMotorBtn"), byId("motorName"));
    addOnEnter(byId("addSensorBtn"), byId("sensorName"));
}
