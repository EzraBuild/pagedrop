/**
 * Tiny IndexedDB key-value store. Keeps the PC's session (and later its
 * pages) across a refresh. Values are structured-cloned, so Blobs work.
 */
const DB = 'pagedrop';
const STORE = 'kv';

let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
	dbPromise ??= new Promise((resolve, reject) => {
		const req = indexedDB.open(DB, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(STORE);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error ?? new Error('IndexedDB unavailable'));
		req.onblocked = () => reject(new Error('IndexedDB blocked by another tab'));
	});
	return dbPromise;
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
	return db().then(
		(d) =>
			new Promise<T>((resolve, reject) => {
				const tx = d.transaction(STORE, mode);
				const req = fn(tx.objectStore(STORE));
				tx.oncomplete = () => resolve(req.result as T);
				tx.onerror = () => reject(tx.error ?? new Error('IndexedDB error'));
				tx.onabort = () => reject(tx.error ?? new Error('IndexedDB aborted'));
			})
	);
}

export const kv = {
	get: <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key)),
	set: (key: string, value: unknown) => run<void>('readwrite', (s) => s.put(value, key)),
	del: (key: string) => run<void>('readwrite', (s) => s.delete(key))
};

/**
 * Blobs as plain data for IndexedDB. Safari's Private Browsing refuses to
 * store Blob objects in IndexedDB, but ArrayBuffers work everywhere.
 */
export interface StoredBlob {
	type: string;
	data: ArrayBuffer;
}

export async function toStored(blob: Blob): Promise<StoredBlob> {
	return { type: blob.type, data: await blob.arrayBuffer() };
}

export function fromStored(s: StoredBlob): Blob {
	return new Blob([s.data], { type: s.type });
}
