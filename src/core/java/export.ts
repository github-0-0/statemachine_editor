// Writes a project as Java for the robot library, or says what is missing for that: a class with the state machines, and
// a file for each subsystem.
import { cameraName, cameraSettings, cameras, hasPlace, isPhotonVision } from "../cameras.ts";
import { isDefaultState } from "../default-state.ts";
import { busOf } from "../devices.ts";
import { isBelow, statesOf } from "../machines.ts";
import { findProblems } from "../problems.ts";
import * as store from "../store.ts";
import { isSwerve } from "../swerve.ts";
import type { Boards, Finding, Machine, Sensor, State, Subsystem } from "../types.ts";
import { findUnfinished } from "../unfinished.ts";
import { CLASS_NAMES, type Imports } from "./imports.ts";
import { createJavaFile, type Report } from "./java-file.ts";
import { pathsOn, type Path } from "./paths.ts";
import { needsRobotCode, subsystemFile } from "./subsystems.ts";
import { SWERVE_CLASS, heldSubstates, isPath, swerveClass, swerveFile } from "./swerve.ts";
import { tunerClassName, tunerFile } from "./tuner-file.ts";
import { call, camelCase, comment, createNames, indent, number, pascalCase, text } from "./text.ts";
import { isDecision, stepCode, whenFinished, whyNotYet, type TriggerContext } from "./triggers.ts";
import { LOG_COMPONENTS, visualize, type ModelForExport } from "./visualize.ts";

export const JAVA_PACKAGE = "org.redtierobotics.generated";

export interface JavaFile {
    readonly path: string; // from the folder of JAVA_PACKAGE
    readonly code: string;
}
// Either the files, with the class of the state machines first, or what is still to be fixed. `leftOut` is what the files
// do not have, because the export cannot write it yet.
export type JavaExport =
    | { readonly className: string; readonly files: readonly JavaFile[]; readonly leftOut: readonly Finding[]; readonly findings?: undefined }
    | { readonly files?: undefined; readonly leftOut?: undefined; readonly findings: readonly Finding[] };
type BoardOf = (machineId: string) => Boards;

// Each project has a package of its own, so that two projects can both have an "Arm".
function namesOf(projectName: string) {
    // Windows and macOS see no difference between Arm.java and ARM.java.
    const newClass = createNames(CLASS_NAMES, (name) => name.toLowerCase());
    const className = newClass(pascalCase(projectName, "Project"));
    const folder = createNames()(className.toLowerCase());
    return { newClass, className, folder, packageName: `${JAVA_PACKAGE}.${folder}` };
}
type Names = ReturnType<typeof namesOf>;
export const MECHANISMS_FOLDER = "mechanisms"; // as in the robot project

// What the states of a machine choose something for: subsystems and lower machines.
const usedBy = (machine: Machine) => {
    const ids = new Set(statesOf(machine.id).flatMap(({ assignments = {} }) => Object.keys(assignments)));
    return store.list("subsystem", "machine").filter((used) => ids.has(used.id));
};

// Each machine after those below it, because it needs their states.
function machinesFromBelow() {
    const sorted = new Set<Machine>();
    const visit = (machine: Machine) => {
        for (const used of usedBy(machine)) if (used.kind === "machine") visit(used);
        sorted.add(machine);
    };
    store.list("machine").forEach(visit);
    return [...sorted];
}

// Splits what the editor lists anyway into what makes the code wrong or impossible, and triggers that are not connected
// yet. Those are on no path, so the code is right without them. A state may lead nowhere, such as the last one of an auto
// routine. A trigger that the code does not use does not have to be finished.
function knownFindings(boardOf: BoardOf, usedTriggers: ReadonlySet<string>) {
    const unfinished = findUnfinished(boardOf);
    const isUnconnected = ({ entityId, nodeId }: Finding) => nodeId !== undefined && store.get(entityId)?.kind === "trigger";
    const isInTheWay = (finding: Finding) => {
        const kind = store.get(finding.entityId)?.kind;
        if (kind === "trigger") return usedTriggers.has(finding.entityId) && !isUnconnected(finding);
        return kind !== "state";
    };
    return {
        findings: [...findProblems(), ...unfinished.filter(isInTheWay)],
        unconnected: unfinished.filter(isUnconnected).map((finding) => ({ ...finding, text: `${finding.text}, so the robot ignores it there` })),
    };
}

// Each drive with the cameras that correct where it thinks it is.
const correctingCameras = () => store.list("subsystem").filter(isSwerve)
    .flatMap((drive) => cameras().filter((sensor) => cameraSettings(sensor).correctsPose).map((sensor) => ({ drive, sensor })));

/* ---- What is left out ---- */
// The first trigger on a path that cannot be written yet, and why.
function blockOf({ steps }: Path) {
    for (const { triggerId } of steps) {
        const trigger = store.getAs("trigger", triggerId)!;
        const why = whyNotYet(trigger);
        if (why) return { trigger, why };
    }
    return undefined;
}

const inMachine = (machineId: string) => (store.list("machine").length > 1 ? ` of ${store.get(machineId)!.name}` : "");

function findLeftOut(paths: readonly Path[]): Finding[] {
    const blocked = paths.flatMap((path) => {
        const block = blockOf(path);
        return block ? [{ ...block, way: `from ${store.get(path.from)!.name} to ${store.get(path.to)!.name}` }] : [];
    });
    const triggers = [...Map.groupBy(blocked, ({ trigger }) => trigger)].map(([{ id, name, machineId }, uses]) => {
        const ways = [...new Set(uses.map(({ way }) => way))].join(" or ");
        return { entityId: id, path: [], text: `${name}: ${uses[0].why}, so it never leads ${ways}${inMachine(machineId)}` };
    });
    const substates = store.list("subsystem").filter(isSwerve).flatMap((drive) => heldSubstates(drive).map(({ substate, why }) => ({
        entityId: drive.id, path: [substate.id], text: `${substate.name} of ${drive.name}: ${why}, so the robot stands still in it${isPath(substate) ? ", and a state that waits for it is never left" : ""}`,
    })));
    return [...triggers, ...substates];
}

/* ---- Parts of the class ---- */
// Where a camera is on the robot, for the library: +x is forward, +y left and +z up. A positive pitch looks down there.
function cameraPlace(sensor: Sensor, imports: Imports) {
    if (!hasPlace(sensor) && !isPhotonVision(sensor)) return "null";
    const settings = cameraSettings(sensor);
    const { forward, left, up, roll, tilt, turn } = Object.fromEntries(Object.entries(settings).map(([key, value]) => [key, Number(value)]));
    const amounts = (unit: "Inches" | "Degrees", values: readonly number[]) => values.map((value) => imports.amount(unit, number(value))).join(", ");
    return call(`new ${imports.use("Pose3d")}`, [
        `new ${imports.use("Translation3d")}(${amounts("Inches", [forward, left, up])})`,
        `new ${imports.use("Rotation3d")}(${amounts("Degrees", [roll, -tilt, turn])})`,
    ]);
}

const cameraCode = ({ context: { fieldOf } }: JavaClassParts) => correctingCameras()
    .map(({ drive, sensor }) => `${fieldOf(drive.id)}.addCamera(${fieldOf(sensor.id)});`);

// Collects what is declared at the top of the class, what the constructor does, and the methods.
function createClass(report: Report) {
    const { context: fileContext, constantCode, fileCode } = createJavaFile(report);
    const { imports, busName } = fileContext;
    const newField = createNames(["robotCode"]);
    const newMethod = createNames([LOG_COMPONENTS]);
    const fields = new Map<string, string>(); // entity ID to field
    const controllers = new Map<number, string>();
    const methods = new Map<string, string>(); // the code after the name, to the name
    const declarations: string[][] = []; // in groups with a blank line between them
    const sensors: string[] = []; // also controllers

    const context: TriggerContext = {
        ...fileContext,
        fieldOf(entityId) {
            const field = fields.get(entityId);
            if (field) return field;
            // Sensors get their field when a trigger first reads them, so that robot code can have the others.
            const sensor = store.getAs("sensor", entityId);
            if (!sensor) return "missing"; // deleted, which is a problem that stops the export
            const name = newField(camelCase(sensor.name, "sensor"));
            fields.set(entityId, name);
            if (sensor.deviceType === "VISION") {
                const type = imports.use(isPhotonVision(sensor) ? "PhotonVisionCamera" : "LimelightCamera");
                sensors.push(`public final ${type} ${name} = ${call(`new ${type}`, [text(sensor.name), text(cameraName(sensor)), cameraPlace(sensor, imports)])};`);
                return name;
            }
            const [type, args] = sensor.deviceType === "CANRANGE"
                ? [imports.use("CANrange"), `${sensor.port}, ${busName(busOf(sensor.canBus))}`]
                : [imports.use("DigitalInput"), String(sensor.port)];
            sensors.push(`public final ${type} ${name} = new ${type}(${args});`);
            return name;
        },
        controller(port) {
            if (!controllers.has(port)) {
                const type = imports.use("XboxController");
                const name = newField(`controller${port}`);
                controllers.set(port, name);
                sensors.push(`private final ${type} ${name} = new ${type}(${port});`);
            }
            return controllers.get(port)!;
        },
        method(name, type, body) {
            const key = `${type} ${name} ${body}`;
            if (!methods.has(key)) methods.set(key, newMethod(name));
            return methods.get(key)!;
        },
    };
    const nameField = (entityId: string, name: string) => fields.set(entityId, newField(name)).get(entityId)!;
    const methodCode = () => [...methods].map(([key, name]) => {
        const [, type, body] = /^(\S+) \S+ (.*)$/s.exec(key)!;
        return `private ${type} ${name}() {\n${indent(body)}\n}`;
    });
    return { context, nameField, declarations, sensors, methodCode, constantCode, fileCode };
}
type JavaClassParts = ReturnType<typeof createClass>;

// The methods that robot code must have, for custom triggers and substates. Two with the same symbol share one.
function robotCode({ context: { imports, fieldOf } }: JavaClassParts, triggerIds: ReadonlySet<string>) {
    const triggers = store.list("trigger").filter(({ id, source }) => source === "custom" && triggerIds.has(id))
        .map(({ symbol = "" }) => `boolean ${symbol.trim()}();`);
    const substates = store.list("subsystem").flatMap((subsystem) => (subsystem.substates ?? [])
        .filter(({ source }) => source === "custom").map(({ symbol = "" }) => ({ symbol: symbol.trim(), subsystem })));
    const typeOf = (subsystem: Subsystem) => (isSwerve(subsystem) ? SWERVE_CLASS : imports.use("TalonFxSubsystem"));
    const byMethod = Map.groupBy(substates, ({ symbol, subsystem }) => `${symbol}(${typeOf(subsystem)}`);
    const factories = [...byMethod].map(([method, uses]) => {
        const fields = new Set(uses.map(({ subsystem }) => fieldOf(subsystem.id)));
        return `${imports.use("State")} ${method} ${fields.size > 1 ? "subsystem" : [...fields][0]});`;
    });
    const all = [...new Set([...triggers, ...factories])];
    if (!all.length) return null;
    return `/** What the project leaves to robot code, by the symbols of its custom triggers and substates. */\npublic interface RobotCode {\n${indent(all.join("\n\n"))}\n}`;
}

// Declares a subsystem, and returns its files and what the constructor does for it.
function subsystemParts(parts: JavaClassParts, subsystem: Subsystem, names: Names) {
    const { context: { imports, report }, nameField, declarations } = parts;
    const field = nameField(subsystem.id, camelCase(subsystem.name, "subsystem"));
    const className = names.newClass(pascalCase(subsystem.name, "Subsystem"));
    const packageName = `${names.packageName}.${MECHANISMS_FOLDER}`;
    const mechanism = imports.useOwn(`${packageName}.${className}`);
    const isDrive = isSwerve(subsystem);
    const type = isDrive ? imports.useOwn(`${packageName}.${SWERVE_CLASS}`) : imports.use("TalonFxSubsystem");
    const isCustom = needsRobotCode(subsystem);
    const creator = isDrive ? mechanism : `${mechanism}.${isCustom ? "config(robotCode)" : "CONFIG"}`;
    const creation = `${field} = ${creator}.createSubsystem(${isDrive && isCustom ? "robotCode" : ""});`;
    declarations[0].push(`public final ${type} ${isCustom ? `${field};` : creation}`);
    const robotCode = `${names.packageName}.${names.className}.RobotCode`;
    const file = (name: string, code: string): JavaFile => ({ path: `${names.folder}/${MECHANISMS_FOLDER}/${name}.java`, code });
    const others = { creation: isCustom ? [creation] : [] };
    if (!isDrive) return { files: [file(className, subsystemFile(subsystem, packageName, className, robotCode, report))], ...others };
    const java = subsystem.swerve.tunerFile ?? "";
    const tunerClass = names.newClass(tunerClassName(java));
    return { files: [
        file(className, swerveFile(subsystem, packageName, className, tunerClass, robotCode, report)),
        file(tunerClass, tunerFile(java, packageName, tunerClass)),
    ], ...others };
}

/* ---- State machines ---- */
function stateCode({ context: { imports, fieldOf } }: JavaClassParts, machine: Machine, state: State) {
    const chosen = usedBy(machine).filter(({ id }) => Object.hasOwn(state.assignments ?? {}, id)).map(({ id, kind }) => {
        const chosenId = state.assignments![id];
        if (kind === "machine") return fieldOf(chosenId);
        const substate = store.getAs("subsystem", id)!.substates?.find((other) => other.id === chosenId);
        return `${fieldOf(id)}.getSubstate(${text(substate?.name ?? "")})`;
    });
    const substates = call(`${imports.use("Substates")}.of`, chosen);
    return `${fieldOf(state.id)} = ${call(`${fieldOf(machine.id)}.createSuperstate`, [substates, text(state.name)])};`;
}

function registerCode({ context: { imports, fieldOf } }: JavaClassParts, machine: Machine) {
    return usedBy(machine).map(({ id, kind }) => {
        const choices = kind === "subsystem" ? `${fieldOf(id)}.getSubstates()`
            : `${imports.use("Set")}.of(${statesOf(id).map((state) => fieldOf(state.id)).join(", ")})`;
        return `${fieldOf(machine.id)}.registerSubsystem(${fieldOf(id)}, ${choices});`;
    });
}

// The library takes one transition for each pair of states, so paths between the same two are joined.
// Those with a decision come first, because the first one that is true wins.
function transitionCode({ context }: JavaClassParts, machine: Machine, paths: readonly Path[]) {
    const machineField = context.fieldOf(machine.id);
    const hasDecision = ({ steps }: Path) => steps.some(({ triggerId, isInverted }) => !isInverted && isDecision(store.getAs("trigger", triggerId)));
    const transitions = [...Map.groupBy(paths, ({ from, to }) => `${from} ${to}`).values()];
    const isDecided = (joined: readonly Path[]) => joined.some(hasDecision);
    const sorted = [...transitions.filter(isDecided), ...transitions.filter((joined) => !isDecided(joined))];
    // Together with the other ways out of the same state, in the order of the states.
    return statesOf(machine.id).flatMap((state) => sorted.filter(([{ from }]) => from === state.id)).map((joined) => {
        const [{ from, to }] = joined;
        const state = store.getAs("state", from)!;
        const ways = joined.filter((path) => !blockOf(path));
        // An arrow without a trigger waits for nothing else, so then the other ways to the same state do not matter.
        const isDirect = ways.some(({ steps }) => !steps.length);
        const conditions = isDirect ? [] : ways.map(({ steps }) => {
            const [first, ...others] = steps.map((step) => stepCode(step, state, machineField, context) ?? "missing");
            return first + others.map((step) => `.and(${step})`).join("");
        });
        // A way that cannot be written yet stays in the machine, but is never taken. Without it, the library could take a
        // detour to its target, or stop the robot code because there is no way at all.
        const blocks = joined.flatMap((path) => blockOf(path) ?? []);
        const notes = new Set(blocks.map(({ trigger, why }) => `// Never by ${comment(trigger.name)}: ${comment(why)}.\n`));
        const [first = null, ...others] = conditions;
        const condition = first && first + others.map((other) => `\n\t\t.or(${other})`).join("");
        const trigger = ways.length ? whenFinished(state, condition, context)
            : `new ${context.imports.use("SmTrigger")}(() -> false, ${text(blocks[0].trigger.name)})`;
        return `${[...notes].join("")}${call(`${machineField}.registerTransition`, [context.fieldOf(from), trigger, context.fieldOf(to)])};`;
    });
}

// DEFAULT comes first, so nothing before it could have moved what it leaves out.
function checkDefault({ context }: JavaClassParts, machine: Machine, state: State) {
    for (const { id, name, kind } of usedBy(machine)) {
        if (Object.hasOwn(state.assignments ?? {}, id)) continue;
        context.report(state.id, [id], `${state.name}${inMachine(machine.id)}: choose a ${kind === "machine" ? "state" : "substate"} for ${name}, because the machine starts there`);
    }
}

function machineParts(parts: JavaClassParts, machine: Machine, paths: readonly Path[]) {
    const { context, nameField, declarations } = parts;
    const { imports, fieldOf } = context;
    const field = nameField(machine.id, camelCase(machine.name, "machine"));
    const states = statesOf(machine.id);
    for (const { id, name } of states) nameField(id, field + pascalCase(name, "State"));
    const usedTriggers = new Set(paths.filter((path) => !blockOf(path)).flatMap(({ steps }) => steps.map(({ triggerId }) => triggerId)));
    const decisions = store.list("trigger").filter((trigger) => usedTriggers.has(trigger.id) && isDecision(trigger));
    for (const { id, name } of decisions) nameField(id, field + pascalCase(name, "Decision"));

    const defaultState = states.find(isDefaultState)!;
    checkDefault(parts, machine, defaultState);
    const stateMachine = imports.use("StateMachine");
    const decision = decisions.length ? imports.use("SmDecision") : "";
    declarations.push([
        `public final ${stateMachine} ${field} = new ${stateMachine}(${text(machine.name)});`,
        ...states.map(({ id }) => `public final ${imports.use("Superstate")} ${fieldOf(id)};`),
        ...decisions.map(({ id, name }) => `private final ${decision} ${fieldOf(id)} = ${decision}.named(${text(name)});`),
    ]);
    const transitions = transitionCode(parts, machine, paths);
    return [
        `// ${comment(machine.name)}`,
        ...registerCode(parts, machine),
        ...states.map((state) => stateCode(parts, machine, state)),
        ...transitions,
        `${field}.setDefault(${fieldOf(defaultState.id)});`,
    ].join("\n");
}

/* ---- The files ---- */
const ABOUT = `/**
 * The subsystems and state machines of the project. Call {@code start()} of a machine on top when its mode begins,
 * then its {@code periodic()} and {@code log()} in every loop. It runs the machines below it.
 */`;

const leftOutCode = (leftOut: readonly Finding[]) =>
    (leftOut.length ? `// Left out:\n${leftOut.map((finding) => `// - ${comment(finding.text)}.\n`).join("")}` : "");

// `boardOf` gives the nodes and arrows of a state machine, and `model` is the project's 3D robot.
export const exportJava = (projectName: string, boardOf: BoardOf, model: ModelForExport = null): JavaExport =>
    prepareJava(projectName, boardOf)(model);

// Reads the project now, and returns a function that finishes the export once the 3D robot has been read. Call it once.
export function prepareJava(projectName: string, boardOf: BoardOf): (model: ModelForExport) => JavaExport {
    const machines = store.list("machine");
    const pathsOf = new Map(machines.map(({ id }) => [id, pathsOn(boardOf(id), (itemId) => store.get(itemId)?.kind === "state")]));
    const paths = [...pathsOf.values()].flat();
    const usedTriggers = new Set(paths.filter((path) => !blockOf(path)).flatMap(({ steps }) => steps.map(({ triggerId }) => triggerId)));
    const { findings, unconnected } = knownFindings(boardOf, usedTriggers);
    const refuse = () => ({ findings });
    if (machines.some(({ id }) => isBelow(id, id))) return refuse; // the machines have no order

    const names = namesOf(projectName);
    const parts = createClass((entityId, path, message) => {
        if (!findings.some((finding) => finding.text === message)) findings.push({ entityId, path, text: message });
    });
    const { declarations, sensors } = parts;
    const pathsLeftOut = findLeftOut(paths);

    declarations.push([]); // of the subsystems
    const subsystems = store.list("subsystem").map((subsystem) => subsystemParts(parts, subsystem, names));
    const machineCode = machinesFromBelow().map((machine) => machineParts(parts, machine, pathsOf.get(machine.id)!));
    if (findings.length) return refuse;

    const { className, folder, packageName } = names;
    const robotInterface = robotCode(parts, usedTriggers);
    const creation = [...(robotInterface ? ["this.robotCode = robotCode;"] : []), ...subsystems.flatMap((subsystem) => subsystem.creation), ...cameraCode(parts)].join("\n");
    const allSubsystems = store.list("subsystem");
    const used = new Set(machines.flatMap(usedBy).map(({ id }) => id));

    return (model) => {
        const poses = visualize(model, allSubsystems, (id) => used.has(id), parts.context, parts.context.fieldOf);
        const leftOut = [...unconnected, ...pathsLeftOut, ...poses.leftOut];
        const body = [
            robotInterface,
            parts.constantCode(),
            robotInterface && "private final RobotCode robotCode;",
            ...[declarations[0], sensors, ...declarations.slice(1)].map((lines) => lines.join("\n")),
            `public ${className}(${robotInterface ? "RobotCode robotCode" : ""}) {\n${indent([creation, poses.code, ...machineCode].filter(Boolean).join("\n\n"))}\n}`,
            poses.method,
            ...parts.methodCode(),
        ].filter(Boolean).join("\n\n");
        const code = parts.fileCode(packageName, leftOutCode(leftOut) + ABOUT, className, body);
        const files = [{ path: `${folder}/${className}.java`, code }, ...subsystems.flatMap((subsystem) => subsystem.files)];
        const drive = allSubsystems.find(isSwerve); // a robot has only one
        if (drive) {
            files.push({ path: `${folder}/${MECHANISMS_FOLDER}/${SWERVE_CLASS}.java`, code: swerveClass(`${packageName}.${MECHANISMS_FOLDER}`, drive) });
        }
        return { className, leftOut, files };
    };
}
