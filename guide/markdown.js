// Turns the guide's Markdown into HTML. It knows what the guide uses, and no more: headings, paragraphs, lists,
// tables, code, pictures, links, <kbd>, and GitBook's {% hint %} boxes.

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// The text of Markdown without its marks.
export const plainText = (markdown) => markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<\/?kbd>|\*\*|`/g, "").replace(/<(https?:[^>]+)>/g, "$1");

// The anchor of a heading, the same as on GitHub and GitBook.
export const slugOf = (heading) => plainText(heading).toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s/g, "-");

// `resolve` turns the address in a link or picture into the one to use on the page.
function inline(text, resolve) {
    // Code is set aside first, because nothing in it has a meaning.
    const codes = [];
    const html = escapeHtml(text.replace(/`([^`]+)`/g, (_, code) => `\u0000${codes.push(code) - 1}\u0000`))
        .replace(/&lt;(\/?kbd)&gt;/g, "<$1>")
        .replace(/&lt;(https?:.+?)&gt;/g, '<a href="$1">$1</a>')
        .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, address) => `<img src="${resolve(address)}" alt="${alt}">`)
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, address) => `<a href="${resolve(address)}">${label}</a>`)
        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    return html.replace(/\u0000(\d+)\u0000/g, (_, index) => `<code>${escapeHtml(codes[index])}</code>`);
}

const LIST_ITEM = /^(?:[*-]|\d+\.) +/;
const HINT = /^\{% hint style="(\w+)" %\}$/;
const isTableLine = (line) => line.startsWith("|");
const startsBlock = (line) => /^(#{1,4} |```|!\[|\{%)/.test(line) || isTableLine(line) || LIST_ITEM.test(line);

const cellsOf = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());

function table(lines, resolve) {
    const [head, , ...rows] = lines.map(cellsOf);
    const row = (cells, tag) => `<tr>${cells.map((cell) => `<${tag}>${inline(cell, resolve)}</${tag}>`).join("")}</tr>`;
    return `<div class="table"><table><thead>${row(head, "th")}</thead><tbody>${
        rows.map((cells) => row(cells, "td")).join("")}</tbody></table></div>`;
}

export function renderMarkdown(markdown, resolve = (address) => address) {
    const lines = markdown.split(/\r?\n/);
    const html = [];
    let at = 0;
    // Takes lines for as long as `belongs` is true.
    const take = (belongs) => {
        const start = at;
        while (at < lines.length && belongs(lines[at])) at++;
        return lines.slice(start, at);
    };

    while (at < lines.length) {
        const line = lines[at];
        const heading = line.match(/^(#{1,4}) (.+)/);
        const hint = line.match(HINT);
        if (!line.trim()) {
            at++;
        } else if (heading) {
            const [, { length: level }, text] = heading;
            html.push(`<h${level} id="${slugOf(text)}">${inline(text, resolve)}</h${level}>`);
            at++;
        } else if (line.startsWith("```")) {
            at++;
            html.push(`<pre><code>${escapeHtml(take((next) => !next.startsWith("```")).join("\n"))}</code></pre>`);
            at++;
        } else if (hint) {
            at++;
            const content = take((next) => next !== "{% endhint %}").join("\n");
            html.push(`<div class="hint ${hint[1]}">${renderMarkdown(content, resolve)}</div>`);
            at++;
        } else if (isTableLine(line)) {
            html.push(table(take(isTableLine), resolve));
        } else if (LIST_ITEM.test(line)) {
            html.push(list(line));
        } else if (line.startsWith("![")) {
            html.push(`<figure>${inline(line, resolve)}</figure>`);
            at++;
        } else {
            at++;
            const text = [line, ...take((next) => next.trim() && !startsBlock(next))].join(" ");
            html.push(`<p>${inline(text, resolve)}</p>`);
        }
    }
    return html.join("\n");

    // An item goes on for as long as its lines are indented. Empty lines between items do not end the list.
    function list(first) {
        const tag = /^\d/.test(first) ? "ol" : "ul";
        const items = [];
        while (at < lines.length && LIST_ITEM.test(lines[at])) {
            const [mark] = lines[at].match(LIST_ITEM);
            const text = lines[at++].slice(mark.length);
            const goesOn = (next = "") => next.startsWith("  ") || LIST_ITEM.test(next);
            const more = take((next) => next.startsWith("  ") || (!next.trim() && goesOn(lines[at + 1])))
                .map((next) => next.replace(new RegExp(`^ {1,${mark.length}}`), ""));
            items.push(`<li>${inline(text, resolve)}${more.some((next) => next.trim()) ? `\n${renderMarkdown(more.join("\n"), resolve)}` : ""}</li>`);
        }
        return `<${tag}>${items.join("")}</${tag}>`;
    }
}

// The guide's order of pages, from SUMMARY.md: [{ title, pages: [{ title, path }] }]. The first group has no title.
export function readSummary(markdown) {
    const groups = [{ title: "", pages: [] }];
    for (const line of markdown.split(/\r?\n/)) {
        const [, title] = line.match(/^## (.+)/) ?? [];
        const [, page, path] = line.match(/^\* \[(.+)\]\((.+)\)/) ?? [];
        if (title) groups.push({ title, pages: [] });
        if (page) groups.at(-1).pages.push({ title: page, path });
    }
    return groups;
}
