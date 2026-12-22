/** Minimal typed event emitter. Listeners that throw are reported, not swallowed. */
export class Emitter<Events extends Record<string, unknown>> {
	#listeners = new Map<keyof Events, Set<(payload: never) => void>>();

	on<K extends keyof Events>(type: K, fn: (payload: Events[K]) => void): () => void {
		let set = this.#listeners.get(type);
		if (!set) this.#listeners.set(type, (set = new Set()));
		set.add(fn);
		return () => set.delete(fn);
	}

	protected emit<K extends keyof Events>(type: K, payload: Events[K]): void {
		for (const fn of this.#listeners.get(type) ?? []) {
			try {
				(fn as (p: Events[K]) => void)(payload);
			} catch (err) {
				queueMicrotask(() => {
					throw err;
				});
			}
		}
	}
}
