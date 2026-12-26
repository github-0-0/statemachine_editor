// The button that writes the project as Java files in a .zip, on the Saves & Export tab. If something is missing for that, it is listed
// below the button until it is all there. A click in the list goes to the place where it can be fixed.
import { boardOf } from "../core/boards.ts";
import { exportJava } from "../core/java/export.ts";
import type { Finding } from "../core/types.ts";
import { packZip } from "../preview/zip.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import { element } from "../ui/controls.ts";
import { download } from "../ui/download.ts";
import { redraw } from "../ui/redraw.ts";
import type { Sides } from "./go-to.ts";
import { issueSection } from "./problems-view.ts";
import { finishedProject } from "./saves-view.ts";

let isListed = false; // whether the last try was refused

function drawFindings(findings: readonly Finding[], sides: Sides) {
    redraw(byId("javaFindings"), "", () => {
        if (!isListed) return [];
        if (!findings.length) return [element("p", "Everything is there now. Export it again.")];
        return issueSection("Before the Java export", "The robot code needs these first.", "", findings, sides);
    });
}

export function renderJava(sides: Sides) {
    if (isListed) drawFindings(exportJava("", boardOf).findings ?? [], sides);
}

export function setupJavaExport(sides: Sides) {
    byId("exportJavaBtn").addEventListener("click", () => {
        const { name, refusal } = finishedProject();
        const java = exportJava(name, boardOf);
        const { files, findings = [] } = java;
        isListed = !files;
        drawFindings(findings, sides);
        if (!files) return showBanner(`The Java code was not written. ${findings.length} ${findings.length === 1 ? "thing is" : "things are"} missing, see the list.`);
        const zipName = `${java.className}.zip`;
        download(zipName, packZip(files.map(({ path, code }) => ({ path, text: code }))), "application/zip");
        clearError();
        showBanner(`Exported ${zipName} with ${files.length} Java ${files.length === 1 ? "file" : "files"}. ${refusal}`.trim(), !refusal);
    });
}
