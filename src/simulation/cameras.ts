// What the cameras of the simulated robot see: which AprilTags nothing hides, and which of those are in the picture. With
// robot code, the simulator of the camera's maker takes the picture. It does not know what stands in between.
import type { Vector } from "@dimforge/rapier3d-compat";
import { cameraSettings, cameras, hasPlace, isPhotonVision } from "../core/cameras.ts";
import type { Sensor } from "../core/types.ts";
import type { FieldTag, Placed } from "../games/game.ts";
import { add, dot, inverse, length, product, scaled, turnAbout, turned } from "./vectors.ts";

// Half the size of a picture that is 1 m away.
interface Lens { readonly across: number; readonly up: number }
export interface CameraDescription {
    readonly id: string;
    readonly name: string; // also its name in the robot code
    readonly place: Placed; // on the robot: X is forward, Y up and Z to the right. The camera looks along its own X
    readonly lens: Lens;
}
export interface CameraView {
    readonly id: string;
    readonly name: string;
    readonly position: Vector; // on the field
    readonly unblocked: readonly number[]; // the tags that nothing hides, also those behind the camera
    readonly seen: readonly number[]; // the tags in its picture
}

export const TAG_SIZE = 0.1651; // meters, without the white edge
// The cameras that the simulators in the robot library have: a Limelight 4, and a usual one with 1280 × 800 pixels.
const LENSES = { limelight: { across: 0.872, up: 0.545 }, photonVision: { across: 0.712, up: 0.445 } };
const FARTHEST = 8; // meters. This and the next one are those of LimelightLib's simulator
const FLATTEST = Math.cos((75 * Math.PI) / 180); // how far from the side a tag can be read

const INCH = 0.0254;
const DEGREE = Math.PI / 180;

function describeCamera(sensor: Sensor): CameraDescription {
    const settings = cameraSettings(sensor);
    const value = (key: string, unit: number) => Number(settings[key]) * unit;
    // First rolled, then tilted, then turned, as WPILib does it.
    const turns = [
        turnAbout({ x: 0, y: 1, z: 0 }, value("turn", DEGREE)),
        turnAbout({ x: 0, y: 0, z: 1 }, value("tilt", DEGREE)),
        turnAbout({ x: 1, y: 0, z: 0 }, value("roll", DEGREE)),
    ];
    return {
        id: sensor.id, name: sensor.name, lens: isPhotonVision(sensor) ? LENSES.photonVision : LENSES.limelight,
        place: { position: { x: value("forward", INCH), y: value("up", INCH), z: -value("left", INCH) }, rotation: turns.reduce(product) },
    };
}
export const describeCameras = () => cameras().filter(hasPlace).map(describeCamera);
export const camerasWithoutPlace = () => cameras().filter((sensor) => !hasPlace(sensor));

// The corners of a tag. Its face looks along X of the tag.
const cornersOf = ({ position, rotation }: FieldTag) => [-1, 1].flatMap((up) => [-1, 1].map((aside) =>
    add(position, turned(rotation, { x: 0, y: (up * TAG_SIZE) / 2, z: (aside * TAG_SIZE) / 2 }))));

// Whether a camera at this place has the whole tag in its picture, if nothing is in between.
function isInPicture(tag: FieldTag, { position, rotation }: Placed, { across, up }: Lens) {
    const toCamera = add(position, scaled(tag.position, -1));
    const distance = length(toCamera);
    const facing = dot(turned(tag.rotation, { x: 1, y: 0, z: 0 }), toCamera) / distance;
    if (distance > FARTHEST || facing < FLATTEST) return false;
    return cornersOf(tag).every((corner) => {
        const { x, y, z } = turned(inverse(rotation), add(corner, scaled(position, -1)));
        return x > 0 && Math.abs(z) < across * x && Math.abs(y) < up * x;
    });
}

// Looks through all cameras at once. Only the world knows whether something is between two points.
export function createCameras(described: readonly CameraDescription[], tags: readonly FieldTag[], isHidden: (from: Vector, to: Vector) => boolean) {
    return (robot: Placed): CameraView[] => described.map(({ id, name, place, lens }) => {
        const camera = { position: add(robot.position, turned(robot.rotation, place.position)), rotation: product(robot.rotation, place.rotation) };
        const unblocked = tags.filter((tag) => [tag.position, ...cornersOf(tag)].every((point) => !isHidden(camera.position, point)));
        return { id, name, position: camera.position, unblocked: unblocked.map((tag) => tag.id), seen: unblocked.filter((tag) => isInPicture(tag, camera, lens)).map((tag) => tag.id) };
    });
}
