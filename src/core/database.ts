// IndexedDB, for what localStorage cannot hold. It can fail like localStorage does (private mode, quota), so every access
// goes through here.
const OPEN_TIMEOUT = 5000; // some browsers never answer

// Returns a function that does one piece of work in this store. It throws if that fails.
export function databaseStore(databaseName: string, storeName: string) {
    function open(): Promise<IDBDatabase> {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(databaseName, 1);
            const timer = setTimeout(() => reject(new Error("IndexedDB did not answer")), OPEN_TIMEOUT);
            request.onupgradeneeded = () => request.result.createObjectStore(storeName);
            request.onsuccess = () => {
                clearTimeout(timer);
                resolve(request.result);
            };
            request.onerror = () => {
                clearTimeout(timer);
                reject(request.error);
            };
        });
    }

    return async function access<R>(mode: IDBTransactionMode, work: (values: IDBObjectStore) => IDBRequest<R>): Promise<R> {
        const database = await open();
        try {
            return await new Promise((resolve, reject) => {
                const transaction = database.transaction(storeName, mode);
                const request = work(transaction.objectStore(storeName));
                transaction.oncomplete = () => resolve(request.result);
                transaction.onabort = () => reject(transaction.error);
            });
        } finally {
            database.close();
        }
    };
}

// A store that holds only one value.
export function databaseValue<T>(databaseName: string, storeName: string) {
    const KEY = "current";
    const access = databaseStore(databaseName, storeName);
    return {
        // Null if there is none. Throws if the storage cannot be read, because there may be a value in it.
        read: async (): Promise<T | null> => await access("readonly", (values) => values.get(KEY)) ?? null,
        // Replaces the value, or removes it if it is null. Returns whether that worked.
        async write(value: T | null) {
            try {
                await access("readwrite", (values) => (value ? values.put(value, KEY) : values.delete(KEY)) as IDBRequest<unknown>);
                return true;
            } catch (error) {
                console.warn(`${databaseName}:`, error);
                return false;
            }
        },
    };
}
