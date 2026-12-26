// Names and values as Java code. Pure.

// Words that Java keeps for itself, and methods that every object has already.
const RESERVED = new Set(`abstract assert boolean break byte case catch char class const continue default do double else enum
extends false final finally float for goto if implements import instanceof int interface long native new null package private
protected public return short static strictfp super switch synchronized this throw throws transient true try void volatile while
clone equals finalize getClass hashCode notify notifyAll toString wait`.split(/\s+/));

export const isMethodName = (name: string) => /^[a-z_$][\w$]*$/i.test(name) && name !== "_" && !RESERVED.has(name);

// "WANT L4" becomes ["Want", "L4"]. A word that is not all capitals keeps its own, as in "TeleOp".
function wordsOf(text: string) {
    const plain = text.normalize("NFKD").replace(/\p{M}/gu, ""); // without accents
    return (plain.match(/[a-z0-9]+/gi) ?? []).map((word) => {
        const rest = word.slice(1);
        return word[0].toUpperCase() + (word === word.toUpperCase() ? rest.toLowerCase() : rest);
    });
}

// "WANT L4" becomes "WantL4". `fallback` is used where nothing is left that Java allows, or before a digit.
export function pascalCase(text: string, fallback: string) {
    const name = wordsOf(text).join("");
    return /^[a-z]/i.test(name) ? name : fallback + name;
}

export function camelCase(text: string, fallback: string) {
    const name = pascalCase(text, fallback);
    return name[0].toLowerCase() + name.slice(1);
}

// Gives names that nothing else has. Two names with the same key count as the same.
export function createNames(taken: Iterable<string> = [], keyOf = (name: string) => name) {
    const used = new Set([...taken].map(keyOf));
    return (name: string) => {
        let free = name;
        for (let n = 2; used.has(keyOf(free)) || RESERVED.has(free); n++) free = `${name}${n}`;
        used.add(keyOf(free));
        return free;
    };
}

// JSON escapes text the way Java does.
export const text = (value: string) => JSON.stringify(value);

// A whole number that does not fit an int needs a point.
export function number(value: number) {
    if (Object.is(value, -0)) return "0";
    const digits = String(value);
    return Number.isInteger(value) && Math.abs(value) >= 2 ** 31 && /^-?\d+$/.test(digits) ? `${digits}.0` : digits;
}

// Text in a comment. A line break or */ would end it, and Java reads \u even there.
export const comment = (value: string) => value.replace(/[\s\\]+/g, " ").replaceAll("*/", "* /").trim();

// Moves lines to the right by this many tabs. Text values never contain a line break.
export const indent = (code: string, tabs = 1) => code.replace(/^(?=.)/gm, "\t".repeat(tabs));

const SHORT = 80;

// A call, with each argument on a line of its own if it would be too long for one.
export function call(name: string, args: readonly string[]) {
    const line = `${name}(${args.join(", ")})`;
    return line.length <= SHORT && !line.includes("\n") ? line : `${name}(\n${indent(args.join(",\n"), 2)})`;
}
