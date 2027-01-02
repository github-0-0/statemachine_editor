// The settings of vision cameras, which look for AprilTags. Limelight's software reads Limelights and USB cameras plugged
// into Systemcore, and PhotonVision reads other cameras.
import { defaultParams, type Param } from "./registry.ts";
import * as store from "./store.ts";
import type { Finding, Params, ParamValue, Sensor } from "./types.ts";

export const LIMELIGHT = "Limelight";
export const PHOTON_VISION = "PhotonVision";

// Until PhotonLib works with the WPILib of the robot library. Then remove this and what uses it.
export const WHY_PHOTON_WAITS = "PhotonLib is not out for WPILib 2027 beta yet";

// The place is that of the lens, measured from the middle of the robot on the floor.
const PLACE_SETTINGS: readonly Param[] = [
    ["forward", "Forward (in)", "number", 0],
    ["left", "Left (in)", "number", 0],
    ["up", "Up (in)", "number", 0],
    ["roll", "Roll to the right (deg)", "number", 0],
    ["tilt", "Tilt up (deg)", "number", 0],
    ["turn", "Turn left (deg)", "number", 0],
];
const USUAL_NAME = "limelight"; // of a Limelight that nobody has renamed
export const CAMERA_SETTINGS: readonly Param[] = [
    ["software", "Software", "choice", LIMELIGHT, [LIMELIGHT, PHOTON_VISION]],
    ["cameraName", "Camera name", "text", USUAL_NAME], // in NetworkTables
    ...PLACE_SETTINGS,
    ["correctsPose", "Corrects the drive's position", "boolean", true],
];

const isCamera = ({ deviceType }: Sensor) => deviceType === "VISION";
export const cameras = () => store.list("sensor").filter(isCamera);

// Projects from before the settings have cameras without them.
export const cameraSettings = ({ camera }: Sensor): Params => ({ ...defaultParams({ label: "Camera", params: CAMERA_SETTINGS }), ...camera });

export const cameraName = (sensor: Sensor) => String(cameraSettings(sensor).cameraName).trim();

export const isPhotonVision = (sensor: Sensor) => cameraSettings(sensor).software === PHOTON_VISION;

// Why the robot cannot use a sensor yet, if it is such a camera.
export const whyCameraWaits = (sensor: Sensor) => (isCamera(sensor) && isPhotonVision(sensor) ? WHY_PHOTON_WAITS : undefined);

// Without a place, the one on a Limelight's own web page counts. PhotonVision does not have one.
export const hasPlace = (sensor: Sensor) => PLACE_SETTINGS.some(([key]) => cameraSettings(sensor)[key] !== 0);

// The usual name can belong to only one camera. The next ones have to be named.
const freeName = () => (cameras().some((sensor) => !isPhotonVision(sensor) && cameraName(sensor) === USUAL_NAME) ? "" : USUAL_NAME);

export const newCameraSettings = (): Params =>
    ({ ...defaultParams({ label: "Camera", params: CAMERA_SETTINGS }), cameraName: freeName() });

// Changes one setting. The usual name of a Limelight means nothing to PhotonVision, so it goes and comes with the software.
export function changeCamera(sensor: Sensor, key: string, value: ParamValue): Params {
    const settings = cameraSettings(sensor);
    const name = cameraName(sensor);
    if (key !== "software" || value === settings.software || (name && name !== USUAL_NAME)) return { ...settings, [key]: value };
    return { ...settings, software: value, cameraName: value === PHOTON_VISION ? "" : freeName() };
}

export function sameCameraNames(): Finding[] {
    // Limelight and PhotonVision keep their cameras apart.
    const named = Map.groupBy(cameras().filter(cameraName), (sensor) => `${isPhotonVision(sensor)} ${cameraName(sensor)}`);
    return [...named.values()].filter((sensors) => sensors.length > 1).map((sensors) => ({
        text: `Duplicate camera name ${cameraName(sensors[0])}: ${sensors.map((sensor) => sensor.name).join(", ")}`, entityId: sensors[0].id, path: ["cameraName"],
    }));
}

export const unnamedCameras = (): Finding[] =>
    cameras().filter((sensor) => !cameraName(sensor)).map(({ id, name }) => ({ text: `${name}: enter its camera name`, entityId: id, path: ["cameraName"] }));

// What does not stop the Java export: a camera that it leaves out, and one that nobody told where it is.
export const cameraWarnings = (): Finding[] => cameras().filter(isPhotonVision).flatMap((sensor) => {
    const { id, name } = sensor;
    const isLost = cameraSettings(sensor).correctsPose && !hasPlace(sensor);
    return [
        { text: `${name}: the robot does not use it, because ${WHY_PHOTON_WAITS}`, entityId: id, path: ["software"] },
        ...(isLost ? [{ text: `${name}: enter where it is on the robot, because PhotonVision does not know it`, entityId: id, path: ["forward"] }] : []),
    ];
});
