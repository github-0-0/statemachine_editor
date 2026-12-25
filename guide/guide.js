// The guide's reader: shows one page of Markdown, with the contents on the left and the page's headings on the right.
// Pages have addresses like index.html?page=tutorial/parts#add-the-lift, so links and the Back button just work.
import { plainText, readSummary, renderMarkdown, slugOf } from "./markdown.js";

const byId = (id) => document.getElementById(id);
const START = "README.md";

function element(tag, text = "", className = "") {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = className;
    return el;
}

function link(text, href, className = "") {
    const el = element("a", text, className);
    el.href = href;
    return el;
}

async function readFile(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`${path} could not be read.`);
    return response.text();
}

function addressOf(path, anchor = "") {
    return `${path === START ? "index.html" : `?page=${path.replace(/\.md$/, "")}`}${anchor && `#${anchor}`}`;
}

// Links between pages are relative to the page they are on, so that they also work on GitHub and GitBook.
const resolver = (pagePath) => (address) => {
    if (/^https?:/.test(address)) return address;
    if (address.startsWith("#")) return address;
    const { pathname, hash } = new URL(address, `http://guide/${pagePath}`);
    const path = pathname.slice(1);
    return path.endsWith(".md") ? addressOf(path, hash.slice(1)) : path;
};

function showContents(groups, current) {
    byId("contents").replaceChildren(...groups.flatMap(({ title, pages }) => {
        const list = element("ul");
        list.append(...pages.map((page) => {
            const item = element("li");
            const pageLink = link(page.title, addressOf(page.path));
            if (page === current) pageLink.setAttribute("aria-current", "page");
            item.append(pageLink);
            return item;
        }));
        return title ? [element("h2", title), list] : [list];
    }));
}

function showHeadings() {
    const headings = [...byId("page").querySelectorAll("h2, h3")];
    byId("onThisPage").hidden = headings.length < 2;
    const links = headings.map((heading) => link(heading.textContent, `#${heading.id}`, heading.localName));
    byId("headings").replaceChildren(...links);
    if (!headings.length) return;

    // Marks the heading that is being read: the last one above the upper part of the window.
    const mark = () => {
        const passed = headings.filter((heading) => heading.getBoundingClientRect().top < 120).length;
        const isAtEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
        const reading = isAtEnd ? headings.length - 1 : Math.max(0, passed - 1);
        links.forEach((el, i) => el.classList.toggle("reading", i === reading));
    };
    addEventListener("scroll", mark, { passive: true });
    mark();
}

function showNeighbors(pages, current) {
    const at = pages.indexOf(current);
    const card = (page, label) => {
        if (!page) return [];
        const el = link("", addressOf(page.path), label.toLowerCase());
        el.append(element("small", label), element("span", page.title));
        return [el];
    };
    byId("neighbors").replaceChildren(...card(pages[at - 1], "Previous"), ...card(pages[at + 1], "Next"));
}

function addCopyButtons() {
    for (const block of byId("page").querySelectorAll("pre")) {
        const copy = element("button", "Copy");
        copy.type = "button";
        copy.addEventListener("click", async () => {
            await navigator.clipboard.writeText(block.querySelector("code").textContent);
            copy.textContent = "Copied";
            setTimeout(() => { copy.textContent = "Copy"; }, 1500);
        });
        block.append(copy);
    }
}

// --- Search ---

// One entry for each heading: its page, and the text up to the next heading.
function sectionsOf(page, markdown) {
    return markdown.split(/^(?=#{1,3} )/m).filter((part) => part.startsWith("#")).map((part) => {
        const [first, ...rest] = part.split(/\r?\n/);
        const heading = first.replace(/^#+ /, "");
        const text = plainText(rest.filter((line) => !/^(\{%|!\[|```|\|[-|\s]+$)/.test(line.trim())).join(" "))
            .replace(/[|\s]+/g, " ").trim();
        return { page, heading: plainText(heading), anchor: first.startsWith("# ") ? "" : slugOf(heading), text };
    });
}

function find(sections, query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const has = (text) => words.every((word) => text.toLowerCase().includes(word));
    if (!words.length) return [];
    const inHeading = sections.filter(({ heading }) => has(heading));
    const inText = sections.filter((section) => !inHeading.includes(section) && has(`${section.heading} ${section.text}`));
    return [...inHeading, ...inText].slice(0, 8).map((section) => {
        const near = section.text.toLowerCase().indexOf(words[0]) - 30;
        const at = near > 0 ? section.text.indexOf(" ", near) + 1 : 0; // starts with a whole word
        return { ...section, excerpt: `${at ? "…" : ""}${section.text.slice(at, at + 110)}` };
    });
}

function setupSearch(pages) {
    const input = byId("search");
    const results = byId("results");
    let sections;
    // The pages are read when the search is first used.
    const load = () => (sections ??= Promise.all(pages.map(async (page) => sectionsOf(page, await readFile(page.path))))
        .then((all) => all.flat()));

    async function search() {
        const query = input.value;
        const found = find(await load(), query);
        if (query !== input.value) return; // typed on in the meantime
        results.hidden = !query.trim();
        results.replaceChildren(...found.map(({ page, heading, anchor, excerpt }) => {
            const el = link("", addressOf(page.path, anchor));
            el.append(element("strong", heading), element("small", heading === page.title ? "" : page.title), element("span", excerpt));
            return el;
        }));
        if (!found.length) results.append(element("p", "Nothing found."));
    }
    const close = () => { results.hidden = true; };

    input.addEventListener("focus", load);
    input.addEventListener("input", search);
    input.addEventListener("keydown", ({ key }) => {
        if (key === "Enter") results.querySelector("a")?.click();
    });
    results.addEventListener("click", close); // a result on this page does not load a new one
    byId("searchArea").addEventListener("focusout", ({ relatedTarget }) => {
        if (!byId("searchArea").contains(relatedTarget)) close();
    });
    document.addEventListener("keydown", (event) => {
        if (event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            input.focus();
            input.select();
        }
        if (event.key === "Escape") {
            close();
            document.body.classList.remove("menu-open");
        }
    });
}

// --- Start ---

function setupButtons() {
    byId("themeBtn").addEventListener("click", () => {
        const { dataset } = document.documentElement;
        dataset.theme = dataset.theme === "dark" ? "light" : "dark";
        try {
            localStorage.setItem("theme", dataset.theme); // the editor uses the same setting
        } catch { /* it lasts until the page closes */ }
    });
    byId("menuBtn").addEventListener("click", () => document.body.classList.toggle("menu-open"));
}

async function start() {
    setupButtons();
    const wanted = new URLSearchParams(location.search).get("page");
    const groups = readSummary(await readFile("SUMMARY.md"));
    const pages = groups.flatMap((group) => group.pages);
    const current = pages.find(({ path }) => path === (wanted ? `${wanted}.md` : START));
    showContents(groups, current);
    setupSearch(pages);
    if (!current) {
        byId("page").replaceChildren(element("h1", "Page not found"), link("Go to the first page", addressOf(START)));
        return;
    }
    byId("page").innerHTML = renderMarkdown(await readFile(current.path), resolver(current.path));
    document.title = `${current.title} - Monophonic guide`;
    byId("contents").querySelector("[aria-current]").scrollIntoView({ block: "nearest" });
    addCopyButtons();
    showHeadings();
    showNeighbors(pages, current);
    // The heading in the address did not exist yet when the browser looked for it.
    if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
}

start().catch((error) => {
    byId("page").replaceChildren(element("h1", "The guide could not be loaded"), element("p", error.message));
});
