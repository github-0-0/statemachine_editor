// SHA-256 of files, as text. Browsers have it only on https and localhost.
const known = new WeakMap<ArrayBuffer, Promise<string>>(); // a robot's files are big, and never change once they are read

export const toHex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export function hashOf(bytes: ArrayBuffer) {
    const hash = known.get(bytes) ?? crypto.subtle.digest("SHA-256", bytes).then(toHex);
    known.set(bytes, hash);
    return hash;
}

// Git on Windows can change the line breaks of text files. They are the same file then.
export const hashOfFile = (name: string, bytes: ArrayBuffer) => hashOf(
    name.toLowerCase().endsWith(".glb") ? bytes : new TextEncoder().encode(new TextDecoder().decode(bytes).replaceAll("\r\n", "\n")).buffer);
