/**
 * The PC's pairing session as reactive state. Keeps the secret and the paired
 * phone in IndexedDB so a refresh picks up where it left off.
 */
import { PUBLIC_SIGNAL_URL } from '$app/env/public';
import { resolve } from '$app/paths';
import {
	HostSession,
	createSecret,
	type HostState,
	type PhoneInfo,
	type Transport
} from '@pagedrop/pairing';
import { debugOn, testOptions } from '#lib/debug.js';
import { kv } from '#lib/kv.js';

interface Saved {
	secret: string;
	createdAt: number;
	phone?: PhoneInfo;
	/** The person chose the relay for this session. */
	relay?: boolean;
}

const KEY = 'session';

export class HostController {
	state = $state<HostState>({ s: 'starting' });
	phoneUrl = $state('');
	/** A non-blocking message, e.g. a second phone was turned away. */
	notice = $state<string | null>(null);
	/** Storage is blocked (private mode): a refresh starts a new session. */
	ephemeral = $state(false);
	/** The browser's own view of the network; pairing needs it, the rest of the app doesn't. */
	online = $state(true);
	#onOnline = () => (this.online = navigator.onLine);

	onTransport: ((transport: Transport) => void) | null = null;

	#session: HostSession | null = null;
	#origin = '';

	async init(origin: string): Promise<void> {
		this.#origin = origin;
		this.online = navigator.onLine;
		addEventListener('online', this.#onOnline);
		addEventListener('offline', this.#onOnline);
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
		this.notice = null;
		this.#session?.retryDirect();
	}

	/** The person chose to send pages through the relay. */
	useRelay(): void {
		this.#session?.useRelay();
	}

	destroy(): void {
		removeEventListener('online', this.#onOnline);
		removeEventListener('offline', this.#onOnline);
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
		this.phoneUrl = `${this.#origin}${resolve('/p')}#${saved.secret}`;
		this.state = { s: 'starting' };
		const session = new HostSession({
			signalUrl: PUBLIC_SIGNAL_URL,
			secret: saved.secret,
			...(saved.phone ? { phone: saved.phone } : {}),
			...(saved.relay ? { relay: true } : {}),
			...(testOptions() ? { test: testOptions() } : {})
		});
		this.#session = session;
		if (debugOn()) {
			// Test hook: lets browser tests drop this PC's connection mid-transfer.
			(window as unknown as { __pagedropPc: unknown }).__pagedropPc = {
				drop: () => session.dropConnection()
			};
		}
		session.on('state', (s) => {
			if (this.#session === session) this.state = s;
		});
		session.on('paired', (phone) => {
			saved = { ...saved, phone };
			void this.#save(saved);
		});
		session.on('relay', (relay) => {
			saved = { ...saved, relay };
			void this.#save(saved);
		});
		session.on('still-relay', () => {
			this.notice =
				'Still no direct path between your phone and this PC. Pages keep going through the relay.';
		});
		session.on('refused', (phone) => {
			this.notice = `${phone.label} tried to join and was turned away. One phone per session.`;
		});
		session.on('transport', (t) => this.onTransport?.(t));
		await session.start();
	}
}
