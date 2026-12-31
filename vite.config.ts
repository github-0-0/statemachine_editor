import { cpSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

// The guide shares no code with the editor and fetches its pages while it runs, so it is copied as it is.
function copyGuide(): Plugin {
    let root = "";
    let outDir = "";
    return {
        name: "copy-guide",
        apply: "build",
        configResolved(config) {
            root = config.root;
            outDir = config.build.outDir;
        },
        writeBundle() {
            cpSync(resolve(root, "guide"), resolve(root, outDir, "guide"), { recursive: true });
        },
    };
}

// The license of the 3D field has to be wherever the field is.
function copyFieldLicense(): Plugin {
    let root = "";
    let outDir = "";
    return {
        name: "copy-field-license",
        apply: "build",
        configResolved(config) {
            root = config.root;
            outDir = config.build.outDir;
        },
        writeBundle() {
            cpSync(resolve(root, "vendor/advantagescope/LICENSE"), resolve(root, outDir, "licenses/advantagescope.txt"));
        },
    };
}

// A website shows index.html at its bare address, so the editor is there too.
function copyEditorToIndex(): Plugin {
    let outDir = "";
    return {
        name: "copy-editor-to-index",
        apply: "build",
        configResolved(config) {
            outDir = resolve(config.root, config.build.outDir);
        },
        writeBundle() {
            cpSync(resolve(outDir, "idx.html"), resolve(outDir, "index.html"));
        },
    };
}

export default defineConfig({
    appType: "mpa", // a wrong address is an error, not the editor
    base: "./", // the built editor works in any folder of a website
    publicDir: false,
    // Browser saves belong to one address, so another port would show none of them.
    server: { port: 8000, strictPort: true, open: "/idx.html" },
    preview: { port: 8000, strictPort: true, open: "/idx.html" },
    build: { rolldownOptions: { input: "idx.html" } },
    plugins: [copyGuide(), copyFieldLicense(), copyEditorToIndex()],
});
