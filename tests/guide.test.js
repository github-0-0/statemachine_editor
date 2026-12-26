// The guide's pages: every link, picture and anchor leads somewhere, and Markdown becomes the right HTML.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname, normalize } from "node:path";
import { readSummary, renderMarkdown, slugOf } from "../guide/markdown.js";

const GUIDE = join(import.meta.dirname, "..", "guide");
const read = (path) => readFileSync(join(GUIDE, path), "utf8");
const pages = readSummary(read("SUMMARY.md")).flatMap((group) => group.pages.map(({ path }) => path));

test("the contents list every page once", () => {
    const files = readdirSync(GUIDE, { recursive: true }).map((path) => path.replaceAll("\\", "/"))
        .filter((path) => path.endsWith(".md") && path !== "SUMMARY.md");
    assert.deepEqual([...pages].sort(), files.sort());
});

test("links, anchors and pictures lead somewhere, and every picture is used", () => {
    const used = new Set();
    for (const page of pages) {
        renderMarkdown(read(page), (address) => {
            if (address.startsWith("http")) return address;
            const [path, anchor] = address.split("#");
            const target = path ? normalize(join(dirname(page), path)).replaceAll("\\", "/") : page;
            used.add(target);
            assert.ok(existsSync(join(GUIDE, target)), `${page} links to ${address}`);
            if (!anchor) return address;
            const anchors = read(target).match(/^#+ .+/gm).map((line) => slugOf(line.replace(/^#+ /, "")));
            assert.ok(anchors.includes(anchor), `${page} links to ${address}`);
            return address;
        });
    }
    assert.deepEqual(readdirSync(join(GUIDE, "pictures")).filter((name) => !used.has(`pictures/${name}`)), []);
});

test("Markdown becomes HTML", () => {
    const html = (...lines) => renderMarkdown(lines.join("\n"));
    assert.equal(html("## Add **it** now"), '<h2 id="add-it-now">Add <strong>it</strong> now</h2>');
    assert.equal(html("One", "two <kbd>F</kbd>", "", "a <b> & `**x**`"),
        "<p>One two <kbd>F</kbd></p>\n<p>a &lt;b&gt; &amp; <code>**x**</code></p>");
    assert.equal(html("1. One", "", "   ```bash", "   run <it>", "   ```", "", "2. Two"),
        "<ol><li>One\n<pre><code>run &lt;it&gt;</code></pre></li><li>Two</li></ol>");
    assert.equal(html("| A | B |", "|---|---|", "| | [x](y.md) |"),
        '<div class="table"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td></td><td><a href="y.md">x</a></td></tr></tbody></table></div>');
    assert.equal(html('{% hint style="info" %}', "Hi", "{% endhint %}"), '<div class="hint info"><p>Hi</p></div>');
});
