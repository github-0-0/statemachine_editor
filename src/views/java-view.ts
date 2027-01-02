// The button that writes the project as Java files in a .zip, on the Saves & Export tab. If something is missing for that,
// it is listed below the button until it is all there, and so is what the export left out. A click in the list goes there.
import { boardOf } from "../core/boards.ts";
import { exportJava, prepareJava, type JavaExport } from "../core/java/export.ts";
import type { ModelForExport } from "../core/java/visualize.ts";
import { packZip } from "../preview/zip.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import { element } from "../ui/controls.ts";
import { download } from "../ui/download.ts";
import { redraw } from "../ui/redraw.ts";
import type { Sides } from "./go-to.ts";
import { modelForExport, openRobot } from "./open-robot.ts";
import { issueSection } from "./problems-view.ts";
import { finishedProject } from "./saves-view.ts";

let isListed = false; // whether the last export was refused, or left something out
let lastModel: ModelForExport = null; // the 3D robot of that export
let sidePanels: Sides;

export const count = (list: readonly unknown[], one: string, several: string) => `${list.length} ${list.length === 1 ? one : several}`;

function draw({ findings = [], leftOut = [] }: JavaExport) {
    redraw(byId("javaFindings"), "", () => {
        if (!isListed) return [];
        if (!findings.length && !leftOut.length) return [element("p", "Everything is there now. Export it again.")];
        return [
            ...issueSection("Before the Java export", "The robot code needs these first.", "", findings, sidePanels),
            ...issueSection("Left out of the Java", "The robot code does not have these. Everything else is written.", "", leftOut, sidePanels),
        ];
    });
}

// Lists what is missing or left out. If there is nothing, the list goes.
export function listFindings(java: JavaExport, model: ModelForExport) {
    lastModel = model;
    isListed = !java.files || java.leftOut.length > 0;
    draw(java);
}

// For the end of a message about Java files that were written.
export const leftOutNote = ({ leftOut = [] }: JavaExport) =>
    (leftOut.length ? ` ${count(leftOut, "thing was", "things were")} left out, see the list on Saves & Export.` : "");

export function renderJava() {
    if (isListed) draw(exportJava("", boardOf, lastModel));
}

export function setupJavaExport(sides: Sides) {
    sidePanels = sides;
    byId("exportJavaBtn").addEventListener("click", async () => {
        const { name, refusal } = finishedProject();
        const finishJava = prepareJava(name, boardOf); // now, before anything is changed
        const model = await modelForExport(await openRobot());
        const java = finishJava(model);
        const { files, findings = [] } = java;
        listFindings(java, model);
        if (!files) return showBanner(`The Java code was not written. ${count(findings, "thing is", "things are")} missing, see the list.`);
        const zipName = `${java.className}.zip`;
        download(zipName, packZip(files.map(({ path, code }) => ({ path, text: code }))), "application/zip");
        clearError();
        showBanner(`Exported ${zipName} with ${count(files, "Java file", "Java files")}.${leftOutNote(java)} ${refusal}`.trim(), !refusal);
    });
}
