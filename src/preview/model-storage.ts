// Keeps one robot model in this browser, shared by all projects. A .glb is too big for localStorage.
import { databaseValue } from "../core/database.ts";
import type { RobotFiles } from "./robot-files.ts";

export const { read: readStoredModel, write: writeStoredModel } = databaseValue<RobotFiles>("monophonic_robot_model", "models");
