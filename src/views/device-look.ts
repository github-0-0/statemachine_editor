// How motors and sensors look wherever they appear: their picture, and the color of a motor.
import type { DeviceType, Motor, MotorModel, Sensor } from "../core/types.ts";
import { element } from "../ui/controls.ts";

// Vite needs each address written out in full.
const PICTURES: Readonly<Record<MotorModel | DeviceType, URL>> = {
    X60: new URL("../pictures/kraken-x60.svg", import.meta.url),
    X44: new URL("../pictures/kraken-x44.svg", import.meta.url),
    DIO_DIGITAL_INPUT: new URL("../pictures/beam-break.svg", import.meta.url),
    CANRANGE: new URL("../pictures/canrange.svg", import.meta.url),
    CANANDCOLOR: new URL("../pictures/color-sensor.svg", import.meta.url),
    CANCODER: new URL("../pictures/cancoder.svg", import.meta.url),
    PIGEON2: new URL("../pictures/pigeon2.svg", import.meta.url),
    PIGEON3: new URL("../pictures/pigeon2.svg", import.meta.url), // the drawing fits both
    VISION: new URL("../pictures/camera.svg", import.meta.url),
};

export function devicePicture(device: Motor | Sensor) {
    const picture = element("img", "", "device-picture");
    picture.src = PICTURES[device.kind === "motor" ? device.model : device.deviceType].href;
    picture.alt = ""; // the text beside it says what it is
    return picture;
}

// g.css has the colors.
export function inMotorColor<T extends HTMLElement>({ color }: Motor, el: T) {
    el.dataset.motorColor = color;
    return el;
}
