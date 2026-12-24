/**
 * Pairing sessions: the PC (host) and the phone (guest) find each other in a
 * room, agree that this phone belongs to this session, and open a direct link.
 * If no direct path exists, the person can choose the relay instead.
 *
 * Messages through the room (all sealed):
 *   phone → PC   hello { device, label }   "I'm this phone"
 *   PC → phone   welcome | busy | bye       accepted / another phone owns this code / session ended
 *   both ways    offer | answer | ice       WebRTC signaling (PC offers)
 *   PC → phone   no-direct                  the direct link failed: show the choices
 *   PC → phone   relay                      carry pages through the room from now on
 *   phone → PC   relay-ask | direct-ask     the person chose the relay / wants to try direct again
 *   both ways    x { d } and raw bytes      transfer protocol through the relay
 *
 * A session belongs to the first phone that says hello. The same phone can
 * come back (reload, network drop) and is recognised by its device ID; any
 * other phone is refused. If no phone joins in time, the code expires.
 */
import { deriveSession } from './crypto';
import { Emitter } from './emitter';
import { PeerLink, type PeerLinkOptions, isSignalMessage } from './peer';
import { RoomClient, type RoomFatal } from './room';
import { SecureRoom } from './secure';
import {
	DirectTransport,
	RelayTransport,
	type Transport,
	type Via,
	isRelayText
} from './transport';

export interface PhoneInfo {
	/** Random ID the phone keeps for this session, so a reload is recognised. */
	device: string;
	/** Human label, e.g. "iPhone · Safari". */
	label: string;
}

type Hello = { t: 'hello'; device: string; label: string };
type Control =
	{ t: 'welcome' } | { t: 'busy' } | { t: 'bye' } | { t: 'no-direct' } | { t: 'relay' };
type Ask = { t: 'relay-ask' } | { t: 'direct-ask' };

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
const CONTROLS = new Set(['welcome', 'busy', 'bye', 'no-direct', 'relay']);
const isControl = (m: unknown): m is Control => CONTROLS.has((m as Control | null)?.t as string);
const isAsk = (m: unknown): m is Ask => {
	const t = (m as Ask | null)?.t;
	return t === 'relay-ask' || t === 'direct-ask';
};

/** Options that only tests use. */
export interface TestOptions {
	/** Gather no network addresses, so the direct link can't form (forces the relay choice). */
	noDirect?: boolean;
}

function peerLink(
	role: 'host' | 'guest',
	send: PeerLinkOptions['send'],
	opts: { iceServers?: RTCIceServer[]; test?: TestOptions }
): PeerLink {
	return new PeerLink({
		role,
		send,
		...(opts.test?.noDirect
			? { iceServers: [], iceTransportPolicy: 'relay' as const }
			: opts.iceServers
				? { iceServers: opts.iceServers }
				: {})
	});
}

// ---------------------------------------------------------------- PC

export type HostState =
	| { s: 'starting' }
	/** QR shown, no phone yet. */
	| { s: 'waiting'; expiresAt: number }
	/** No phone joined in time; a new code is needed. */
	| { s: 'expired' }
	/** The phone said hello; setting up the direct link. */
	| { s: 'connecting'; phone: PhoneInfo }
	| { s: 'connected'; phone: PhoneInfo; via: Via }
	/** The phone went away (locked screen, network); waiting for it to come back. */
	| { s: 'phone-lost'; phone: PhoneInfo }
	/** A direct path between the devices couldn't be found: offer same Wi-Fi or the relay. */
	| { s: 'direct-failed'; phone: PhoneInfo }
	/** Can't reach the signaling server and no direct link is up. */
	| { s: 'offline'; phone?: PhoneInfo }
	| {
			s: 'error';
			reason: 'other-tab' | 'room-full' | 'room-limit' | 'bad-request' | 'expired' | 'ended';
	  };

export interface HostEvents extends Record<string, unknown> {
	state: HostState;
	/** A phone was accepted for this session for the first time. */
	paired: PhoneInfo;
	/** Another phone tried to join and was turned away. */
	refused: PhoneInfo;
	/** A way to carry pages is up: the direct link, or the relay. */
	transport: Transport;
	/** The person chose the relay (true) or the direct link took over again (false). Worth saving. */
	relay: boolean;
	/** Trying the direct link again while on the relay found no path; the relay carries on. */
	'still-relay': void;
}

export interface HostOptions {
	signalUrl: string;
	secret: string;
	/** The phone this session already belongs to (restored after a refresh). */
	phone?: PhoneInfo;
	/** The person already chose the relay for this session (restored after a refresh). */
	relay?: boolean;
	/** How long the QR code is valid before a phone joins. Default 10 minutes. */
	codeTtlMs?: number;
	/** How long to wait for the direct link before reporting failure. Default 10 s. */
	directTimeoutMs?: number;
	iceServers?: RTCIceServer[];
	test?: TestOptions;
}

export class HostSession extends Emitter<HostEvents> {
	state: HostState = { s: 'starting' };
	phone: PhoneInfo | null;
	link: PeerLink | null = null;

	#opts: HostOptions;
	#room: RoomClient | null = null;
	#secure: SecureRoom | null = null;
	#phonePeer: string | null = null;
	#relay: RelayTransport | null = null;
	#relayChosen: boolean;
	#expiry: ReturnType<typeof setTimeout> | undefined;
	#directTimer: ReturnType<typeof setTimeout> | undefined;
	#closed = false;

	constructor(opts: HostOptions) {
		super();
		this.#opts = opts;
		this.phone = opts.phone ?? null;
		this.#relayChosen = opts.relay ?? false;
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
			} else if (s === 'reconnecting') {
				// The relay runs over this socket, so it is gone too; a direct link is not.
				const onRelay = this.#stopRelay();
				if (this.state.s !== 'connected' || onRelay) {
					this.#set({ s: 'offline', ...(this.phone ? { phone: this.phone } : {}) });
				}
			}
		});
		room.on('fatal', (f) => this.#fatal(f));
		room.on('leave', (id) => {
			if (id !== this.#phonePeer) return;
			this.#phonePeer = null;
			const onRelay = this.#stopRelay();
			// A direct link survives the phone's signaling socket dropping; the relay doesn't.
			if ((this.state.s !== 'connected' || onRelay) && this.phone)
				this.#set({ s: 'phone-lost', phone: this.phone });
		});
		secure.on('message', ({ from, msg }) => {
			if (isHello(msg)) this.#onHello(from, msg);
			else if (from !== this.#phonePeer) return;
			else if (isRelayText(msg)) this.#relay?.receiveText(msg.d);
			else if (isSignalMessage(msg)) this.link?.handle(msg).catch(() => this.#directFailed());
			else if (isAsk(msg)) {
				if (msg.t === 'relay-ask') this.useRelay();
				else this.retryDirect();
			}
		});
		secure.on('bytes', ({ from, bytes }) => {
			if (from === this.#phonePeer) this.#relay?.receiveBytes(bytes);
		});
		room.connect();
	}

	/**
	 * Ends the session for the phone too: a sealed goodbye for the fast path, and
	 * the room server closes the room for good, so a phone whose socket was down
	 * for that moment learns it when it reconnects.
	 */
	async end(): Promise<void> {
		if (this.#phonePeer) await this.#secure?.send(this.#phonePeer, { t: 'bye' } satisfies Control);
		this.#room?.end();
		this.close();
	}

	close(): void {
		this.#closed = true;
		clearTimeout(this.#expiry);
		clearTimeout(this.#directTimer);
		this.#stopRelay();
		this.link?.close();
		this.#room?.close();
	}

	/** Try the direct link again, e.g. after the person joined the same Wi-Fi. On the relay, it keeps running meanwhile. */
	retryDirect(): void {
		if (this.#phonePeer && this.phone) this.#connect(this.#phonePeer, this.phone);
	}

	/** Test hook: drop the connection that carries pages, as a network blip would. */
	dropConnection(): void {
		if (this.#relay) this.#room?.dropSocket();
		else this.link?.close();
	}

	/** The person chose to send pages through the relay. */
	useRelay(): void {
		if (!this.#phonePeer || !this.phone || this.#relay) return;
		if (this.state.s === 'connected') return; // the direct link works; nothing to do
		if (!this.#relayChosen) {
			this.#relayChosen = true;
			this.emit('relay', true);
		}
		clearTimeout(this.#directTimer);
		this.link?.close();
		this.link = null;
		this.#startRelay(this.#phonePeer, this.phone);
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
		// The person already chose the relay for this session: go straight back to it.
		if (this.#relayChosen) {
			this.#phonePeer = from;
			this.#stopRelay();
			this.link?.close();
			this.link = null;
			this.#startRelay(from, phone);
		} else {
			this.#connect(from, phone);
		}
	}

	#startRelay(peer: string, phone: PhoneInfo): void {
		void this.#secure?.send(peer, { t: 'relay' } satisfies Control);
		const relay = new RelayTransport(this.#secure!, peer);
		this.#relay = relay;
		relay.onClose(() => {
			// Stopped on purpose (#stopRelay clears #relay first): nothing more to do.
			if (this.#relay !== relay) return;
			// It closed itself: a send failed because this PC's socket dropped.
			this.#relay = null;
			if (this.#closed || this.state.s !== 'connected' || this.state.via !== 'relay') return;
			this.#set({ s: 'phone-lost', phone });
			// If the socket is still fine (the failure was something else), offer the relay again.
			setTimeout(() => {
				if (
					!this.#closed &&
					!this.#relay &&
					this.#phonePeer === peer &&
					this.#room?.state === 'open'
				)
					this.#startRelay(peer, phone);
			}, 800);
		});
		this.#set({ s: 'connected', phone, via: 'relay' });
		this.emit('transport', relay);
	}

	/** Stops the relay; true if it was running. */
	#stopRelay(): boolean {
		const relay = this.#relay;
		this.#relay = null;
		relay?.stop();
		return relay !== null;
	}

	#connect(peer: string, phone: PhoneInfo): void {
		this.#phonePeer = peer;
		this.link?.close();
		const link = peerLink('host', (m) => void this.#secure?.send(peer, m), this.#opts);
		this.link = link;
		let opened = false;
		if (!this.#relay) this.#set({ s: 'connecting', phone });
		clearTimeout(this.#directTimer);
		this.#directTimer = setTimeout(() => {
			if (this.link === link && !opened) this.#directFailed();
		}, this.#opts.directTimeoutMs ?? 10_000);
		link.on('open', (channel) => {
			if (this.link !== link) return;
			opened = true;
			clearTimeout(this.#directTimer);
			// The direct link takes over from the relay.
			this.#stopRelay();
			if (this.#relayChosen) {
				this.#relayChosen = false;
				this.emit('relay', false);
			}
			this.#set({ s: 'connected', phone, via: 'direct' });
			this.emit('transport', new DirectTransport(link, channel));
		});
		link.on('state', (s) => {
			if (this.link === link && s === 'failed') this.#directFailed();
		});
		link.on('close', () => {
			if (this.link !== link || this.#closed) return;
			if (this.state.s === 'connected' && this.state.via === 'direct')
				this.#set({ s: 'phone-lost', phone });
		});
		link.start().catch(() => this.#directFailed());
	}

	#directFailed(): void {
		clearTimeout(this.#directTimer);
		if (this.#relay) {
			this.link?.close();
			this.link = null;
			this.emit('still-relay', undefined);
			return;
		}
		if (this.phone && this.state.s !== 'connected') {
			this.#set({ s: 'direct-failed', phone: this.phone });
			if (this.#phonePeer)
				void this.#secure?.send(this.#phonePeer, { t: 'no-direct' } satisfies Control);
		}
	}

	#fatal(f: RoomFatal): void {
		clearTimeout(this.#expiry);
		this.#stopRelay();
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
	| { s: 'connected'; via: Via }
	/** The link dropped; trying again. */
	| { s: 'reconnecting' }
	/** No direct path: offer same Wi-Fi or the relay. */
	| { s: 'direct-failed' }
	/** Another phone already owns this code. */
	| { s: 'refused' }
	/** The PC ended the session. */
	| { s: 'ended' }
	| { s: 'offline' }
	| { s: 'error'; reason: RoomFatal };

export interface GuestEvents extends Record<string, unknown> {
	state: GuestState;
	/** A way to carry pages is up: the direct link, or the relay. */
	transport: Transport;
}

export interface GuestOptions {
	signalUrl: string;
	secret: string;
	phone: PhoneInfo;
	/** How long to wait for the PC before saying it can't be reached. Default 6 s. */
	pcMissingMs?: number;
	iceServers?: RTCIceServer[];
	test?: TestOptions;
}

export class GuestSession extends Emitter<GuestEvents> {
	state: GuestState = { s: 'connecting' };
	link: PeerLink | null = null;

	#opts: GuestOptions;
	#room: RoomClient | null = null;
	#secure: SecureRoom | null = null;
	#host: string | null = null;
	#relay: RelayTransport | null = null;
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
			else if (s === 'reconnecting') {
				const onRelay = this.#stopRelay();
				if (this.state.s !== 'connected' || onRelay) this.#set({ s: 'offline' });
			}
		});
		room.on('fatal', (f) =>
			this.#finish(f === 'ended' ? { s: 'ended' } : { s: 'error', reason: f })
		);
		room.on('join', (p) => {
			if (p.role !== 'host') return;
			this.#host = p.id;
			clearTimeout(this.#missingTimer);
			if (this.state.s !== 'connected') this.#hello();
		});
		room.on('leave', (id) => {
			if (id !== this.#host) return;
			this.#host = null;
			if (this.#stopRelay()) this.#set({ s: 'reconnecting' });
			if (this.state.s !== 'connected') this.#armMissing();
		});
		secure.on('message', ({ from, msg }) => {
			if (from !== this.#host) return;
			if (isRelayText(msg)) {
				this.#relay?.receiveText(msg.d);
				return;
			}
			if (isControl(msg)) {
				if (msg.t === 'welcome') this.#set({ s: 'pairing' });
				else if (msg.t === 'busy') this.#finish({ s: 'refused' });
				else if (msg.t === 'bye') this.#finish({ s: 'ended' });
				else if (msg.t === 'relay') this.#startRelay(from);
				else if (this.state.s !== 'connected') this.#set({ s: 'direct-failed' });
				return;
			}
			if (!isSignalMessage(msg)) return;
			if (msg.k === 'offer') this.#newLink(from);
			this.link?.handle(msg).catch(() => this.#linkFailed());
		});
		secure.on('bytes', ({ from, bytes }) => {
			if (from === this.#host) this.#relay?.receiveBytes(bytes);
		});
		room.connect();
	}

	close(): void {
		this.#done = true;
		clearTimeout(this.#missingTimer);
		clearTimeout(this.#retryTimer);
		this.#stopRelay();
		this.link?.close();
		this.#room?.close();
	}

	/** Test hook: drop the connection that carries pages, as a network blip would. */
	dropConnection(): void {
		if (this.#relay) this.#room?.dropSocket();
		else this.link?.close();
	}

	/** Test hook: drop the socket to the room server (the direct link stays up). */
	dropSignal(): void {
		this.#room?.dropSocket();
	}

	/** Ask the PC to try the direct link again (e.g. after joining the same Wi-Fi). */
	retry(): void {
		if (!this.#host) return;
		if (this.#relay) void this.#secure?.send(this.#host, { t: 'direct-ask' } satisfies Ask);
		else this.#hello();
	}

	/** The person chose to send pages through the relay. */
	useRelay(): void {
		if (this.#host) void this.#secure?.send(this.#host, { t: 'relay-ask' } satisfies Ask);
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

	#startRelay(host: string): void {
		this.#stopRelay();
		this.link?.close();
		this.link = null;
		const relay = new RelayTransport(this.#secure!, host);
		this.#relay = relay;
		relay.onClose(() => {
			// Stopped on purpose (#stopRelay clears #relay first): nothing more to do.
			if (this.#relay !== relay) return;
			// It closed itself: a send failed because the phone's socket dropped. Leave
			// "connected" so the room's reconnect says hello again, and try shortly in
			// case the PC is still reachable.
			this.#relay = null;
			if (this.#done || this.state.s !== 'connected' || this.state.via !== 'relay') return;
			this.#set({ s: 'reconnecting' });
			clearTimeout(this.#retryTimer);
			this.#retryTimer = setTimeout(() => this.#hello(), 800);
		});
		this.#set({ s: 'connected', via: 'relay' });
		this.emit('transport', relay);
	}

	/** Stops the relay; true if it was running. */
	#stopRelay(): boolean {
		const relay = this.#relay;
		this.#relay = null;
		relay?.stop();
		return relay !== null;
	}

	#linkFailed(): void {
		if (!this.#relay && this.state.s !== 'connected') this.#set({ s: 'direct-failed' });
	}

	#newLink(host: string): void {
		this.link?.close();
		const link = peerLink('guest', (m) => void this.#secure?.send(host, m), this.#opts);
		this.link = link;
		link.on('open', (channel) => {
			if (this.link !== link) return;
			// The direct link takes over from the relay.
			this.#stopRelay();
			this.#set({ s: 'connected', via: 'direct' });
			this.emit('transport', new DirectTransport(link, channel));
		});
		link.on('state', (s) => {
			if (this.link === link && s === 'failed') this.#linkFailed();
		});
		link.on('close', () => {
			if (this.link !== link || this.#done) return;
			if (this.state.s === 'connected' && this.state.via === 'direct') {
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
