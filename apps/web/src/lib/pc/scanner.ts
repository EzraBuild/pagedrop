/** Talks to the page-processing worker. One worker, requests answered in order. */
import type { EnhanceMode, Quad, Rotation } from '@pagedrop/scan';
import type { DetectResult, ProcessResult, ScanRequest, ScanResponse } from './scan-types';

type Pending = { resolve: (v: never) => void; reject: (e: Error) => void };
/** Omit that keeps each member of a union separate. */
type Request = ScanRequest extends infer R
	? R extends ScanRequest
		? Omit<R, 'id'>
		: never
	: never;

export class Scanner {
	#worker: Worker | null = null;
	#next = 1;
	#pending = new Map<number, Pending>();

	#get(): Worker {
		if (this.#worker) return this.#worker;
		const w = new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' });
		w.onmessage = (ev: MessageEvent<ScanResponse>) => {
			const p = this.#pending.get(ev.data.id);
			if (!p) return;
			this.#pending.delete(ev.data.id);
			if (ev.data.ok) p.resolve(ev.data.result as never);
			else p.reject(new Error(ev.data.error));
		};
		w.onerror = (ev) => {
			for (const p of this.#pending.values()) p.reject(new Error(ev.message || 'Worker failed'));
			this.#pending.clear();
			this.#worker?.terminate();
			this.#worker = null;
		};
		this.#worker = w;
		return w;
	}

	#call<T>(req: Request): Promise<T> {
		const id = this.#next++;
		return new Promise<T>((resolve, reject) => {
			this.#pending.set(id, { resolve, reject });
			this.#get().postMessage({ ...req, id });
		});
	}

	detect(key: string, photo: Blob): Promise<DetectResult> {
		return this.#call({ op: 'detect', key, photo });
	}

	process(
		key: string,
		photo: Blob,
		quad: Quad,
		mode: EnhanceMode,
		rotation: Rotation
	): Promise<ProcessResult> {
		return this.#call({ op: 'process', key, photo, quad, mode, rotation });
	}

	destroy(): void {
		this.#worker?.terminate();
		this.#worker = null;
	}
}
