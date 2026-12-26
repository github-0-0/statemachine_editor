// Browser storage can throw (private mode, quota), so every access goes through here.
export function readSetting(key: string) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

// Returns null, or the error if the value was not written.
export function writeSetting(key: string, value: string) {
    try {
        localStorage.setItem(key, value);
        return null;
    } catch (error) {
        return error as DOMException;
    }
}

// Settings of this tab alone. They survive a reload, but not closing the tab.
export function readTabSetting(key: string) {
    try {
        return sessionStorage.getItem(key);
    } catch {
        return null;
    }
}

export function writeTabSetting(key: string, value: string) {
    try {
        sessionStorage.setItem(key, value);
    } catch { /* a reload then uses the setting that all tabs share */ }
}
