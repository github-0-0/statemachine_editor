// Works out numbers in Java code, such as "kGain * Constants.TAU * kWheelRadius.in(Meters) / 6.12". Pure, and runs no code.
// It knows + - * / and parentheses, the constants of the same file, and WPILib's units: Inches.of(2) and length.in(Meters).

// How much one of each unit is: in meters, rotations, meters per second or amperes.
const UNITS = {
    length: { Meters: 1, Inches: 0.0254, Feet: 0.3048, Centimeters: 0.01, Millimeters: 0.001 },
    angle: { Rotations: 1, Degrees: 1 / 360, Radians: 1 / (2 * Math.PI) },
    speed: { MetersPerSecond: 1, FeetPerSecond: 0.3048, InchesPerSecond: 0.0254 },
    current: { Amps: 1 },
} as const;
type Dimension = keyof typeof UNITS;
// Constants of other files that always have the same value.
const KNOWN: Readonly<Record<string, number>> = { PI: Math.PI, TAU: 2 * Math.PI };

// A number, or an amount with a unit. `size` is that of the unit.
interface Amount {
    readonly value: number; // in `size`
    readonly size: number;
    readonly dimension?: Dimension;
}

function unitOf(name: string): { size: number; dimension: Dimension } {
    for (const dimension of Object.keys(UNITS) as Dimension[]) {
        const sizes: Readonly<Record<string, number>> = UNITS[dimension];
        if (Object.hasOwn(sizes, name)) return { size: sizes[name], dimension };
    }
    throw new Error(`unknown unit ${name}`);
}

const lastPart = (name: string) => name.split(".").at(-1)!;
// Converting leaves rounding errors.
const convert = (value: number, from: number, to: number) => (from === to ? value : Number((value * from / to).toPrecision(12)));

const TOKEN = /\s*((?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?[dfl]?|[a-z_]\w*(?:\.[a-z_]\w*)*|\.in\b|[-+*/()])/iy;

function tokensOf(code: string) {
    const text = code.trimEnd();
    const tokens: string[] = [];
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < text.length) {
        const match = TOKEN.exec(text);
        if (!match) throw new Error("unknown code");
        tokens.push(match[1]);
    }
    return tokens;
}

// `lookUp` gives the code of a constant by its name, or undefined.
function evaluate(java: string, lookUp: (name: string) => string | undefined): Amount {
    const tokens = tokensOf(java);
    const take = (wanted?: string) => {
        const token = tokens.shift();
        if (token === undefined || (wanted && token !== wanted)) throw new Error("unknown code");
        return token;
    };
    function inParentheses<T>(read: () => T) {
        take("(");
        const result = read();
        take(")");
        return result;
    }
    function inUnit({ value, size, dimension }: Amount): Amount {
        const unit = unitOf(lastPart(inParentheses(take)));
        if (unit.dimension !== dimension) throw new Error("another kind of unit");
        return { value: convert(value, size, unit.size), size: 1 };
    }
    function constantOf(name: string): Amount {
        const code = lookUp(name);
        if (code !== undefined) return evaluate(code, lookUp);
        if (Object.hasOwn(KNOWN, lastPart(name))) return { value: KNOWN[lastPart(name)], size: 1 };
        throw new Error(`unknown name ${name}`);
    }
    function named(name: string): Amount {
        const parts = name.split(".");
        if (tokens[0] === "(") {
            const [owner, method] = [parts.slice(0, -1).join("."), parts.at(-1)];
            if (method === "of") return { value: plain(inParentheses(sum)), ...unitOf(lastPart(owner)) };
            if (method === "in") return inUnit(constantOf(owner));
            throw new Error(`unknown method ${name}`);
        }
        return constantOf(name);
    }
    function single(): Amount {
        if (tokens[0] === "(") return inParentheses(sum);
        const token = take();
        if (token === "-" || token === "+") {
            const amount = factor();
            return token === "-" ? { ...amount, value: -amount.value } : amount;
        }
        return /^[\d.]/.test(token) ? { value: Number.parseFloat(token), size: 1 } : named(token);
    }
    function factor(): Amount {
        const amount = single();
        if (tokens[0] !== ".in") return amount;
        take();
        return inUnit(amount);
    }
    // Java has no operators for amounts with units, so both sides are plain numbers.
    function chain(next: () => Amount, operators: Readonly<Record<string, (a: number, b: number) => number>>): Amount {
        let result = next();
        while (tokens.length && Object.hasOwn(operators, tokens[0])) {
            const operator = operators[take()];
            result = { value: operator(plain(result), plain(next())), size: 1 };
        }
        return result;
    }
    const product = () => chain(factor, { "*": (a, b) => a * b, "/": (a, b) => a / b });
    function sum(): Amount {
        return chain(product, { "+": (a, b) => a + b, "-": (a, b) => a - b });
    }
    const result = sum();
    if (tokens.length) throw new Error("unknown code");
    return result;
}

function plain({ value, dimension }: Amount) {
    if (dimension) throw new Error("a unit where a number was expected");
    return value;
}

// The number that this code stands for, measured in `unit` if it has one, or null if it cannot be worked out.
export function numberIn(code: string, lookUp: (name: string) => string | undefined, unit?: string): number | null {
    try {
        const amount = evaluate(code, lookUp);
        if (!unit) return finite(plain(amount));
        const { size, dimension } = unitOf(unit);
        return amount.dimension === dimension ? finite(convert(amount.value, amount.size, size)) : null;
    } catch {
        return null; // also constants that refer to each other in a circle
    }
}
const finite = (value: number) => (Number.isFinite(value) ? value : null);
