// Serves the editor for the browser tests, on a free port that it prints. Ends when its input closes, so it never
// outlives the test that started it.
//   node tests/serve.js          the source files, as `npm run dev` does
//   node tests/serve.js FOLDER   a finished build
import { join } from "node:path";
import { createServer, preview } from "vite";

const root = join(import.meta.dirname, "..");
const [outDir] = process.argv.slice(2);

async function start() {
    if (outDir) return preview({ root, logLevel: "warn", build: { outDir }, preview: { port: 0, open: false } });
    // A reload in the middle of a check would break it, so changes to files are not watched.
    const server = await createServer({ root, logLevel: "warn", server: { port: 0, open: false, hmr: false, watch: null } });
    return server.listen();
}

const { httpServer } = await start();
console.log(httpServer.address().port);
process.stdin.resume().on("end", () => process.exit());
