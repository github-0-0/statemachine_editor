// Writes a project as Java for the robot library, or says what is missing for that: a class with the state machines, and
// a file for each subsystem.
import { isDefaultState } from "../default-state.ts";
import { busOf } from "../devices.ts";
import { isBelow, statesOf } from "../machines.ts";
import { findProblems } from "../problems.ts";
import * as store from "../store.ts";
import { isSwerve } from "../swerve.ts";
import type { Boards, Finding, Machine, State, Subsystem } from "../types.ts";
import { findUnfinished } from "../unfinished.ts";
import { CLASS_NAMES } from "./imports.ts";
import { createJavaFile, type Report } from "./java-file.ts";
import { pathsOn, type Path } from "./paths.ts";
import { needsRobotCode, subsystemFile } from "./subsystems.ts";
import { call, camelCase, comment, createNames, indent, pascalCase, text } from "./text.ts";
import { isDecision, stepCode, type TriggerContext } from "./triggers.ts";

export const JAVA_PACKAGE = "org.redtierobotics.generated";

export interface JavaFile {
    readonly path: string; // from the folder of JAVA_PACKAGE
    readonly code: string;
}
// Either the files, with the class of the state machines first, or what is still to be fixed.
export type JavaExport =
    | { readonly className: string; readonly files: readonly JavaFile[]; readonly findings?: undefined }
    | { readonly files?: undefined; readonly findings: readonly Finding[] };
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
    return store.list("subsystem", "machine").filter(({ id }) => ids.has(id));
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

// What the editor lists anyway and that makes the code wrong or impossible. A state may lead nowhere, such as the last
// one of an auto routine. A swerve drive only matters if a state uses it.
function knownFindings(boardOf: BoardOf) {
    const isInTheWay = ({ entityId }: Finding) => {
        const entity = store.get(entityId);
        return entity?.kind !== "state" && !(entity?.kind === "subsystem" && isSwerve(entity));
    };
    return [...findProblems(), ...findUnfinished(boardOf).filter(isInTheWay)];
}

/* ---- Parts of the class ---- */
// Collects what is declared at the top of the class, what the constructor does, and the methods.
function createClass(report: Report) {
    const { context: fileContext, constantCode, fileCode } = createJavaFile(report);
    const { imports, busName } = fileContext;
    const newField = createNames(["robotCode"]);
    const newMethod = createNames();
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
    const substates = store.list("subsystem").filter((subsystem) => !isSwerve(subsystem)).flatMap((subsystem) => (subsystem.substates ?? [])
        .filter(({ source }) => source === "custom").map(({ symbol = "" }) => ({ symbol: symbol.trim(), subsystem })));
    const bySymbol = Map.groupBy(substates, ({ symbol }) => symbol);
    const factories = [...bySymbol].map(([symbol, uses]) => {
        const fields = new Set(uses.map(({ subsystem }) => fieldOf(subsystem.id)));
        return `${imports.use("State")} ${symbol}(${imports.use("TalonFxSubsystem")} ${fields.size > 1 ? "subsystem" : [...fields][0]});`;
    });
    const all = [...new Set([...triggers, ...factories])];
    if (!all.length) return null;
    return `/** What the project leaves to robot code, by the symbols of its custom triggers and substates. */\npublic interface RobotCode {\n${indent(all.join("\n\n"))}\n}`;
}

// Declares a subsystem, and returns its file and what the constructor does for it.
function subsystemParts(parts: JavaClassParts, subsystem: Subsystem, names: Names) {
    const { context: { imports, report }, nameField, declarations } = parts;
    const field = nameField(subsystem.id, camelCase(subsystem.name, "subsystem"));
    const className = names.newClass(pascalCase(subsystem.name, "Subsystem"));
    const packageName = `${names.packageName}.${MECHANISMS_FOLDER}`;
    const mechanism = imports.useOwn(`${packageName}.${className}`);
    const declaration = `public final ${imports.use("TalonFxSubsystem")} ${field}`;
    const isCustom = needsRobotCode(subsystem);
    declarations[0].push(isCustom ? `${declaration};` : `${declaration} = ${mechanism}.CONFIG.createSubsystem();`);
    const code = subsystemFile(subsystem, packageName, className, `${names.packageName}.${names.className}.RobotCode`, report);
    return {
        file: { path: `${names.folder}/${MECHANISMS_FOLDER}/${className}.java`, code },
        creation: isCustom ? [`${field} = ${mechanism}.config(robotCode).createSubsystem();`] : [],
    };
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
        const conditions = joined.map(({ steps }) => {
            const [first, ...others] = steps.map((step) => stepCode(step, state, machineField, context) ?? "missing");
            return first + others.map((step) => `.and(${step})`).join("");
        });
        const [first, ...others] = conditions;
        const condition = first + others.map((other) => `\n\t\t.or(${other})`).join("");
        return `${call(`${machineField}.registerTransition`, [context.fieldOf(from), condition, context.fieldOf(to)])};`;
    });
}

// DEFAULT comes first, so nothing before it could have moved what it leaves out.
function checkDefault({ context }: JavaClassParts, machine: Machine, state: State) {
    const where = store.list("machine").length > 1 ? ` of ${machine.name}` : "";
    for (const { id, name, kind } of usedBy(machine)) {
        if (Object.hasOwn(state.assignments ?? {}, id)) continue;
        context.report(state.id, [id], `${state.name}${where}: choose a ${kind === "machine" ? "state" : "substate"} for ${name}, because the machine starts there`);
    }
}

function machineParts(parts: JavaClassParts, machine: Machine, paths: readonly Path[]) {
    const { context, nameField, declarations } = parts;
    const { imports, fieldOf } = context;
    const field = nameField(machine.id, camelCase(machine.name, "machine"));
    const states = statesOf(machine.id);
    for (const { id, name } of states) nameField(id, field + pascalCase(name, "State"));
    const usedTriggers = new Set(paths.flatMap(({ steps }) => steps.map(({ triggerId }) => triggerId)));
    const decisions = store.list("trigger").filter((trigger) => usedTriggers.has(trigger.id) && isDecision(trigger));
    for (const { id, name } of decisions) nameField(id, field + pascalCase(name, "Decision"));

    for (const drive of usedBy(machine)) {
        if (drive.kind === "subsystem" && isSwerve(drive)) context.report(drive.id, [], `${drive.name}: a swerve drive cannot be exported yet`);
    }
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
 * The motor subsystems and state machines of the project. Call {@code start()} of a machine on top when its mode begins,
 * then its {@code periodic()} and {@code log()} in every loop. It runs the machines below it.
 */`;

// `boardOf` gives the nodes and arrows of a state machine.
export function exportJava(projectName: string, boardOf: BoardOf): JavaExport {
    const findings = knownFindings(boardOf);
    const machines = store.list("machine");
    if (machines.some(({ id }) => isBelow(id, id))) return { findings }; // the machines have no order

    const names = namesOf(projectName);
    const parts = createClass((entityId, path, message) => {
        if (!findings.some((finding) => finding.text === message)) findings.push({ entityId, path, text: message });
    });
    const { declarations, sensors } = parts;
    const pathsOf = new Map(machines.map(({ id }) => [id, pathsOn(boardOf(id), (itemId) => store.get(itemId)?.kind === "state")]));
    const usedTriggers = new Set([...pathsOf.values()].flat().flatMap(({ steps }) => steps.map(({ triggerId }) => triggerId)));

    declarations.push([]); // of the subsystems
    const subsystems = store.list("subsystem").filter((subsystem) => !isSwerve(subsystem)).map((subsystem) => subsystemParts(parts, subsystem, names));
    const machineCode = machinesFromBelow().map((machine) => machineParts(parts, machine, pathsOf.get(machine.id)!));
    if (findings.length) return { findings };

    const { className, folder, packageName } = names;
    const robotInterface = robotCode(parts, usedTriggers);
    const constructor = [...(robotInterface ? ["this.robotCode = robotCode;"] : []), ...subsystems.flatMap(({ creation }) => creation)].join("\n");
    const body = [
        robotInterface,
        parts.constantCode(),
        robotInterface && "private final RobotCode robotCode;",
        ...[declarations[0], sensors, ...declarations.slice(1)].map((lines) => lines.join("\n")),
        `public ${className}(${robotInterface ? "RobotCode robotCode" : ""}) {\n${indent([constructor, ...machineCode].filter(Boolean).join("\n\n"))}\n}`,
        ...parts.methodCode(),
    ].filter(Boolean).join("\n\n");
    const code = parts.fileCode(packageName, ABOUT, className, body);
    return { className, files: [{ path: `${folder}/${className}.java`, code }, ...subsystems.map(({ file }) => file)] };
}
