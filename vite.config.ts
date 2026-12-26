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

export default defineConfig({
    appType: "mpa", // a wrong address is an error, not the editor
    base: "./", // the built editor works in any folder of a website
    publicDir: false,
    // Browser saves belong to one address, so another port would show none of them.
    server: { port: 8000, strictPort: true, open: "/idx.html" },
    preview: { port: 8000, strictPort: true, open: "/idx.html" },
    build: { rolldownOptions: { input: "idx.html" } },
    plugins: [copyGuide()],
});
