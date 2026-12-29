// What the Java export needs from a robot model: how its parts move, and where they are. Works without reading the
// .glb files, which can be large.
import type { Vector } from "../core/types.ts";
import { attachParts } from "./attachments.ts";
import { MATES } from "./mates.ts";
import { connectJoints } from "./model-loader.ts";
import type { PackedRobot } from "./project-file.ts";
import { CONFIG, NOTES, parseRobotFolder } from "./robot-folder.ts";
import type { RobotJoint } from "./types.ts";

export interface ExportRobot {
    readonly name: string;
    readonly joints: readonly RobotJoint[]; // in the order of the files, which is also AdvantageScope's
    // Where AdvantageScope has to put each part so that it is as in the CAD, in robot coordinates. Null if it would also
    // have to turn the part.
    readonly origins: readonly (Vector | null)[];
}

export function readExportRobot({ files, parts }: PackedRobot): ExportRobot | { readonly problem: string } {
    const contents = files.files;
    if (!contents) return { problem: "AdvantageScope needs a robot folder, such as FRCShaper exports, and not a single .glb" };
    const text = (name: string) => new TextDecoder().decode(contents[name] ?? new ArrayBuffer(0));
    try {
        const { joints, loops, origins } = parseRobotFolder(text(CONFIG), text(NOTES), text(MATES));
        return { name: files.name, joints: connectJoints(attachParts(joints, parts), loops), origins };
    } catch (error) {
        return { problem: `the robot model could not be read (${(error as Error).message.replace(/\.$/, "")})` };
    }
}
