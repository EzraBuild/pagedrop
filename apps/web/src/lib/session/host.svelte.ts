/**
 * The PC's pairing session as reactive state. Keeps the secret and the paired
 * phone in IndexedDB so a refresh picks up where it left off.
 */
import { PUBLIC_SIGNAL_URL } from '$app/env/public';
import {
	HostSession,
	createSecret,
	type HostState,
	type PeerLink,
	type PhoneInfo
} from '@pagedrop/pairing';
import { kv } from '#lib/kv.js';

interface Saved {
	secret: string;
	createdAt: number;
	phone?: PhoneInfo;
}

const KEY = 'session';

export class HostController {
	state = $state<HostState>({ s: 'starting' });
	phoneUrl = $state('');
	/** A non-blocking message, e.g. a second phone was turned away. */
	notice = $state<string | null>(null);
	/** Storage is blocked (private mode): a refresh starts a new session. */
	ephemeral = $state(false);

	onLink: ((link: PeerLink, channel: RTCDataChannel) => void) | null = null;

	#session: HostSession | null = null;
	#origin = '';

	async init(origin: string): Promise<void> {
		this.#origin = origin;
		let saved: Saved | undefined;
		try {
			saved = await kv.get<Saved>(KEY);
		} catch {
			this.ephemeral = true;
		}
		// A session with a phone is resumed; an unused code is replaced with a fresh one.
		await this.#start(saved?.phone ? saved : await this.#fresh());
	}

	/** A new QR code (the old one stops working). */
	async newCode(): Promise<void> {
		this.notice = null;
		await this.#start(await this.#fresh());
	}

	/** Disconnects the phone and starts over with a new code. */
	async endSession(): Promise<void> {
		await this.#session?.end();
		await this.newCode();
	}

	retryDirect(): void {
		this.#session?.retryDirect();
	}

	destroy(): void {
		this.#session?.close();
	}

	async #fresh(): Promise<Saved> {
		const saved: Saved = { secret: createSecret(), createdAt: Date.now() };
		await this.#save(saved);
		return saved;
	}

	async #save(saved: Saved): Promise<void> {
		try {
			await kv.set(KEY, saved);
		} catch {
			this.ephemeral = true;
		}
	}

	async #start(saved: Saved): Promise<void> {
		this.#session?.close();
		this.phoneUrl = `${this.#origin}/p#${saved.secret}`;
		this.state = { s: 'starting' };
		const session = new HostSession({
			signalUrl: PUBLIC_SIGNAL_URL,
			secret: saved.secret,
			...(saved.phone ? { phone: saved.phone } : {})
		});
		this.#session = session;
		session.on('state', (s) => {
			if (this.#session === session) this.state = s;
		});
		session.on('paired', (phone) => void this.#save({ ...saved, phone }));
		session.on('refused', (phone) => {
			this.notice = `${phone.label} tried to join and was turned away. One phone per session.`;
		});
		session.on('link', ({ link, channel }) => this.onLink?.(link, channel));
		await session.start();
	}
}
