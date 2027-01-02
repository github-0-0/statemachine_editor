// An MCP server: a program that an AI assistant, such as Claude, starts on your computer to read and change the projects of
// this editor. It works with the files in the folder of a robot project, and not with an editor that is open.
//   node mcp/server.ts <folder of the robot project>
// Nothing but MCP messages may go to stdout.
import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod";
import { CAMERA_SETTINGS } from "../src/core/cameras.ts";
import { SUBSTATE_TEMPLATES, TRIGGER_TEMPLATES } from "../src/core/registry.ts";
import { listProjects } from "../src/core/robot-project.ts";
import { MECHANISMS } from "../src/core/simulation.ts";
import { UNIT_BASES } from "../src/preview/pose.ts";
import { Changes, SENSOR_TYPES, makeChanges } from "./changes.ts";
import { checkProject, describeProject } from "./describe.ts";
import { create, inTurn, open, save, writeJava } from "./files.ts";
import { openFolder } from "./node-folder.ts";
import { describeMotorSettings, describeTemplates } from "./settings.ts";

const INSTRUCTIONS = `Reads and changes projects of the Monophonic FSM editor, which describe an FRC robot as state machines.
- A subsystem has motors and substates, which are what it can do. A state chooses one substate for each subsystem.
- A path leads from one state to another. The robot takes it when the state is finished, which means that its subsystems are at their setpoints, and all triggers of the path are true.
- Each state machine starts in its state DEFAULT, which must choose a substate for each subsystem that the machine uses. A state machine can run others below it.
- A trigger with the preset "decision" marks a path that is taken only on purpose, on the way to a target.
Read a project before you change it, and call list_options before you use a preset or setting. Put changes that belong together in one call of edit_project.
Never make up CAN IDs, ports, gains, gear ratios, limits or setpoints. Ask the user, or say clearly which values are still to be measured.
An open editor does not show your changes by itself. Tell the user to press Load next to the project under Saves & Export > Robot project. Changes that they have not saved in the editor are not in the file, so they should save before you begin.`;

const READS = { readOnlyHint: true, openWorldHint: false };
const WRITES = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
const project = z.string().min(1).describe("Name of the project, see list_projects");

async function answer(job: () => Promise<unknown>) {
    try {
        return { content: [{ type: "text" as const, text: JSON.stringify(await inTurn(job), null, 1) }] };
    } catch (error) {
        return { content: [{ type: "text" as const, text: (error as Error).message }], isError: true };
    }
}

function createServer(root: FileSystemDirectoryHandle) {
    const server = new McpServer({ name: "monophonic", version: "1.0.0" }, { instructions: INSTRUCTIONS });

    server.registerTool("list_projects", {
        description: "Lists the projects in the robot project's folder.", inputSchema: z.object({}), annotations: READS,
    }, () => answer(async () => ({ folder: root.name, projects: await listProjects(root) })));

    server.registerTool("read_project", {
        description: "Shows everything in a project: motors, sensors, subsystems with their substates, and state machines with their states, triggers and paths.",
        inputSchema: z.object({ project }), annotations: READS,
    }, (input) => answer(async () => {
        await open(root, input.project);
        return describeProject();
    }));

    server.registerTool("check_project", {
        description: "Lists what is wrong in a project (problems), what is still missing (unfinished), and settings at 0 that may have been forgotten (warnings).",
        inputSchema: z.object({ project }), annotations: READS,
    }, (input) => answer(async () => {
        await open(root, input.project);
        return checkProject();
    }));

    server.registerTool("list_options", {
        description: "Lists the presets of triggers and substates, the settings of motors, cameras and simulations, the types of sensors, and the units.",
        inputSchema: z.object({}), annotations: READS,
    }, () => answer(async () => ({
        triggerPresets: describeTemplates(TRIGGER_TEMPLATES), substatePresets: describeTemplates(SUBSTATE_TEMPLATES),
        motorSettings: describeMotorSettings(), simulations: describeTemplates(MECHANISMS), sensorTypes: SENSOR_TYPES,
        cameraSettings: describeTemplates({ camera: { label: "Camera", params: CAMERA_SETTINGS } }).camera.settings, unitBases: UNIT_BASES,
    })));

    server.registerTool("create_project", {
        description: "Adds an empty project, with one state machine called MAIN.", inputSchema: z.object({ project: z.string().trim().min(1) }),
        annotations: { ...WRITES, destructiveHint: false },
    }, (input) => answer(async () => {
        await create(root, input.project);
        return { created: input.project };
    }));

    server.registerTool("edit_project", {
        description: "Changes a project and saves it. The changes are made in their order, so a later one can use what an earlier one added. If one of them fails, nothing is saved. Returns what is wrong or missing afterwards.",
        inputSchema: z.object({ project, changes: Changes }), annotations: WRITES,
    }, (input) => answer(async () => {
        const text = await open(root, input.project);
        makeChanges(input.changes);
        await save(root, input.project, text);
        return { saved: input.project, ...checkProject() };
    }));

    server.registerTool("export_java", {
        description: "Writes the Java of a project into the robot project, and replaces what an earlier export wrote. If something is missing for that, it writes nothing and lists what.",
        inputSchema: z.object({ project }), annotations: WRITES,
    }, (input) => answer(async () => {
        await open(root, input.project);
        return writeJava(root, input.project);
    }));

    return server;
}

const path = resolve(process.argv[2] ?? ".");
if (!(await stat(path).catch(() => null))?.isDirectory()) {
    console.error(`There is no folder ${path}. Start the server with the folder of your robot project.`);
    process.exit(1);
}
serveStdio(() => createServer(openFolder(path)));
