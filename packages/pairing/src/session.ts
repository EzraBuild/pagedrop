/**
 * Pairing sessions: the PC (host) and the phone (guest) find each other in a
 * room, agree that this phone belongs to this session, and open a direct link.
 *
 * Messages through the room (all sealed):
 *   phone → PC   hello { device, label }   "I'm this phone"
 *   PC → phone   welcome | busy | bye       accepted / another phone owns this code / session ended
 *   both ways    offer | answer | ice       WebRTC signaling (PC offers)
 *
 * A session belongs to the first phone that says hello. The same phone can
 * come back (reload, network drop) and is recognised by its device ID; any
 * other phone is refused. If no phone joins in time, the code expires.
 */
import { deriveSession } from './crypto';
import { Emitter } from './emitter';
import { PeerLink, isSignalMessage } from './peer';
import { RoomClient, type RoomFatal } from './room';
import { SecureRoom } from './secure';

export interface PhoneInfo {
	/** Random ID the phone keeps for this session, so a reload is recognised. */
	device: string;
	/** Human label, e.g. "iPhone · Safari". */
	label: string;
}

type Hello = { t: 'hello'; device: string; label: string };
type Control = { t: 'welcome' } | { t: 'busy' } | { t: 'bye' };

const isHello = (m: unknown): m is Hello => {
	const h = m as Hello;
	return (
		typeof h === 'object' &&
		h !== null &&
		h.t === 'hello' &&
		typeof h.device === 'string' &&
		/^[0-9a-f]{16,64}$/.test(h.device) &&
		typeof h.label === 'string' &&
		h.label.length <= 80
	);
};
const isControl = (m: unknown): m is Control => {
	const t = (m as Control | null)?.t;
	return t === 'welcome' || t === 'busy' || t === 'bye';
};

// ---------------------------------------------------------------- PC

export type HostState =
	| { s: 'starting' }
	/** QR shown, no phone yet. */
	| { s: 'waiting'; expiresAt: number }
	/** No phone joined in time; a new code is needed. */
	| { s: 'expired' }
	/** The phone said hello; setting up the direct link. */
	| { s: 'connecting'; phone: PhoneInfo }
	| { s: 'connected'; phone: PhoneInfo }
	/** The phone went away (locked screen, network); waiting for it to come back. */
	| { s: 'phone-lost'; phone: PhoneInfo }
	/** A direct path between the devices couldn't be found. */
	| { s: 'direct-failed'; phone: PhoneInfo }
	/** Can't reach the signaling server and no direct link is up. */
	| { s: 'offline'; phone?: PhoneInfo }
	| { s: 'error'; reason: 'other-tab' | 'room-full' | 'room-limit' | 'bad-request' | 'expired' };

export interface HostEvents extends Record<string, unknown> {
	state: HostState;
	/** A phone was accepted for this session for the first time. */
	paired: PhoneInfo;
	/** Another phone tried to join and was turned away. */
	refused: PhoneInfo;
	/** The direct link is open. */
	link: { link: PeerLink; channel: RTCDataChannel };
}

export interface HostOptions {
	signalUrl: string;
	secret: string;
	/** The phone this session already belongs to (restored after a refresh). */
	phone?: PhoneInfo;
	/** How long the QR code is valid before a phone joins. Default 10 minutes. */
	codeTtlMs?: number;
	/** How long to wait for the direct link before reporting failure. Default 15 s. */
	directTimeoutMs?: number;
	iceServers?: RTCIceServer[];
}

export class HostSession extends Emitter<HostEvents> {
	state: HostState = { s: 'starting' };
	phone: PhoneInfo | null;
	link: PeerLink | null = null;

	#opts: HostOptions;
	#room: RoomClient | null = null;
	#secure: SecureRoom | null = null;
	#phonePeer: string | null = null;
	#expiry: ReturnType<typeof setTimeout> | undefined;
	#directTimer: ReturnType<typeof setTimeout> | undefined;
	#closed = false;

	constructor(opts: HostOptions) {
		super();
		this.#opts = opts;
		this.phone = opts.phone ?? null;
	}

	async start(): Promise<void> {
		const { roomId, key } = await deriveSession(this.#opts.secret);
		if (this.#closed) return;
		const room = new RoomClient({ url: this.#opts.signalUrl, roomId, role: 'host' });
		const secure = new SecureRoom(room, key, 'host');
		this.#room = room;
		this.#secure = secure;

		room.on('state', (s) => {
			if (s === 'open') {
				if (this.state.s === 'offline' || this.state.s === 'starting') this.#idle();
			} else if (s === 'reconnecting' && this.state.s !== 'connected') {
				this.#set({ s: 'offline', ...(this.phone ? { phone: this.phone } : {}) });
			}
		});
		room.on('fatal', (f) => this.#fatal(f));
		room.on('leave', (id) => {
			if (id !== this.#phonePeer) return;
			this.#phonePeer = null;
			// A direct link survives the phone's signaling socket dropping.
			if (this.state.s !== 'connected' && this.phone)
				this.#set({ s: 'phone-lost', phone: this.phone });
		});
		secure.on('message', ({ from, msg }) => {
			if (isHello(msg)) this.#onHello(from, msg);
			else if (isSignalMessage(msg) && from === this.#phonePeer) {
				this.link?.handle(msg).catch(() => this.#directFailed());
			}
		});
		room.connect();
	}

	/** Ends the session for the phone too. */
	async end(): Promise<void> {
		if (this.#phonePeer) await this.#secure?.send(this.#phonePeer, { t: 'bye' } satisfies Control);
		this.close();
	}

	close(): void {
		this.#closed = true;
		clearTimeout(this.#expiry);
		clearTimeout(this.#directTimer);
		this.link?.close();
		this.#room?.close();
	}

	/** Try the direct link again, e.g. after the user joined the same Wi-Fi. */
	retryDirect(): void {
		if (this.#phonePeer && this.phone) this.#connect(this.#phonePeer, this.phone);
	}

	#idle(): void {
		if (this.phone) {
			this.#set({ s: 'phone-lost', phone: this.phone });
			return;
		}
		const ttl = this.#opts.codeTtlMs ?? 10 * 60_000;
		const expiresAt = Date.now() + ttl;
		this.#set({ s: 'waiting', expiresAt });
		clearTimeout(this.#expiry);
		this.#expiry = setTimeout(() => {
			if (this.phone || this.#closed) return;
			this.#room?.close();
			this.#set({ s: 'expired' });
		}, ttl);
	}

	#onHello(from: string, hello: Hello): void {
		const phone: PhoneInfo = { device: hello.device, label: hello.label.slice(0, 80) };
		if (this.phone && this.phone.device !== phone.device) {
			void this.#secure?.send(from, { t: 'busy' } satisfies Control);
			this.emit('refused', phone);
			return;
		}
		if (this.state.s === 'expired') return;
		const first = !this.phone;
		this.phone = phone;
		clearTimeout(this.#expiry);
		if (first) this.emit('paired', phone);
		void this.#secure?.send(from, { t: 'welcome' } satisfies Control);
		this.#connect(from, phone);
	}

	#connect(peer: string, phone: PhoneInfo): void {
		this.#phonePeer = peer;
		this.link?.close();
		const link = new PeerLink({
			role: 'host',
			send: (m) => void this.#secure?.send(peer, m),
			...(this.#opts.iceServers ? { iceServers: this.#opts.iceServers } : {})
		});
		this.link = link;
		this.#set({ s: 'connecting', phone });
		clearTimeout(this.#directTimer);
		this.#directTimer = setTimeout(() => {
			if (this.link === link && this.state.s === 'connecting') this.#directFailed();
		}, this.#opts.directTimeoutMs ?? 15_000);
		link.on('open', (channel) => {
			if (this.link !== link) return;
			clearTimeout(this.#directTimer);
			this.#set({ s: 'connected', phone });
			this.emit('link', { link, channel });
		});
		link.on('state', (s) => {
			if (this.link === link && s === 'failed') this.#directFailed();
		});
		link.on('close', () => {
			if (this.link !== link || this.#closed) return;
			if (this.state.s === 'connected') this.#set({ s: 'phone-lost', phone });
		});
		link.start().catch(() => this.#directFailed());
	}

	#directFailed(): void {
		clearTimeout(this.#directTimer);
		if (this.phone && this.state.s !== 'connected') {
			this.#set({ s: 'direct-failed', phone: this.phone });
		}
	}

	#fatal(f: RoomFatal): void {
		clearTimeout(this.#expiry);
		this.#set({ s: 'error', reason: f === 'replaced' ? 'other-tab' : f });
	}

	#set(s: HostState): void {
		this.state = s;
		this.emit('state', s);
	}
}

// ---------------------------------------------------------------- phone

export type GuestState =
	| { s: 'connecting' }
	/** In the room, but the PC isn't there (tab closed, PC asleep). */
	| { s: 'pc-missing' }
	/** The PC accepted this phone; setting up the direct link. */
	| { s: 'pairing' }
	| { s: 'connected' }
	/** The direct link dropped; trying again. */
	| { s: 'reconnecting' }
	| { s: 'direct-failed' }
	/** Another phone already owns this code. */
	| { s: 'refused' }
	/** The PC ended the session. */
	| { s: 'ended' }
	| { s: 'offline' }
	| { s: 'error'; reason: RoomFatal };

export interface GuestEvents extends Record<string, unknown> {
	state: GuestState;
	link: { link: PeerLink; channel: RTCDataChannel };
}

export interface GuestOptions {
	signalUrl: string;
	secret: string;
	phone: PhoneInfo;
	/** How long to wait for the PC before saying it can't be reached. Default 6 s. */
	pcMissingMs?: number;
	iceServers?: RTCIceServer[];
}

export class GuestSession extends Emitter<GuestEvents> {
	state: GuestState = { s: 'connecting' };
	link: PeerLink | null = null;

	#opts: GuestOptions;
	#room: RoomClient | null = null;
	#secure: SecureRoom | null = null;
	#host: string | null = null;
	#missingTimer: ReturnType<typeof setTimeout> | undefined;
	#retryTimer: ReturnType<typeof setTimeout> | undefined;
	#done = false;

	constructor(opts: GuestOptions) {
		super();
		this.#opts = opts;
	}

	async start(): Promise<void> {
		const { roomId, key } = await deriveSession(this.#opts.secret);
		if (this.#done) return;
		const room = new RoomClient({
			url: this.#opts.signalUrl,
			roomId,
			role: 'guest',
			peerId: this.#opts.phone.device.slice(0, 16)
		});
		const secure = new SecureRoom(room, key, 'guest');
		this.#room = room;
		this.#secure = secure;

		room.on('state', (s) => {
			if (s === 'open') this.#armMissing();
			else if (s === 'reconnecting' && this.state.s !== 'connected') this.#set({ s: 'offline' });
		});
		room.on('fatal', (f) => this.#finish({ s: 'error', reason: f }));
		room.on('join', (p) => {
			if (p.role !== 'host') return;
			this.#host = p.id;
			clearTimeout(this.#missingTimer);
			if (this.state.s !== 'connected') this.#hello();
		});
		room.on('leave', (id) => {
			if (id !== this.#host) return;
			this.#host = null;
			if (this.state.s !== 'connected') this.#armMissing();
		});
		secure.on('message', ({ from, msg }) => {
			if (from !== this.#host) return;
			if (isControl(msg)) {
				if (msg.t === 'welcome') this.#set({ s: 'pairing' });
				else if (msg.t === 'busy') this.#finish({ s: 'refused' });
				else this.#finish({ s: 'ended' });
				return;
			}
			if (!isSignalMessage(msg)) return;
			if (msg.k === 'offer') this.#newLink(from);
			this.link?.handle(msg).catch(() => this.#set({ s: 'direct-failed' }));
		});
		room.connect();
	}

	close(): void {
		this.#done = true;
		clearTimeout(this.#missingTimer);
		clearTimeout(this.#retryTimer);
		this.link?.close();
		this.#room?.close();
	}

	/** Ask the PC to try the direct link again. */
	retry(): void {
		if (this.#host) this.#hello();
	}

	#hello(): void {
		if (!this.#host || this.#done) return;
		this.#set(
			this.state.s === 'connecting' || this.state.s === 'pc-missing' || this.state.s === 'offline'
				? { s: 'connecting' }
				: { s: 'reconnecting' }
		);
		void this.#secure?.send(this.#host, {
			t: 'hello',
			device: this.#opts.phone.device,
			label: this.#opts.phone.label
		} satisfies Hello);
	}

	#newLink(host: string): void {
		this.link?.close();
		const link = new PeerLink({
			role: 'guest',
			send: (m) => void this.#secure?.send(host, m),
			...(this.#opts.iceServers ? { iceServers: this.#opts.iceServers } : {})
		});
		this.link = link;
		link.on('open', (channel) => {
			if (this.link !== link) return;
			this.#set({ s: 'connected' });
			this.emit('link', { link, channel });
		});
		link.on('state', (s) => {
			if (this.link === link && s === 'failed' && this.state.s !== 'connected') {
				this.#set({ s: 'direct-failed' });
			}
		});
		link.on('close', () => {
			if (this.link !== link || this.#done) return;
			if (this.state.s === 'connected') {
				// Locked screen or a network blip: ask for a fresh link shortly.
				this.#set({ s: 'reconnecting' });
				clearTimeout(this.#retryTimer);
				this.#retryTimer = setTimeout(() => this.#hello(), 800);
			}
		});
	}

	#armMissing(): void {
		clearTimeout(this.#missingTimer);
		if (this.#host) return;
		this.#missingTimer = setTimeout(() => {
			if (!this.#host && this.state.s !== 'connected' && !this.#done)
				this.#set({ s: 'pc-missing' });
		}, this.#opts.pcMissingMs ?? 6000);
	}

	#finish(s: GuestState): void {
		this.#set(s);
		this.close();
	}

	#set(s: GuestState): void {
		this.state = s;
		this.emit('state', s);
	}
}
