// The TunerConstants.java that was loaded for a swerve drive, as a file of the export. The drive is built from its constants.
import { HEADER } from "./java-file.ts";

const CLASS = /\bpublic\s+(?:final\s+)?class\s+(\w+)/;

export const tunerClassName = (java: string) => CLASS.exec(java)?.[1] ?? "TunerConstants";

// Files before Phoenix 27 are for a Pigeon 2, and do not fit the robot library.
export const isForExport = (java: string | undefined): java is string => !!java && ["TunerSwerveDrivetrain", "DrivetrainConstants", "Pigeon3"].every((name) => java.includes(name));

// Tuner X also writes a method that creates CTRE's CommandSwerveDrivetrain, a class that the robot project does not have.
const IMPORT = /^import [\w.]+\.CommandSwerveDrivetrain;\r?\n/m;
const CREATE_DRIVETRAIN = /[ \t]*(?:\/\*\*(?:(?!\*\/)[^])*\*\/\s*)?public static CommandSwerveDrivetrain \w+\([^)]*\)\s*\{[^{}]*\}[ \t]*(?:\r?\n)*/;

// The file itself, in another package. Its class gets another name only if the export has one with the same name already.
export function tunerFile(java: string, packageName: string, className: string) {
    const code = java.replace(IMPORT, "").replace(CREATE_DRIVETRAIN, "").replace(/^\s*package\s[^;]*;\s*/m, "")
        .replaceAll(new RegExp(`\\b${tunerClassName(java)}\\b`, "g"), className);
    return `${HEADER}\npackage ${packageName};\n\n${code.replaceAll("\r\n", "\n").trim()}\n`;
}
