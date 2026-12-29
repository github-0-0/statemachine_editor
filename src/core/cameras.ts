// The settings of vision cameras: Limelights, and USB cameras plugged into Systemcore. They look for AprilTags.
import { defaultParams, type Param } from "./registry.ts";
import * as store from "./store.ts";
import type { Finding, Params, Sensor } from "./types.ts";

// The place is that of the lens, measured from the middle of the robot on the floor.
const PLACE_SETTINGS: readonly Param[] = [
    ["forward", "Forward (in)", "number", 0],
    ["left", "Left (in)", "number", 0],
    ["up", "Up (in)", "number", 0],
    ["roll", "Roll to the right (deg)", "number", 0],
    ["tilt", "Tilt up (deg)", "number", 0],
    ["turn", "Turn left (deg)", "number", 0],
];
export const CAMERA_SETTINGS: readonly Param[] = [
    ["cameraName", "Camera name", "text", "limelight"], // in NetworkTables
    ...PLACE_SETTINGS,
    ["correctsPose", "Corrects the drive's position", "boolean", true],
];

const isCamera = ({ deviceType }: Sensor) => deviceType === "VISION";
export const cameras = () => store.list("sensor").filter(isCamera);

// Projects from before the settings have cameras without them.
export const cameraSettings = ({ camera }: Sensor): Params => ({ ...defaultParams({ label: "Camera", params: CAMERA_SETTINGS }), ...camera });

export const cameraName = (sensor: Sensor) => String(cameraSettings(sensor).cameraName).trim();

// Without a place, the one on the camera's own web page counts.
export const hasPlace = (sensor: Sensor) => PLACE_SETTINGS.some(([key]) => cameraSettings(sensor)[key] !== 0);

// The usual name can belong to only one camera. The next ones have to be named.
export function newCameraSettings(): Params {
    const settings = defaultParams({ label: "Camera", params: CAMERA_SETTINGS });
    const isTaken = cameras().some((sensor) => cameraName(sensor) === settings.cameraName);
    return isTaken ? { ...settings, cameraName: "" } : settings;
}

export function sameCameraNames(): Finding[] {
    const named = Map.groupBy(cameras().filter(cameraName), cameraName);
    return [...named].filter(([, sensors]) => sensors.length > 1).map(([name, sensors]) => ({
        text: `Duplicate camera name ${name}: ${sensors.map((sensor) => sensor.name).join(", ")}`, entityId: sensors[0].id, path: ["cameraName"],
    }));
}

export const unnamedCameras = (): Finding[] =>
    cameras().filter((sensor) => !cameraName(sensor)).map(({ id, name }) => ({ text: `${name}: enter its camera name`, entityId: id, path: ["cameraName"] }));
