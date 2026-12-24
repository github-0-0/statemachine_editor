// localStorage can throw (private mode, quota), so every access goes through here.
export function readSetting(key) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

// Returns null, or the error if the value was not written.
export function writeSetting(key, value) {
    try {
        localStorage.setItem(key, value);
        return null;
    } catch (error) {
        return error;
    }
}
